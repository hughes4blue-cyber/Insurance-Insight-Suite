import { Router, type IRouter } from "express";
import { eq, and, asc, type SQL } from "drizzle-orm";
import { db, suspensesTable, policiesTable } from "@workspace/db";
import {
  ListSuspensesQueryParams,
  ListSuspensesResponse,
  RegenerateSuspensesResponse,
  UpdateSuspenseParams,
  UpdateSuspenseBody,
  UpdateSuspenseResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

type SuspenseRow = typeof suspensesTable.$inferSelect;
type PolicyRow = typeof policiesTable.$inferSelect;

const MILESTONES = [
  { milestone: "info_90", offsetDays: 90, title: "Work on information" },
  { milestone: "carrier_60", offsetDays: 60, title: "Information to carrier" },
  { milestone: "quote_30", offsetDays: 30, title: "Where is my quote" },
] as const;

const INELIGIBLE_STATUSES = new Set(["cancelled", "expired", "non_renewal"]);

const addDays = (dateStr: string, days: number): string => {
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const serialize = (s: SuspenseRow, p?: PolicyRow) => ({
  id: s.id,
  policyId: s.policyId,
  policyNumber: p?.policyNumber ?? "",
  clientName: p?.clientName ?? "",
  channel: p?.channel,
  clientType: p?.clientType,
  expirationDate: p?.expirationDate ?? null,
  agentName: s.agentName,
  milestone: s.milestone,
  title: s.title,
  dueDate: s.dueDate.slice(0, 10),
  status: s.status,
  note: s.note,
  completedAt: s.completedAt ? s.completedAt.toISOString() : null,
  createdAt: s.createdAt.toISOString(),
});

router.get("/suspenses", async (req, res): Promise<void> => {
  const query = ListSuspensesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const { agentName, status, milestone, policyId } = query.data;
  const conditions: SQL[] = [];
  if (agentName) conditions.push(eq(suspensesTable.agentName, agentName));
  if (status) conditions.push(eq(suspensesTable.status, status));
  if (milestone) conditions.push(eq(suspensesTable.milestone, milestone));
  if (policyId != null)
    conditions.push(eq(suspensesTable.policyId, policyId));

  const rows = await db
    .select()
    .from(suspensesTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(suspensesTable.dueDate));

  const policies = await db.select().from(policiesTable);
  const policyMap = new Map(policies.map((p) => [p.id, p]));

  res.json(
    ListSuspensesResponse.parse(
      rows.map((s) => serialize(s, policyMap.get(s.policyId))),
    ),
  );
});

router.post("/suspenses/regenerate", async (_req, res): Promise<void> => {
  const policies = await db.select().from(policiesTable);
  const existing = await db.select().from(suspensesTable);

  const existingByKey = new Map(
    existing.map((s) => [`${s.policyId}:${s.milestone}`, s]),
  );

  let created = 0;
  let updated = 0;

  for (const policy of policies) {
    if (!policy.expirationDate) continue;
    if (INELIGIBLE_STATUSES.has(policy.status)) continue;

    for (const { milestone, offsetDays, title } of MILESTONES) {
      const dueDate = addDays(policy.expirationDate, -offsetDays);
      const key = `${policy.id}:${milestone}`;
      const found = existingByKey.get(key);

      if (found) {
        if (found.dueDate !== dueDate || found.agentName !== policy.agent) {
          await db
            .update(suspensesTable)
            .set({ dueDate, agentName: policy.agent })
            .where(eq(suspensesTable.id, found.id));
          updated += 1;
        }
      } else {
        await db.insert(suspensesTable).values({
          policyId: policy.id,
          agentName: policy.agent,
          milestone,
          title,
          dueDate,
          status: "open",
        });
        created += 1;
      }
    }
  }

  const total = await db.select().from(suspensesTable);

  res.json(
    RegenerateSuspensesResponse.parse({
      created,
      updated,
      total: total.length,
    }),
  );
});

router.patch("/suspenses/:id", async (req, res): Promise<void> => {
  const params = UpdateSuspenseParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateSuspenseBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const updates: Partial<SuspenseRow> = {};
  if (parsed.data.note !== undefined) updates.note = parsed.data.note;
  if (parsed.data.status !== undefined) {
    updates.status = parsed.data.status;
    updates.completedAt =
      parsed.data.status === "complete" ? new Date() : null;
  }

  const [suspense] = await db
    .update(suspensesTable)
    .set(updates)
    .where(eq(suspensesTable.id, params.data.id))
    .returning();

  if (!suspense) {
    res.status(404).json({ error: "Suspense not found" });
    return;
  }

  const [policy] = await db
    .select()
    .from(policiesTable)
    .where(eq(policiesTable.id, suspense.policyId));

  res.json(UpdateSuspenseResponse.parse(serialize(suspense, policy)));
});

export default router;
