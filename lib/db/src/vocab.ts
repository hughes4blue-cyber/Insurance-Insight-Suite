/**
 * Canonical vocabularies for policy coverage lines and document types, plus
 * canonicalization from legacy/free-text values (e.g. "WC", "GL", "DEC",
 * "COI") to the stable snake_case keys the UI renders as labels.
 *
 * Storage stays `text` (see architecture decision), but writes are
 * canonicalized so historical/imported values converge on these keys.
 * Unknown values are preserved unchanged so no data is lost.
 */

export const COVERAGE_LINE_KEYS = [
  "workers_compensation",
  "general_liability",
  "commercial_auto",
  "commercial_property",
  "umbrella_excess",
  "professional_liability",
  "cyber",
  "bop",
  "inland_marine",
  "occupational_accident",
  "non_trucking_liability",
  "other",
] as const;

export const DOCUMENT_TYPE_KEYS = [
  "quote",
  "dec_page",
  "certificate_of_insurance",
  "policy",
  "endorsement",
  "application",
  "loss_runs",
  "other",
] as const;

const normKey = (value: string): string =>
  value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");

const buildMap = (
  canonicalKeys: readonly string[],
  synonyms: Record<string, string>,
): Record<string, string> => {
  const map: Record<string, string> = {};
  for (const key of canonicalKeys) map[normKey(key)] = key;
  for (const [syn, canonical] of Object.entries(synonyms)) {
    map[normKey(syn)] = canonical;
  }
  return map;
};

const COVERAGE_LINE_SYNONYMS = buildMap(COVERAGE_LINE_KEYS, {
  wc: "workers_compensation",
  "workers comp": "workers_compensation",
  "workers compensation": "workers_compensation",
  gl: "general_liability",
  "general liability": "general_liability",
  auto: "commercial_auto",
  ca: "commercial_auto",
  "commercial auto": "commercial_auto",
  cp: "commercial_property",
  property: "commercial_property",
  "commercial property": "commercial_property",
  umbrella: "umbrella_excess",
  excess: "umbrella_excess",
  "umbrella/excess": "umbrella_excess",
  eo: "professional_liability",
  "e&o": "professional_liability",
  "errors and omissions": "professional_liability",
  "professional liability": "professional_liability",
  "cyber liability": "cyber",
  "business owners policy": "bop",
  im: "inland_marine",
  "inland marine": "inland_marine",
  cargo: "inland_marine",
  "motor truck cargo": "inland_marine",
  "motor truck cargo (mtc)": "inland_marine",
  mtc: "inland_marine",
  "occupational accident": "occupational_accident",
  "occ acc": "occupational_accident",
  ntl: "non_trucking_liability",
  "non trucking liability": "non_trucking_liability",
  "non-trucking liability": "non_trucking_liability",
});

const DOCUMENT_TYPE_SYNONYMS = buildMap(DOCUMENT_TYPE_KEYS, {
  quote: "quote",
  dec: "dec_page",
  decs: "dec_page",
  "dec page": "dec_page",
  declarations: "dec_page",
  "declarations page": "dec_page",
  dp: "dec_page",
  coi: "certificate_of_insurance",
  certificate: "certificate_of_insurance",
  "certificate of insurance": "certificate_of_insurance",
  acord25: "certificate_of_insurance",
  endt: "endorsement",
  app: "application",
  acord: "application",
  "loss runs": "loss_runs",
  "loss run": "loss_runs",
  lossrun: "loss_runs",
});

const canonicalize = (
  map: Record<string, string>,
  value: string | null | undefined,
): string | null | undefined => {
  if (value === null || value === undefined) return value;
  return map[normKey(value)] ?? value;
};

export const canonicalizeCoverageLine = (
  value: string | null | undefined,
): string | null | undefined => canonicalize(COVERAGE_LINE_SYNONYMS, value);

export const canonicalizeDocumentType = (
  value: string | null | undefined,
): string | null | undefined => canonicalize(DOCUMENT_TYPE_SYNONYMS, value);

/**
 * Client (insured) name canonicalization. Insureds have no dedicated table;
 * they are derived from `policies.clientName`, so keeping that column tidy at
 * write time is what makes grouping consistent across every view and export.
 *
 * - `cleanClientName` trims and collapses internal whitespace (display form).
 * - `normalizeClientNameKey` is the case-insensitive grouping key.
 * - `pickCanonicalClientName` chooses the most-common cleaned spelling among a
 *   set of variants (ties broken alphabetically) so data self-heals on write
 *   and during backfill. Mirrors `artifacts/crm/src/lib/insured.ts`.
 */
export const cleanClientName = (name: string): string =>
  name.trim().replace(/\s+/g, " ");

export const normalizeClientNameKey = (name: string): string =>
  cleanClientName(name).toLowerCase();

export const pickCanonicalClientName = (names: string[]): string | null => {
  const counts = new Map<string, number>();
  for (const raw of names) {
    const cleaned = cleanClientName(raw);
    if (!cleaned) continue;
    counts.set(cleaned, (counts.get(cleaned) ?? 0) + 1);
  }
  if (counts.size === 0) return null;
  return Array.from(counts.entries()).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  )[0][0];
};
