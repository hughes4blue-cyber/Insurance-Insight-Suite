import { asc, eq } from "drizzle-orm";
import {
  db,
  leadsTable,
  policiesTable,
  suspensesTable,
  carriersTable,
} from "@workspace/db";
import {
  scopePolicies,
  scopeLeads,
  scopeSuspenses,
  isManagement,
  dataScope,
  type Identity,
} from "./access";

const n = (v: number | null | undefined): number => v ?? 0;
const money = (v: number | null | undefined): string =>
  `$${Math.round(n(v)).toLocaleString("en-US")}`;

/**
 * Builds a compact, role-scoped snapshot of the agency's book of business for
 * Finneas to reason over. The data is filtered through the same access helpers
 * the rest of the API uses, so Finneas can only ever reference rows the caller
 * is allowed to see (management sees everything; an agent sees only their book).
 */
export async function buildFinneasContext(identity: Identity): Promise<string> {
  const scope = dataScope(identity);
  const [allPolicies, allLeads, allSuspenses, carriers] = await Promise.all([
    db.select().from(policiesTable).where(eq(policiesTable.scope, scope)),
    db.select().from(leadsTable).where(eq(leadsTable.scope, scope)),
    db
      .select()
      .from(suspensesTable)
      .where(eq(suspensesTable.scope, scope))
      .orderBy(asc(suspensesTable.dueDate)),
    db.select().from(carriersTable).where(eq(carriersTable.scope, scope)),
  ]);

  const policies = scopePolicies(identity, allPolicies);
  const leads = scopeLeads(identity, allLeads);
  const suspenses = scopeSuspenses(identity, allSuspenses);

  const active = policies.filter((p) => p.status === "active");
  const totalPremium = active.reduce((s, p) => s + n(p.annualPremium), 0);
  const totalCommission = active.reduce(
    (s, p) => s + n(p.agencyCommissionAmount),
    0,
  );
  const totalBilled = policies.reduce((s, p) => s + n(p.annualPremium), 0);
  const totalCollected = policies.reduce((s, p) => s + n(p.premiumCollected), 0);
  const collectionRate =
    totalBilled > 0 ? (totalCollected / totalBilled) * 100 : 0;
  const atRisk = policies.filter((p) => p.atRisk).length;

  const todayStr = new Date().toISOString().slice(0, 10);
  const horizon = new Date();
  horizon.setMonth(horizon.getMonth() + 3);
  const horizonStr = horizon.toISOString().slice(0, 10);
  const expiring = policies
    .filter(
      (p) =>
        p.expirationDate != null &&
        p.expirationDate >= todayStr &&
        p.expirationDate <= horizonStr,
    )
    .sort((a, b) => (a.expirationDate! < b.expirationDate! ? -1 : 1));

  const openSuspenses = suspenses.filter((s) => s.status === "open");
  const overdue = openSuspenses.filter((s) => s.dueDate.slice(0, 10) < todayStr);

  const insuredKeys = new Set(
    policies.map((p) => p.clientName.trim().replace(/\s+/g, " ").toLowerCase()),
  );

  const lines: string[] = [];
  lines.push(`# AGENCY SNAPSHOT (as of ${todayStr})`);
  lines.push(
    `Data scope: ${
      isManagement(identity)
        ? "full agency (management view)"
        : identity.role === "agent"
          ? `book of business for agent ${identity.agentName ?? "unassigned"}`
          : identity.role
    }`,
  );
  lines.push(
    `Insureds: ${insuredKeys.size} | Policies: ${policies.length} (active ${active.length}) | Leads: ${leads.length}`,
  );
  lines.push(
    `Active annual premium: ${money(totalPremium)} | Agency commission (active): ${money(totalCommission)}`,
  );
  lines.push(
    `Collection rate: ${collectionRate.toFixed(1)}% | Policies at risk: ${atRisk}`,
  );
  lines.push(
    `Renewals expiring within 3 months: ${expiring.length} | Open suspenses: ${openSuspenses.length} (overdue ${overdue.length})`,
  );

  lines.push("", "# POLICIES");
  for (const p of policies.slice(0, 80)) {
    lines.push(
      `- ${p.policyNumber} | ${p.clientName} | ${p.type} | carrier ${p.carrier ?? "-"} | agent ${p.agent ?? "-"} | ${p.channel}/${p.clientType} | premium ${money(p.annualPremium)} | status ${p.status} | exp ${p.expirationDate ?? "-"} | renewal ${p.renewalStatus ?? "-"}${p.atRisk ? " | AT RISK" : ""}`,
    );
  }
  if (policies.length > 80)
    lines.push(`...and ${policies.length - 80} more policies`);

  lines.push("", "# LEADS / PIPELINE");
  for (const l of leads.slice(0, 80)) {
    lines.push(
      `- ${l.companyName} | stage ${l.stage} | ${l.channel}/${l.clientType} | agent ${l.agentName ?? "-"} | est premium ${money(l.estimatedPremium)} | follow-up ${l.followUpDate ?? "-"} | contact ${l.contactName ?? "-"}${l.phone ? ` ${l.phone}` : ""}`,
    );
  }
  if (leads.length > 80) lines.push(`...and ${leads.length - 80} more leads`);

  lines.push("", "# UPCOMING RENEWALS (within 3 months)");
  for (const p of expiring.slice(0, 40)) {
    lines.push(
      `- ${p.clientName} | ${p.policyNumber} | ${p.type} | exp ${p.expirationDate} | carrier ${p.carrier ?? "-"} | agent ${p.agent ?? "-"} | renewal ${p.renewalStatus ?? "pending"}`,
    );
  }

  lines.push("", "# OPEN SUSPENSES (renewal action items)");
  for (const s of openSuspenses.slice(0, 50)) {
    lines.push(
      `- ${s.title} | milestone ${s.milestone} | due ${s.dueDate.slice(0, 10)}${
        s.dueDate.slice(0, 10) < todayStr ? " (OVERDUE)" : ""
      } | agent ${s.agentName ?? "-"}`,
    );
  }

  if (carriers.length) {
    lines.push("", "# CARRIERS");
    for (const c of carriers.slice(0, 40)) {
      lines.push(
        `- ${c.name} | underwriter ${c.underwriter ?? "-"} (${c.underwriterEmail ?? "-"}) | ${c.contact ?? "-"}`,
      );
    }
  }

  return lines.join("\n");
}
