import { Router, type IRouter } from "express";
import { eq, ilike, and, or, desc, type SQL } from "drizzle-orm";
import {
  db,
  policiesTable,
  canonicalizeCoverageLine,
  cleanClientName,
  normalizeClientNameKey,
  pickCanonicalClientName,
} from "@workspace/db";
import {
  ListPoliciesQueryParams,
  ListPoliciesResponse,
  CreatePolicyBody,
  CreatePolicyResponse,
  GetPolicyParams,
  GetPolicyResponse,
  UpdatePolicyParams,
  UpdatePolicyBody,
  UpdatePolicyResponse,
  DeletePolicyParams,
} from "@workspace/api-zod";
import { syncPolicySuspenses } from "../lib/suspense-sync";
import {
  isCustomer,
  isAgent,
  canAccessPolicy,
  scopePolicies,
  dataScope,
} from "../lib/access";

const router: IRouter = Router();

type PolicyRow = typeof policiesTable.$inferSelect;
const serialize = (r: PolicyRow) => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
});

/**
 * Clean the incoming client name and, if it matches an existing insured
 * (same normalized key), adopt the most-common spelling so the data
 * self-heals toward one canonical name per insured.
 */
async function canonicalClientName(
  name: string,
  scope: string,
): Promise<string> {
  const cleaned = cleanClientName(name);
  const key = normalizeClientNameKey(cleaned);
  if (!key) return cleaned;

  const rows = await db
    .select({ clientName: policiesTable.clientName })
    .from(policiesTable)
    .where(eq(policiesTable.scope, scope));
  const variants = rows
    .map((r) => r.clientName)
    .filter((n) => normalizeClientNameKey(n) === key);

  return pickCanonicalClientName([...variants, cleaned]) ?? cleaned;
}

router.get("/policies", async (req, res): Promise<void> => {
  if (isCustomer(req.identity)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const query = ListPoliciesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const { channel, clientType, status, renewalStatus, search } = query.data;
  const conditions: SQL[] = [
    eq(policiesTable.scope, dataScope(req.identity)),
  ];
  if (channel) conditions.push(eq(policiesTable.channel, channel));
  if (clientType) conditions.push(eq(policiesTable.clientType, clientType));
  if (status) conditions.push(eq(policiesTable.status, status));
  if (renewalStatus)
    conditions.push(eq(policiesTable.renewalStatus, renewalStatus));
  if (search) {
    const term = `%${search}%`;
    const searchCond = or(
      ilike(policiesTable.policyNumber, term),
      ilike(policiesTable.clientName, term),
      ilike(policiesTable.carrier, term),
    );
    if (searchCond) conditions.push(searchCond);
  }

  const rows = await db
    .select()
    .from(policiesTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(policiesTable.createdAt));

  res.json(
    ListPoliciesResponse.parse(scopePolicies(req.identity, rows).map(serialize)),
  );
});

router.post("/policies", async (req, res): Promise<void> => {
  if (isCustomer(req.identity)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const parsed = CreatePolicyBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (isAgent(req.identity) && parsed.data.agent !== req.identity?.agentName) {
    res.status(403).json({ error: "Agents can only create policies in their own book" });
    return;
  }

  const [policy] = await db
    .insert(policiesTable)
    .values({
      ...parsed.data,
      scope: dataScope(req.identity),
      type: canonicalizeCoverageLine(parsed.data.type)!,
      clientName: await canonicalClientName(
        parsed.data.clientName,
        dataScope(req.identity),
      ),
    })
    .returning();
  await syncPolicySuspenses(policy.id);
  res.status(201).json(CreatePolicyResponse.parse(serialize(policy)));
});

router.get("/policies/:id", async (req, res): Promise<void> => {
  const params = GetPolicyParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [policy] = await db
    .select()
    .from(policiesTable)
    .where(
      and(
        eq(policiesTable.scope, dataScope(req.identity)),
        eq(policiesTable.id, params.data.id),
      ),
    );

  if (!policy || !canAccessPolicy(req.identity, policy)) {
    res.status(404).json({ error: "Policy not found" });
    return;
  }

  res.json(GetPolicyResponse.parse(serialize(policy)));
});

router.patch("/policies/:id", async (req, res): Promise<void> => {
  const params = UpdatePolicyParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdatePolicyBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  if (isCustomer(req.identity)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const [existing] = await db
    .select()
    .from(policiesTable)
    .where(
      and(
        eq(policiesTable.scope, dataScope(req.identity)),
        eq(policiesTable.id, params.data.id),
      ),
    );
  if (!existing || !canAccessPolicy(req.identity, existing)) {
    res.status(404).json({ error: "Policy not found" });
    return;
  }

  const updateData: typeof parsed.data = { ...parsed.data };
  if (typeof updateData.type === "string") {
    updateData.type = canonicalizeCoverageLine(updateData.type)!;
  }
  if (typeof updateData.clientName === "string") {
    updateData.clientName = await canonicalClientName(
      updateData.clientName,
      dataScope(req.identity),
    );
  }
  // Agents may not reassign a policy out of their own book.
  if (
    isAgent(req.identity) &&
    typeof updateData.agent === "string" &&
    updateData.agent !== req.identity?.agentName
  ) {
    res.status(403).json({ error: "Agents cannot reassign policies" });
    return;
  }

  const [policy] = await db
    .update(policiesTable)
    .set(updateData)
    .where(
      and(
        eq(policiesTable.scope, dataScope(req.identity)),
        eq(policiesTable.id, params.data.id),
      ),
    )
    .returning();

  await syncPolicySuspenses(policy.id);
  res.json(UpdatePolicyResponse.parse(serialize(policy)));
});

router.delete("/policies/:id", async (req, res): Promise<void> => {
  const params = DeletePolicyParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  if (isCustomer(req.identity)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const [existing] = await db
    .select()
    .from(policiesTable)
    .where(
      and(
        eq(policiesTable.scope, dataScope(req.identity)),
        eq(policiesTable.id, params.data.id),
      ),
    );
  if (!existing || !canAccessPolicy(req.identity, existing)) {
    res.status(404).json({ error: "Policy not found" });
    return;
  }

  const [policy] = await db
    .delete(policiesTable)
    .where(
      and(
        eq(policiesTable.scope, dataScope(req.identity)),
        eq(policiesTable.id, params.data.id),
      ),
    )
    .returning();

  if (!policy) {
    res.status(404).json({ error: "Policy not found" });
    return;
  }

  res.sendStatus(204);
});

export default router;
