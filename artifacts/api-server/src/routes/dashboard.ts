import { Router, type IRouter } from "express";
import { and, eq, asc, desc, type SQL } from "drizzle-orm";
import {
  db,
  leadsTable,
  policiesTable,
  suspensesTable,
  settingsTable,
} from "@workspace/db";
import {
  GetExecutiveDashboardResponse,
  GetEmployeeDashboardQueryParams,
  GetEmployeeDashboardResponse,
  GetPipelineSummaryQueryParams,
  GetPipelineSummaryResponse,
  GetRenewalsSummaryResponse,
  GetRenewalReportResponse,
  GetRenewalReportQueryParams,
} from "@workspace/api-zod";
import {
  requireStaff,
  requireManagement,
  isAgent,
  dataScope,
} from "../lib/access";

const router: IRouter = Router();

// Dashboards are staff-only; customers never see agency-wide metrics.
router.use(requireStaff);

// Sentinel agent name that matches no rows, used to fully scope out an agent
// who has no agentName assigned yet.
const NO_MATCH = "\u0000__no_agent__";
const agentScope = (req: { identity?: import("../lib/access").Identity }) =>
  req.identity?.agentName ?? NO_MATCH;

const CHANNELS = ["broker", "retail", "last_mile_embedded"] as const;
const CLIENT_TYPES = ["transportation", "traditional_commercial"] as const;
const PIPELINE_STAGES = [
  "new_lead",
  "contact_attempted",
  "qualified",
  "data_gathered",
  "quote",
  "proposal",
  "negotiation",
  "bound",
  "lost",
] as const;

const num = (v: number | null | undefined): number => v ?? 0;

const normalizeInsuredKey = (name: string): string =>
  name.trim().replace(/\s+/g, " ").toLowerCase();
const cleanInsuredName = (name: string): string =>
  name.trim().replace(/\s+/g, " ");
const pickCanonicalName = (counts: Map<string, number>): string =>
  Array.from(counts.entries()).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  )[0][0];

