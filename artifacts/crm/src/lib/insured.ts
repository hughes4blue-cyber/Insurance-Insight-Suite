export function normalizeInsuredKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function cleanInsuredName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

export function pickCanonicalName(counts: Map<string, number>): string {
  return Array.from(counts.entries()).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  )[0][0];
}

export function summarizeSegment(
  values: string[],
  labels: Record<string, string>,
): string {
  const distinct = Array.from(new Set(values));
  if (distinct.length === 0) return "—";
  if (distinct.length === 1) return labels[distinct[0]] ?? distinct[0];
  return "Mixed";
}
