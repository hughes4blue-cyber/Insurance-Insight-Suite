import { Router, type IRouter } from "express";
import { eq, ilike, and, or, desc, type SQL } from "drizzle-orm";
import { db, leadsTable, policiesTable } from "@workspace/db";
import {
  ListLeadsQueryParams,
  ListLeadsResponse,
  CreateLeadBody,
  CreateLeadResponse,
  GetLeadParams,
  GetLeadResponse,
  UpdateLeadParams,
  UpdateLeadBody,
  UpdateLeadResponse,
  DeleteLeadParams,
} from "@workspace/api-zod";
import { requireStaff, isAgent, scopeLeads, dataScope } from "../lib/access";

const router: IRouter = Router();

// Leads are staff-only; customers never reach the CRM lead surface.
router.use(requireStaff);

type LeadRow = typeof leadsTable.$inferSelect;
const serialize = (r: LeadRow) => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
});

/** Agents may only act on leads in their own book. */
const agentBlocked = (req: { identity?: import("../lib/access").Identity }, lead: LeadRow) =>
  isAgent(req.identity) && lead.agentName !== req.identity?.agentName;

router.get("/leads", async (req, res): Promise<void> => {
  const query = ListLeadsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const { channel, clientType, stage, search } = query.data;
  const conditions: SQL[] = [eq(leadsTable.scope, dataScope(req.identity))];
  if (channel) conditions.push(eq(leadsTable.channel, channel));
  if (clientType) conditions.push(eq(leadsTable.clientType, clientType));
  if (stage) conditions.push(eq(leadsTable.stage, stage));
  if (search) {
    const term = `%${search}%`;
    const searchCond = or(
      ilike(leadsTable.companyName, term),
      ilike(leadsTable.contactName, term),
      ilike(leadsTable.agentName, term),
    );
    if (searchCond) conditions.push(searchCond);
  }

  const rows = await db
    .select()
    .from(leadsTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(leadsTable.createdAt));

  res.json(ListLeadsResponse.parse(scopeLeads(req.identity, rows).map(serialize)));
});

router.post("/leads", async (req, res): Promise<void> => {
  const parsed = CreateLeadBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [lead] = await db
    .insert(leadsTable)
    .values({ ...parsed.data, scope: dataScope(req.identity) })
    .returning();
  res.status(201).json(CreateLeadResponse.parse(serialize(lead)));
});

router.get("/leads/:id", async (req, res): Promise<void> => {
  const params = GetLeadParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [lead] = await db
    .select()
    .from(leadsTable)
    .where(
      and(
        eq(leadsTable.scope, dataScope(req.identity)),
        eq(leadsTable.id, params.data.id),
      ),
    );

  if (!lead || agentBlocked(req, lead)) {
    res.status(404).json({ error: "Lead not found" });
    return;
  }

  res.json(GetLeadResponse.parse(serialize(lead)));
});

router.patch("/leads/:id", async (req, res): Promise<void> => {
  const params = UpdateLeadParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateLeadBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [existing] = await db
    .select()
    .from(leadsTable)
    .where(
      and(
        eq(leadsTable.scope, dataScope(req.identity)),
        eq(leadsTable.id, params.data.id),
      ),
    );
  if (!existing || agentBlocked(req, existing)) {
    res.status(404).json({ error: "Lead not found" });
    return;
  }

  const [lead] = await db
    .update(leadsTable)
    .set(parsed.data)
    .where(
      and(
        eq(leadsTable.scope, dataScope(req.identity)),
        eq(leadsTable.id, params.data.id),
      ),
    )
    .returning();

  res.json(UpdateLeadResponse.parse(serialize(lead)));
});

router.delete("/leads/:id", async (req, res): Promise<void> => {
  const params = DeleteLeadParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [existing] = await db
    .select()
    .from(leadsTable)
    .where(
      and(
        eq(leadsTable.scope, dataScope(req.identity)),
        eq(leadsTable.id, params.data.id),
      ),
    );
  if (!existing || agentBlocked(req, existing)) {
    res.status(404).json({ error: "Lead not found" });
    return;
  }

  const [linkedPolicy] = await db
    .select({ id: policiesTable.id })
    .from(policiesTable)
    .where(
      and(
        eq(policiesTable.scope, dataScope(req.identity)),
        eq(policiesTable.leadId, params.data.id),
      ),
    )
    .limit(1);

  if (linkedPolicy) {
    res.status(409).json({
      error:
        "Lead has been converted to a policy and cannot be deleted; its history is preserved.",
    });
    return;
  }

  const [lead] = await db
    .delete(leadsTable)
    .where(
      and(
        eq(leadsTable.scope, dataScope(req.identity)),
        eq(leadsTable.id, params.data.id),
      ),
    )
    .returning();

  if (!lead) {
    res.status(404).json({ error: "Lead not found" });
    return;
  }

  res.sendStatus(204);
});

export default router;
