import { Router, type IRouter } from "express";
import { eq, and, asc, type SQL } from "drizzle-orm";
import { db, suspensesTable, policiesTable, leadsTable } from "@workspace/db";
import {
  ListSuspensesQueryParams,
  ListSuspensesResponse,
  RegenerateSuspensesResponse,
  UpdateSuspenseParams,
  UpdateSuspenseBody,
  UpdateSuspenseResponse,
  CreateSuspenseBody,
  CreateSuspenseResponse,
} from "@workspace/api-zod";
import { syncAllSuspenses } from "../lib/suspense-sync";
import {
  requireStaff,
  requireManagement,
  isAgent,
  canAccessPolicy,
  dataScope,
} from "../lib/access";

const router: IRouter = Router();

// Suspenses are staff-only; agents see only their own items.
router.use(requireStaff);

type SuspenseRow = typeof suspensesTable.$inferSelect;
type PolicyRow = typeof policiesTable.$inferSelect;
type LeadRow = typeof leadsTable.$inferSelect;

const serialize = (s: SuspenseRow, p?: PolicyRow, l?: LeadRow) => ({
  id: s.id,
  policyId: s.policyId,
  leadId: s.leadId,
  policyNumber: p?.policyNumber ?? "",
  clientName: p?.clientName ?? l?.companyName ?? "",
  channel: p?.channel ?? l?.channel,
  clientType: p?.clientType ?? l?.clientType,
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

  const { status, milestone, policyId, leadId } = query.data;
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
  if (leadId != null) conditions.push(eq(suspensesTable.leadId, leadId));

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

  const leads = await db
    .select()
    .from(leadsTable)
    .where(eq(leadsTable.scope, dataScope(req.identity)));
  const leadMap = new Map(leads.map((l) => [l.id, l]));

  res.json(
    ListSuspensesResponse.parse(
      rows.map((s) =>
        serialize(
          s,
          s.policyId != null ? policyMap.get(s.policyId) : undefined,
          s.leadId != null ? leadMap.get(s.leadId) : undefined,
        ),
      ),
    ),
  );
});

// Manual suspense creation (e.g. a follow-up attached to a lead). Auto
// 90/60/30 suspenses come from syncPolicySuspenses; these are user-created and
// use the "manual" milestone with a custom title, so the sync engine (which
// only touches policy-keyed rows) never removes them.
router.post("/suspenses", async (req, res): Promise<void> => {
  const parsed = CreateSuspenseBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const scope = dataScope(req.identity);
  const { leadId, policyId, title, dueDate, note } = parsed.data;

  // Agents are strictly confined to their own book: they may only attach a
  // manual suspense to a lead/policy they own. An agent with no agentName owns
  // nothing. Managers/executives may attach to anything in scope.
  const agentOnly = isAgent(req.identity);
  const ownName = req.identity?.agentName ?? null;
  if (agentOnly && !ownName) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  let lead: LeadRow | undefined;
  if (leadId != null) {
    [lead] = await db
      .select()
      .from(leadsTable)
      .where(and(eq(leadsTable.scope, scope), eq(leadsTable.id, leadId)));
    if (!lead) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }
    if (agentOnly && lead.agentName !== ownName) {
      res.status(404).json({ error: "Lead not found" });
      return;
    }
  }

  let policy: PolicyRow | undefined;
  if (policyId != null) {
    [policy] = await db
      .select()
      .from(policiesTable)
      .where(
        and(eq(policiesTable.scope, scope), eq(policiesTable.id, policyId)),
      );
    if (!policy) {
      res.status(404).json({ error: "Policy not found" });
      return;
    }
    if (agentOnly && !canAccessPolicy(req.identity, policy)) {
      res.status(404).json({ error: "Policy not found" });
      return;
    }
  }

  // Agents can only create items in their own book; managers may assign.
  const agentName = agentOnly
    ? ownName
    : (parsed.data.agentName ?? lead?.agentName ?? policy?.agent ?? null);

  const [created] = await db
    .insert(suspensesTable)
    .values({
      scope,
      leadId: leadId ?? null,
      policyId: policyId ?? null,
      agentName,
      milestone: "manual",
      title,
      dueDate: dueDate.slice(0, 10),
      status: "open",
      note: note ?? null,
    })
    .returning();

  res
    .status(201)
    .json(CreateSuspenseResponse.parse(serialize(created, policy, lead)));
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

  let policy: PolicyRow | undefined;
  if (suspense.policyId != null) {
    [policy] = await db
      .select()
      .from(policiesTable)
      .where(
        and(
          eq(policiesTable.scope, dataScope(req.identity)),
          eq(policiesTable.id, suspense.policyId),
        ),
      );
  }

  let lead: LeadRow | undefined;
  if (suspense.leadId != null) {
    [lead] = await db
      .select()
      .from(leadsTable)
      .where(
        and(
          eq(leadsTable.scope, dataScope(req.identity)),
          eq(leadsTable.id, suspense.leadId),
        ),
      );
  }

  res.json(UpdateSuspenseResponse.parse(serialize(suspense, policy, lead)));
});

export default router;