router.get("/dashboard/executive", requireManagement, async (req, res): Promise<void> => {
  const scope = dataScope(req.identity);
  const side =
    req.query.side === "wholesale" || req.query.side === "retail"
      ? req.query.side
      : req.query.side == null || req.query.side === "all"
        ? "all"
        : null;
  if (!side) {
    res.status(400).json({ error: "side must be all, wholesale, or retail" });
    return;
  }

  const allPolicies = await db
    .select()
    .from(policiesTable)
    .where(eq(policiesTable.scope, scope));
  const allLeads = await db
    .select()
    .from(leadsTable)
    .where(eq(leadsTable.scope, scope));
  const appliesToSide = (channel: string): boolean =>
    side === "all" ||
    (side === "wholesale" ? channel === "broker" : channel !== "broker");
  const policies = allPolicies.filter((policy) => appliesToSide(policy.channel));
  const leads = allLeads.filter((lead) => appliesToSide(lead.channel));

  const active = policies.filter((p) => p.status === "active");
  const totalActivePolicies = active.length;
  const totalPremium = active.reduce((s, p) => s + num(p.annualPremium), 0);
  const totalCommission = active.reduce(
    (s, p) => s + num(p.agencyCommissionAmount),
    0,
  );
  const totalBilled = policies.reduce((s, p) => s + num(p.annualPremium), 0);
  const totalCollected = policies.reduce(
    (s, p) => s + num(p.premiumCollected),
    0,
  );
  const outstandingBalance = policies.reduce((s, p) => s + num(p.balance), 0);
  const pastDueBalance = policies.reduce(
    (s, p) => s + num(p.pastDueBalance),
    0,
  );
  const collectionRate =
    totalBilled > 0 ? (totalCollected / totalBilled) * 100 : 0;
  const policiesAtRisk = policies.filter((p) => p.atRisk).length;

  const newBusiness = active.filter((p) => p.renewalStatus !== "renewed");
  const newBusinessCount = newBusiness.length;
  const newBusinessPremium = newBusiness.reduce(
    (s, p) => s + num(p.annualPremium),
    0,
  );

  const renewalCandidates = policies.filter(
    (p) => p.renewalStatus === "renewed" || p.renewalStatus === "lost",
  );
  const renewedCount = renewalCandidates.filter(
    (p) => p.renewalStatus === "renewed",
  ).length;
  const renewalRate =
    renewalCandidates.length > 0
      ? (renewedCount / renewalCandidates.length) * 100
      : 0;

  const insuredMap = new Map<
    string,
    {
      nameCounts: Map<string, number>;
      policyCount: number;
      totalPremium: number;
      coverageLines: string[];
    }
  >();
  for (const p of policies) {
    const key = normalizeInsuredKey(p.clientName);
    let existing = insuredMap.get(key);
    if (!existing) {
      existing = {
        nameCounts: new Map(),
        policyCount: 0,
        totalPremium: 0,
        coverageLines: [],
      };
      insuredMap.set(key, existing);
    }
    const displayName = cleanInsuredName(p.clientName);
    existing.nameCounts.set(
      displayName,
      (existing.nameCounts.get(displayName) ?? 0) + 1,
    );
    existing.policyCount += 1;
    existing.totalPremium += num(p.annualPremium);
    if (p.type && !existing.coverageLines.includes(p.type)) {
      existing.coverageLines.push(p.type);
    }
  }
  const insuredCount = insuredMap.size;
  const avgPoliciesPerInsured =
    insuredCount > 0 ? policies.length / insuredCount : 0;
  const topInsuredsByPremium = Array.from(insuredMap.values())
    .sort((a, b) => b.totalPremium - a.totalPremium)
    .slice(0, 5)
    .map((g) => ({
      clientName: pickCanonicalName(g.nameCounts),
      policyCount: g.policyCount,
      totalPremium: g.totalPremium,
      coverageLines: g.coverageLines,
    }));

  const segments = [];
  for (const channel of CHANNELS) {
    for (const clientType of CLIENT_TYPES) {
      const segPolicies = policies.filter(
        (p) => p.channel === channel && p.clientType === clientType,
      );
      const segActive = segPolicies.filter((p) => p.status === "active");
      const segLeads = leads.filter(
        (l) => l.channel === channel && l.clientType === clientType,
      );
      const segInsuredCount = new Set(
        segPolicies.map((p) => normalizeInsuredKey(p.clientName)),
      ).size;
      segments.push({
        channel,
        clientType,
        activePolicies: segActive.length,
        premium: segActive.reduce((s, p) => s + num(p.annualPremium), 0),
        commission: segActive.reduce(
          (s, p) => s + num(p.agencyCommissionAmount),
          0,
        ),
        leads: segLeads.length,
        wonLeads: segLeads.filter((l) => l.stage === "bound").length,
        insuredCount: segInsuredCount,
      });
    }
  }

  res.json(
    GetExecutiveDashboardResponse.parse({
      totalActivePolicies,
      totalPremium,
      totalCommission,
      outstandingBalance,
      pastDueBalance,
      collectionRate,
      policiesAtRisk,
      newBusinessCount,
      newBusinessPremium,
      renewalRate,
      insuredCount,
      avgPoliciesPerInsured,
      topInsuredsByPremium,
      segments,
    }),
  );
});

