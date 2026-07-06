import { and, eq } from "drizzle-orm";
import { db, suspensesTable, policiesTable } from "@workspace/db";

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

export interface SyncCounts {
  created: number;
  updated: number;
  removed: number;
}

/**
 * Reconcile the renewal suspenses for a single policy so that they always
 * reflect the policy's current expiration date, agent, and status.
 *
 * - Eligible policies (active with an expiration date) get their 90/60/30-day
 *   milestones upserted; existing rows keep their status and note (idempotent).
 * - Ineligible policies (cancelled/expired/non_renewal or no expiration date)
 *   have their open suspenses removed; completed ones are kept as history.
 */
export async function syncPolicySuspenses(
  policyId: number,
  acc?: SyncCounts,
): Promise<SyncCounts> {
  const counts = acc ?? { created: 0, updated: 0, removed: 0 };

  const [policy] = await db
    .select()
    .from(policiesTable)
    .where(eq(policiesTable.id, policyId));
  if (!policy) return counts;

  const existing = await db
    .select()
    .from(suspensesTable)
    .where(
      and(
        eq(suspensesTable.scope, policy.scope),
        eq(suspensesTable.policyId, policyId),
      ),
    );

  const eligible =
    !!policy.expirationDate && !INELIGIBLE_STATUSES.has(policy.status);

  if (!eligible) {
    for (const s of existing) {
      // Never remove manual (user-created) suspenses; the sync engine only
      // manages the auto 90/60/30 milestones. Completed rows are kept as
      // history.
      if (s.status !== "complete" && s.milestone !== "manual") {
        await db.delete(suspensesTable).where(eq(suspensesTable.id, s.id));
        counts.removed += 1;
      }
    }
    return counts;
  }

  const byMilestone = new Map(existing.map((s) => [s.milestone, s]));

  for (const { milestone, offsetDays, title } of MILESTONES) {
    const dueDate = addDays(policy.expirationDate!, -offsetDays);
    const found = byMilestone.get(milestone);

    if (found) {
      if (found.dueDate !== dueDate || found.agentName !== policy.agent) {
        await db
          .update(suspensesTable)
          .set({ dueDate, agentName: policy.agent })
          .where(eq(suspensesTable.id, found.id));
        counts.updated += 1;
      }
    } else {
      const inserted = await db
        .insert(suspensesTable)
        .values({
          scope: policy.scope,
          policyId: policy.id,
          agentName: policy.agent,
          milestone,
          title,
          dueDate,
          status: "open",
        })
        .onConflictDoNothing()
        .returning();
      if (inserted.length) counts.created += 1;
    }
  }

  return counts;
}

/** Reconcile suspenses across every policy. Used by the regenerate endpoint. */
export async function syncAllSuspenses(
  scope?: "demo" | "live",
): Promise<SyncCounts> {
  const counts: SyncCounts = { created: 0, updated: 0, removed: 0 };
  const policies = scope
    ? await db
        .select()
        .from(policiesTable)
        .where(eq(policiesTable.scope, scope))
    : await db.select().from(policiesTable);
  for (const policy of policies) {
    await syncPolicySuspenses(policy.id, counts);
  }
  return counts;
}
