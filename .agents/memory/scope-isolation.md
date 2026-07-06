---
name: Demo/live scope isolation
description: The scope column that keeps the public demo sandbox from touching real client data, and the invariants every route must uphold.
---

# Demo/live scope isolation

Single prod DB serves both the public demo (demo mode on, full-access demo
"executive" identity) and real "live" agency data. Isolation is enforced by a
`scope` text column ('demo' | 'live') on **every** tenant table (leads,
policies, documents, suspenses, carriers, emails, settings, customer_links).

`dataScope(identity)` in `artifacts/api-server/src/lib/access.ts` returns
`demoMode ? 'demo' : 'live'`. Machine-ingest and customers resolve to 'live';
the demo identity resolves to 'demo'.

## Invariants (must hold for every tenant table access)

- **Every INSERT explicitly stamps `scope`.** The column DEFAULT is 'demo' and
  exists ONLY to backfill pre-existing prod rows to demo on publish — never rely
  on it for new writes.
- **Every READ filters by `dataScope(identity)`.**
- **Every id-based UPDATE/DELETE is gated by scope** (add
  `eq(table.scope, dataScope(req.identity))` alongside the id predicate), so an
  id from one scope can't mutate a row in the other.
- `demo-seed.ts` only ever deletes/reseeds `scope='demo'` and calls
  `syncAllSuspenses('demo')` — it can never touch live rows.
- Internal helpers that take a bare id (e.g. `syncPolicySuspenses(policyId)`)
  derive scope from the fetched parent row and filter child queries by it, even
  though current callsites only pass in-scope ids.

**Why:** the demo is public; without per-row scoping a prospect in the demo
sandbox could read or delete real client PII, or live users would see fake demo
rows. Backfill-to-demo on publish means the isolation is fail-safe: unlabelled
legacy rows become demo, and live starts empty.

## Settings quirk

`settings` has a UNIQUE index on `scope` (`settings_scope_unique`) and uses an
atomic `insert().onConflictDoNothing({ target: settingsTable.scope })` +
select get-or-create — one settings row per scope, no fixed SETTINGS_ID. Do not
reintroduce a hardcoded settings id.

## Codegen

Generated `*Response` Zod schemas strip unknown fields, so adding `scope` to the
tables needs NO OpenAPI/codegen change — `scope` simply never appears in API
responses.