router.get("/dashboard/employee", async (req, res): Promise<void> => {
  const query = GetEmployeeDashboardQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  // Agents are always scoped to their own book, ignoring any query override.
  const agentName = isAgent(req.identity) ? agentScope(req) : query.data.agentName;
  const allLeads = await db
    .select()
    .from(leadsTable)
    .where(eq(leadsTable.scope, dataScope(req.identity)))
    .orderBy(desc(leadsTable.createdAt));
  const leads = agentName
    ? allLeads.filter((l) => l.agentName === agentName)
    : allLeads;

  const todayStr = new Date().toISOString().slice(0, 10);
  const monthStr = todayStr.slice(0, 7);
  const openLeads = leads.filter(
    (l) => l.stage !== "bound" && l.stage !== "lost",
  ).length;

  const followUpsDue = leads.filter(
    (l) =>
      l.followUpDate != null &&
      l.followUpDate <= todayStr &&
      l.stage !== "bound" &&
      l.stage !== "lost",
  ).length;

  const quotesOut = leads.filter((l) => l.stage === "quote").length;
  const proposalsPresented = leads.filter(
    (l) => l.stage === "proposal" || l.stage === "negotiation",
  ).length;

  const wonThisMonth = leads.filter(
    (l) =>
      l.stage === "bound" &&
      l.bindingDate != null &&
      l.bindingDate.slice(0, 7) === monthStr,
  ).length;
  const lostThisMonth = leads.filter(
    (l) =>
      l.stage === "lost" &&
      l.lossDate != null &&
      l.lossDate.slice(0, 7) === monthStr,
  ).length;

  const estimatedPipelineValue = leads
    .filter((l) => l.stage !== "bound" && l.stage !== "lost")
    .reduce((s, l) => s + num(l.estimatedPremium), 0);

  const upcomingFollowUps = leads
    .filter(
      (l) =>
        l.followUpDate != null &&
        l.stage !== "bound" &&
        l.stage !== "lost",
    )
    .sort((a, b) => (a.followUpDate! < b.followUpDate! ? -1 : 1))
    .slice(0, 8)
    .map((l) => ({ ...l, createdAt: l.createdAt.toISOString() }));

  const recentActivity = leads.slice(0, 8).map((l) => ({
    id: l.id,
    kind: "lead",
    title: l.companyName,
    subtitle: `${l.stage.replace(/_/g, " ")}${
      l.agentName ? ` — ${l.agentName}` : ""
    }`,
    date: l.createdAt.toISOString(),
  }));

  res.json(
    GetEmployeeDashboardResponse.parse({
      openLeads,
      followUpsDue,
      quotesOut,
      proposalsPresented,
      wonThisMonth,
      lostThisMonth,
      estimatedPipelineValue,
      upcomingFollowUps,
      recentActivity,
    }),
  );
});

router.get("/dashboard/pipeline", async (req, res): Promise<void> => {
  const query = GetPipelineSummaryQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const { channel, clientType } = query.data;
  const conditions: SQL[] = [eq(leadsTable.scope, dataScope(req.identity))];
  if (channel) conditions.push(eq(leadsTable.channel, channel));
  if (clientType) conditions.push(eq(leadsTable.clientType, clientType));

  const allPipelineLeads = await db
    .select()
    .from(leadsTable)
    .where(conditions.length ? and(...conditions) : undefined);
  const leads = isAgent(req.identity)
    ? allPipelineLeads.filter((l) => l.agentName === agentScope(req))
    : allPipelineLeads;

  const stages = PIPELINE_STAGES.map((stage) => {
    const stageLeads = leads.filter((l) => l.stage === stage);
    return {
      stage,
      count: stageLeads.length,
      value: stageLeads.reduce((s, l) => s + num(l.estimatedPremium), 0),
    };
  });

  const openLeads = leads.filter(
    (l) => l.stage !== "bound" && l.stage !== "lost",
  );
  const totalPipelineValue = openLeads.reduce(
    (s, l) => s + num(l.estimatedPremium),
    0,
  );
  const wonValue = leads
    .filter((l) => l.stage === "bound")
    .reduce((s, l) => s + num(l.estimatedPremium), 0);
  const lostValue = leads
    .filter((l) => l.stage === "lost")
    .reduce((s, l) => s + num(l.estimatedPremium), 0);

  res.json(
    GetPipelineSummaryResponse.parse({
      stages,
      totalLeads: leads.length,
      totalPipelineValue,
      wonValue,
      lostValue,
    }),
  );
});

