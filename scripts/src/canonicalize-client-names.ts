/**
 * One-time, idempotent backfill that canonicalizes existing
 * `policies.clientName` values. Rows are grouped by their normalized name key
 * (trim + collapse whitespace + lowercase); within each group the most-common
 * cleaned spelling wins and every row in the group is updated to it. Safe to
 * re-run: rows already at their canonical spelling are skipped.
 *
 * Run: pnpm --filter @workspace/scripts run canonicalize-client-names
 */
import { eq } from "drizzle-orm";
import {
  db,
  pool,
  policiesTable,
  normalizeClientNameKey,
  pickCanonicalClientName,
} from "@workspace/db";

async function main(): Promise<void> {
  const policies = await db.select().from(policiesTable);

  const groups = new Map<string, typeof policies>();
  for (const p of policies) {
    const key = normalizeClientNameKey(p.clientName);
    if (!key) continue;
    const bucket = groups.get(key);
    if (bucket) bucket.push(p);
    else groups.set(key, [p]);
  }

  let updated = 0;
  for (const bucket of groups.values()) {
    const canonical = pickCanonicalClientName(bucket.map((p) => p.clientName));
    if (!canonical) continue;
    for (const p of bucket) {
      if (p.clientName !== canonical) {
        await db
          .update(policiesTable)
          .set({ clientName: canonical })
          .where(eq(policiesTable.id, p.id));
        updated += 1;
      }
    }
  }

  console.log(`Canonicalized ${updated} policy client name(s).`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
