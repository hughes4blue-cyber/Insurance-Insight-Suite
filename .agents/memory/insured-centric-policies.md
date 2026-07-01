---
name: Insured-centric policies & coverage lines
description: Why the Policies tab is an "Insureds" view grouped by client name, and the canonical coverage-line/document-type vocabularies.
---

# Insured-centric policies & coverage lines

The Policies experience is organized around the **insured (client)**, not a flat policy list. There is intentionally **no insureds/clients DB table** — insureds are derived at render time by grouping `policies` rows on `clientName`. The list lives at `/insureds` (with `/policies` kept as an alias), and `/insureds/:name` (URL-encoded client name) is the insured detail; `/policies/:id` remains the full policy editor.

**Why:** Mirrors how an agency works (one client, many policies across coverage lines) without adding a normalized client entity the product didn't need yet.

**How to apply:** Grouping assumes consistent client naming and one segment per client — name variants or mixed channel/clientType across a client's policies will fragment rows or show the first-seen segment. If a real insureds table is ever added, revisit this grouping.

## Coverage line & document type are canonical-key vocabularies
Policy `type` (coverage line) and document `type` are stored as free text but constrained in the UI to canonical snake_case keys via label maps in `artifacts/crm/src/lib/constants.ts`. Use the `coverageLineLabel` / `documentTypeLabel` helpers to render — they fall back to the raw value so legacy/unknown values still display.

**Why:** Keeps the enum-like sets easy to evolve (same rationale as other text-not-pg-enum fields) while giving controlled dropdowns.

**How to apply:** When introducing a new coverage line or doc type, add it to the label map. When importing/seeding data, normalize incoming free-text values to the canonical keys (a one-time SQL UPDATE was used for the original seed) or they'll only render via the raw-value fallback and won't match the dropdowns.