router.get("/dashboard/renewals", async (req, res): Promise<void> => {
  const allPolicies = await db
    .select()
    .from(policiesTable)
    .where(eq(policiesTable.scope, dataScope(req.identity)));
  const policies = isAgent(req.identity)
    ? allPolicies.filter((p) => p.agent === agentScope(req))
    : allPolicies;

  const todayStr = new Date().toISOString().slice(0, 10);
  const horizon = new Date();
  horizon.setMonth(horizon.getMonth() + 3);
  const horizonStr = horizon.toISOString().slice(0, 10);

  const expiring = policies.filter(
    (p) =>
      p.expirationDate != null &&
      p.expirationDate >= todayStr &&
      p.expirationDate <= horizonStr,
  );

  expiring.sort((a, b) => (a.expirationDate! < b.expirationDate! ? -1 : 1));

  const items = expiring.map((p) => ({
    id: p.id,
    policyNumber: p.policyNumber,
    clientName: p.clientName,
    type: p.type,
    carrier: p.carrier,
    channel: p.channel,
    clientType: p.clientType,
    expirationDate: p.expirationDate!,
    renewalStatus: p.renewalStatus ?? "pending",
    expiringPremium: p.expiringPremium,
    renewalPremium: p.renewalPremium,
    renewalIncreasePercent: p.renewalIncreasePercent,
  }));

  const expiringPremium = expiring.reduce(
    (s, p) => s + num(p.expiringPremium ?? p.annualPremium),
    0,
  );
  const renewedCount = expiring.filter(
    (p) => p.renewalStatus === "renewed",
  ).length;
  const marketingCount = expiring.filter(
    (p) => p.renewalStatus === "marketing",
  ).length;

  res.json(
    GetRenewalsSummaryResponse.parse({
      expiringCount: expiring.length,
      expiringPremium,
      renewedCount,
      marketingCount,
      items,
    }),
  );
});

const SUSPENSE_MILESTONES = [
  "info_90",
  "carrier_60",
  "quote_30",
  "manual",
] as const;

