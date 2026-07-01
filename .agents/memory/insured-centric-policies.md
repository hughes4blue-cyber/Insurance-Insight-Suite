---
name: Insured-centric policies & coverage lines
description: Why the Policies experience is grouped by insured (client) with no dedicated table, and how coverage-line/document-type text values stay canonical.
---

# Insured-centric policies & coverage lines

The Policies experience is organized around the **insured (client)**, not a flat policy list. There is intentionally **no insureds/clients DB table** — insureds are derived at render time by grouping `policies` rows on client name.

**Why:** Mirrors how an agency works (one client, many policies across coverage lines) without adding a normalized client entity the product didn't need yet.

**How to apply:** Grouping assumes consistent client naming and one segment per client — name variants or mixed channel/clientType across a client's policies will fragment rows or show the first-seen segment. If a real insureds table is ever added, revisit this grouping.

## Coverage line & document type stay canonical text
Policy coverage line and document type are stored as free `text` (same rationale as other enum-like fields: easy to evolve), but constrained toward canonical snake_case keys. The UI shows controlled dropdowns and renders via label helpers that fall back to the raw value, so unknown/legacy values still display.

**Why:** Display-only fallback is not enough — a diff-based review will (correctly) reject "normalization" that only lives in a manual SQL run, because a reseed loses it. Normalization must be reproducible in code.

**How to apply:** Canonicalization (synonym maps like `WC`→`workers_compensation`, `COI`→`certificate_of_insurance`) lives in `@workspace/db` so both the server and scripts share it. Canonicalize on **write** in the routes, and provide an **idempotent** script to fix existing rows (safe to re-run; leaves unknown values untouched). When adding a new line/type, update both the label map (frontend) and the synonym/canonical set (lib).
