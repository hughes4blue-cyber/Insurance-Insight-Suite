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
import { syncAllSuspenses } from "../lib/suspense-sync";
import {
  requireStaff,
  requireManagement,
  isAgent,
  dataScope,
} from "../lib/access";

const router: IRouter = Router();

// Suspenses are staff-only; agents see only their own items.
router.use(requireStaff);

type SuspenseRow = typeof suspensesTable.$inferSelect;
type PolicyRow = typeof policiesTable.$inferSelect;

const serialize = (s: SuspenseRow, p?: PolicyRow) => ({
  id: s.id,
  policyId: s.policyId,
  policyNumber: p?.policyNumber ?? "",
  clientName: p?.clientName ?? "",
  channel: p?.channel,
  clientType: p?.clientType,
  type: p?.type ?? null,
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

  const { status, milestone, policyId } = query.data;
  // Agents are locked to their own suspenses regardless of any query override.
  // An agent with no agentName assigned yet owns nothing, so return empty
  // rather than filtering on a sentinel (a NUL-byte sentinel would also make
  // Postgres reject the query outright).
  if (isAgent(req.identity) && !req.identity?.agentName) {
    res.json(ListSuspensesResponse.parse([]));
    return;
  }
  const agentName = isAgent(req.identity)
    ? req.identity?.agentName
    : query.data.agentName;
  const conditions: SQL[] = [
    eq(suspensesTable.scope, dataScope(req.identity)),
  ];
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

  const policies = await db
    .select()
    .from(policiesTable)
    .where(eq(policiesTable.scope, dataScope(req.identity)));
  const policyMap = new Map(policies.map((p) => [p.id, p]));

  res.json(
    ListSuspensesResponse.parse(
      rows.map((s) => serialize(s, policyMap.get(s.policyId))),
    ),
  );
});

router.post("/suspenses/regenerate", requireManagement, async (req, res): Promise<void> => {
  const scope = dataScope(req.identity);
  const { created, updated, removed } = await syncAllSuspenses(scope);
  const total = await db
    .select()
    .from(suspensesTable)
    .where(eq(suspensesTable.scope, scope));

  res.json(
    RegenerateSuspensesResponse.parse({
      created,
      updated,
      removed,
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

  if (isAgent(req.identity)) {
    const [existing] = await db
      .select()
      .from(suspensesTable)
      .where(
        and(
          eq(suspensesTable.scope, dataScope(req.identity)),
          eq(suspensesTable.id, params.data.id),
        ),
      );
    if (!existing) {
      res.status(404).json({ error: "Suspense not found" });
      return;
    }
    const ownName = req.identity?.agentName;
    if (!ownName || existing.agentName !== ownName) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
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
    .where(
      and(
        eq(suspensesTable.scope, dataScope(req.identity)),
        eq(suspensesTable.id, params.data.id),
      ),
    )
    .returning();

  if (!suspense) {
    res.status(404).json({ error: "Suspense not found" });
    return;
  }

  const [policy] = await db
    .select()
    .from(policiesTable)
    .where(
      and(
        eq(policiesTable.scope, dataScope(req.identity)),
        eq(policiesTable.id, suspense.policyId),
      ),
    );

  res.json(UpdateSuspenseResponse.parse(serialize(suspense, policy)));
});

export default router;