router.get("/dashboard/renewal-report", async (req, res): Promise<void> => {
  const query = GetRenewalReportQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const { coverageLine } = query.data;

  const scope = dataScope(req.identity);
  const allSuspensesRaw = await db
    .select()
    .from(suspensesTable)
    .where(eq(suspensesTable.scope, scope))
    .orderBy(asc(suspensesTable.dueDate));
  const allPoliciesRaw = await db
    .select()
    .from(policiesTable)
    .where(eq(policiesTable.scope, scope));
  const scopedAgent = isAgent(req.identity) ? agentScope(req) : null;
  const allSuspenses = scopedAgent
    ? allSuspensesRaw.filter((s) => s.agentName === scopedAgent)
    : allSuspensesRaw;
  const allPolicies = scopedAgent
    ? allPoliciesRaw.filter((p) => p.agent === scopedAgent)
    : allPoliciesRaw;
  const policyMap = new Map(allPolicies.map((p) => [p.id, p]));

  const leadRows = await db
    .select()
    .from(leadsTable)
    .where(eq(leadsTable.scope, scope));
  const leadMap = new Map(leadRows.map((l) => [l.id, l]));

  // Manual (lead-linked) suspenses have no policy; guard the lookups so they
  // still flow into the report rollups (they simply carry no coverage line).
  const policyOf = (s: { policyId: number | null }) =>
    s.policyId != null ? policyMap.get(s.policyId) : undefined;
  const leadOf = (s: { leadId: number | null }) =>
    s.leadId != null ? leadMap.get(s.leadId) : undefined;

  const availableCoverageLines = Array.from(
    new Set(
      allSuspenses
        .map((s) => policyOf(s)?.type)
        .filter((t): t is string => t != null),
    ),
  ).sort();

  const suspenses = coverageLine
    ? allSuspenses.filter((s) => policyOf(s)?.type === coverageLine)
    : allSuspenses;
  const policies = coverageLine
    ? allPolicies.filter((p) => p.type === coverageLine)
    : allPolicies;

  const [settingsRow] = await db
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.scope, scope))
    .orderBy(asc(settingsTable.id))
    .limit(1);
  const yellowDays = settingsRow?.yellowDays ?? 10;

  const todayStr = new Date().toISOString().slice(0, 10);
  const soonDate = new Date();
  soonDate.setUTCDate(soonDate.getUTCDate() + yellowDays);
  const soonStr = soonDate.toISOString().slice(0, 10);

  const serialize = (s: (typeof suspenses)[number]) => {
    const p = policyOf(s);
    const l = leadOf(s);
    return {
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
    };
  };

  const open = suspenses.filter((s) => s.status === "open");
  const complete = suspenses.filter((s) => s.status === "complete");
  const isOverdue = (s: (typeof suspenses)[number]) =>
    s.status === "open" && s.dueDate.slice(0, 10) < todayStr;
  const isDueSoon = (s: (typeof suspenses)[number]) =>
    s.status === "open" &&
    s.dueDate.slice(0, 10) >= todayStr &&
    s.dueDate.slice(0, 10) <= soonStr;

  const overdue = open.filter(isOverdue);
  const dueSoon = open.filter(isDueSoon);

  const agentNames = Array.from(
    new Set(suspenses.map((s) => s.agentName ?? "Unassigned")),
  ).sort();
  const byAgent = agentNames.map((agentName) => {
    const name = agentName === "Unassigned" ? null : agentName;
    const forAgent = suspenses.filter((s) => (s.agentName ?? null) === name);
    const agentOpen = forAgent.filter((s) => s.status === "open");
    return {
      agentName,
      open: agentOpen.length,
      overdue: agentOpen.filter(isOverdue).length,
      dueSoon: agentOpen.filter(isDueSoon).length,
      upcoming: agentOpen.filter(
        (s) => !isOverdue(s) && !isDueSoon(s),
      ).length,
      complete: forAgent.filter((s) => s.status === "complete").length,
    };
  });

  const byMilestone = SUSPENSE_MILESTONES.map((milestone) => {
    const forMilestone = suspenses.filter((s) => s.milestone === milestone);
    return {
      milestone,
      open: forMilestone.filter((s) => s.status === "open").length,
      overdue: forMilestone.filter(isOverdue).length,
      complete: forMilestone.filter((s) => s.status === "complete").length,
    };
  });

  const coverageLines = Array.from(
    new Set(suspenses.map((s) => policyOf(s)?.type ?? null)),
  ).sort((a, b) => (a ?? "").localeCompare(b ?? ""));
  const byCoverageLine = coverageLines.map((type) => {
    const forLine = suspenses.filter(
      (s) => (policyOf(s)?.type ?? null) === type,
    );
    return {
      type,
      open: forLine.filter((s) => s.status === "open").length,
      overdue: forLine.filter(isOverdue).length,
      complete: forLine.filter((s) => s.status === "complete").length,
    };
  });

  const atRiskPolicies = policies.filter((p) => p.atRisk).length;

  res.json(
    GetRenewalReportResponse.parse({
      totalOpen: open.length,
      totalOverdue: overdue.length,
      totalDueSoon: dueSoon.length,
      totalComplete: complete.length,
      atRiskPolicies,
      byAgent,
      byMilestone,
      byCoverageLine,
      availableCoverageLines,
      overdueItems: overdue.map(serialize),
      upcomingItems: open
        .filter((s) => !isOverdue(s))
        .slice(0, 25)
        .map(serialize),
    }),
  );
});

export default router;
