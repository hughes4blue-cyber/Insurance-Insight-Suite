/**
 * One-time, idempotent normalization of legacy free-text policy coverage-line
 * (`policies.type`) and document (`documents.type`) values to the canonical
 * keys defined in `@workspace/db` vocab. Safe to re-run: rows already in
 * canonical form are skipped, and unknown values are left untouched.
 *
 * Run: pnpm --filter @workspace/scripts run normalize-vocab
 */
import { eq } from "drizzle-orm";
import {
  db,
  pool,
  policiesTable,
  documentsTable,
  canonicalizeCoverageLine,
  canonicalizeDocumentType,
} from "@workspace/db";

async function main(): Promise<void> {
  let policiesUpdated = 0;
  const policies = await db.select().from(policiesTable);
  for (const p of policies) {
    const canonical = canonicalizeCoverageLine(p.type);
    if (canonical && canonical !== p.type) {
      await db
        .update(policiesTable)
        .set({ type: canonical })
        .where(eq(policiesTable.id, p.id));
      policiesUpdated += 1;
    }
  }

  let documentsUpdated = 0;
  const documents = await db.select().from(documentsTable);
  for (const d of documents) {
    const canonical = canonicalizeDocumentType(d.type);
    if (canonical && canonical !== d.type) {
      await db
        .update(documentsTable)
        .set({ type: canonical })
        .where(eq(documentsTable.id, d.id));
      documentsUpdated += 1;
    }
  }

  console.log(
    `Normalized ${policiesUpdated} policy type(s) and ${documentsUpdated} document type(s).`,
  );
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
