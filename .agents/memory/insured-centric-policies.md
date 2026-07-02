---
name: Insured-centric policies & coverage lines
description: Why the Policies experience is grouped by insured (client) with no dedicated table, and how coverage-line/document-type text values stay canonical.
---

# Insured-centric policies & coverage lines

The Policies experience is organized around the **insured (client)**, not a flat policy list. There is intentionally **no insureds/clients DB table** — insureds are derived at render time by grouping `policies` rows on client name.

**Why:** Mirrors how an agency works (one client, many policies across coverage lines) without adding a normalized client entity the product didn't need yet.

**How to apply:** Grouping is keyed by a normalized client name (`normalizeInsuredKey` in `artifacts/crm/src/lib/insured.ts`: trim + collapse internal whitespace + lowercase) so minor typing variants ("Foo " vs "foo") collapse into one insured. Both the list (`insureds.tsx`) and the detail filter (`insured-detail.tsx`) must use the same key or rows re-fragment. Display name is the most-frequent cleaned variant (deterministic tie-break by localeCompare); mixed channel/clientType renders as "Mixed" via `summarizeSegment`, never first-seen. If a real insureds table is ever added, revisit this grouping.

Client names are now **also canonicalized at the source** (not just at render time): `cleanClientName`/`normalizeClientNameKey`/`pickCanonicalClientName` live in `@workspace/db` (mirroring the frontend insured helpers), the policy create/update routes clean the incoming name and self-heal it to the most-common existing spelling for that key, and an idempotent backfill script (`@workspace/scripts run canonicalize-client-names`) converges existing rows. Frontend render-time grouping still stands as defense-in-depth.

## Coverage line & document type stay canonical text
Policy coverage line and document type are stored as free `text` (same rationale as other enum-like fields: easy to evolve), but constrained toward canonical snake_case keys. The UI shows controlled dropdowns and renders via label helpers that fall back to the raw value, so unknown/legacy values still display.

**Why:** Display-only fallback is not enough — a diff-based review will (correctly) reject "normalization" that only lives in a manual SQL run, because a reseed loses it. Normalization must be reproducible in code.

**How to apply:** Canonicalization (synonym maps like `WC`→`workers_compensation`, `COI`→`certificate_of_insurance`) lives in `@workspace/db` so both the server and scripts share it. Canonicalize on **write** in the routes, and provide an **idempotent** script to fix existing rows (safe to re-run; leaves unknown values untouched). When adding a new line/type, update both the label map (frontend) and the synonym/canonical set (lib).
