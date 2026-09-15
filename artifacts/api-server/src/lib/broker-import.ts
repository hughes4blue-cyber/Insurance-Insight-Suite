import { and, eq, isNull, sql } from "drizzle-orm";
import {
  db,
  brokersTable,
  policiesTable,
  type InsertBroker,
} from "@workspace/db";
import { HUBSPOT_BROKERS } from "./hubspot-brokers";

export const normalizeBrokerName = (value: string): string =>
  value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");

/**
 * Idempotently imports the supplied HubSpot export into live scope.  This is
 * intentionally a startup task rather than a route: live broker data cannot
 * be created or overwritten by the demo reset endpoint.
 */
export async function importLiveHubSpotBrokers(): Promise<void> {
  const rows: InsertBroker[] = HUBSPOT_BROKERS.map((broker) => ({
    scope: "live",
    normalizedNameKey: normalizeBrokerName(broker.companyName),
    ...broker,
  }));

  await db.transaction(async (tx) => {
    // A transaction-scoped advisory lock serializes startup imports across
    // multiple API processes without leaving a lock behind on failure.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('affinity-live-hubspot-brokers'))`,
    );

    for (const row of rows) {
      await tx
        .insert(brokersTable)
        .values(row)
        .onConflictDoUpdate({
          target: [brokersTable.scope, brokersTable.normalizedNameKey],
          set: {
            companyName: row.companyName,
            owner: row.owner,
            email: row.email,
            phone: row.phone,
            address: row.address,
            city: row.city,
            state: row.state,
            postalCode: row.postalCode,
            website: row.website,
            domain: row.domain,
            onboardingStatus: row.onboardingStatus,
            commissionRate: row.commissionRate,
            tier: row.tier,
            achReceived: row.achReceived,
            signedContract: row.signedContract,
            w9Received: row.w9Received,
            associatedContacts: row.associatedContacts,
            associatedDeals: row.associatedDeals,
            associatedContactCount: row.associatedContactCount,
            associatedDealCount: row.associatedDealCount,
            openDealCount: row.openDealCount,
            openDealValue: row.openDealValue,
            updatedAt: new Date(),
          },
        });
    }

    // Deal names in HubSpot are the insured/client names used by policies.
    // Keep every matching broker: only a unique match is safe to auto-link.
    const brokers = await tx
      .select()
      .from(brokersTable)
      .where(eq(brokersTable.scope, "live"));
    const brokerByDeal = new Map<string, Set<number>>();
    for (const broker of brokers) {
      for (const deal of broker.associatedDeals) {
        const key = normalizeBrokerName(deal);
        if (!key) continue;
        const matches = brokerByDeal.get(key) ?? new Set<number>();
        matches.add(broker.id);
        brokerByDeal.set(key, matches);
      }
    }
    const policies = await tx
      .select({
        id: policiesTable.id,
        clientName: policiesTable.clientName,
        channel: policiesTable.channel,
      })
      .from(policiesTable)
      .where(eq(policiesTable.scope, "live"));
    for (const policy of policies) {
      if (policy.channel !== "broker") continue;
      const matches = brokerByDeal.get(normalizeBrokerName(policy.clientName));
      if (!matches || matches.size !== 1) continue;
      const brokerId = [...matches][0];
      await tx
        .update(policiesTable)
        .set({ brokerId })
        .where(
          and(
            eq(policiesTable.id, policy.id),
            eq(policiesTable.scope, "live"),
            isNull(policiesTable.brokerId),
          ),
        );
    }
  });
}