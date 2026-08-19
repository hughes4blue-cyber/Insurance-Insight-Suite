---
name: RBAC, demo mode, and customer portal
description: How roles, demo-no-login mode, Clerk provider isolation, presigned uploads, and COI serving fit together in the Affinity Risk CRM.
---

# Roles, demo mode, portal

## Least-privilege role defaulting and escalation control
**Rule:** A verified staff-domain user with no explicit role must default to the LEAST-privileged staff role (agent), never executive — even when the bootstrap executive list is empty. Bootstrap executive emails always resolve to executive and cannot be demoted by stale/lower Clerk metadata. Other executives come from explicit metadata. A staff-role mutation endpoint must not let a non-executive assign the executive role or modify anyone who currently resolves to executive (server-side check, not just UI).
**Why:** A prior implementation defaulted everyone to executive when the bootstrap list was unset, and let management escalate themselves/peers to executive — both broken access control. UI hiding is not sufficient; enforce server-side.
**How to apply:** In production, ensure at least one bootstrap executive email exists or the agency can lock itself out of role management. Evaluate that bootstrap list before metadata when resolving roles.

## Unscoped object routes are management-only
**Rule:** A generic private-object accessor with no per-object ACL (e.g. `GET /storage/objects/*`) must be management/executive-only. Agents and customers download files exclusively through the policy-scoped, access-checked document route so they cannot reach files outside their book by guessing object paths.

## ClerkProvider stays mounted in all modes; demo just skips the session gate
**Rule:** `ClerkProvider` must be mounted in EVERY mode (no NODE_ENV/demo gating on the provider itself). Demo mode (dev, `GET /api/demo/status` → `{demoMode:true}`) does not remove the provider — it simply renders the CRM directly with a synthetic executive identity and requires no session. Live mode gates rendering on `<Show when="signed-in">`.
**Why:** This is a project auth constraint. An earlier attempt bifurcated into a provider-less demo app + a provider-wrapped live app; that was rejected as a contract violation and made shared components fragile. With the provider always mounted, Clerk hooks never crash in any mode, so provider-presence is not something to design around.
**How to apply:** Keep `ClerkProvider` above the demo/live branch (`AppRoot`). Demo/live is only about whether a session is required, not whether Clerk exists.

## Presigned upload flow
**Rule:** Request URL body field is `size` (min 1), not `sizeBytes`. Response gives `uploadURL` (absolute GCS) + `objectPath`. PUT the file with **raw `fetch`** (NOT the generated `customFetch`) because the URL is absolute/off-origin, then attach via `POST /policies/:id/documents` with `{objectPath, contentType, sizeBytes}` (this attach body DOES use `sizeBytes`).
**Why:** Two different schemas use different field names for the byte count; mixing them causes silent 400s.

## Router mount order vs. per-object access checks
**Rule:** Routers exposing per-object access-checked endpoints that customers/agents legitimately use (e.g. documentsRouter: policy-scoped documents, COI, downloads) must be mounted BEFORE any router that applies a blanket `router.use(requireStaff)` / `requireManagement`. A sub-router mounted with a path-less `.use()` guard runs that guard for EVERY request flowing through it (it's mounted at "/"), so if it sits earlier in the chain it 403s customers before they ever reach the later access-checked handlers.
**Why:** documentsRouter was mounted after leadsRouter (which has a blanket `requireStaff`); customers got 403 on their own `/policies/:id/documents` and `coi.pdf` instead of the intended access-checked 200/404 — silently breaking the portal's document/COI access.
**How to apply:** Keep documentsRouter in the "any authenticated identity" group (with portal/storage), above the staff-only CRM routers.

## NO_MATCH sentinel must never enter a DB query
**Rule:** The agent-scoping "match nothing" sentinel (a NUL-byte string like `"\u0000__no_agent__"`) is safe only in in-memory JS filters. Never push it into a Drizzle/Postgres `eq()` condition — Postgres rejects NUL bytes in text and the whole query 500s. For an agent with no `agentName`, short-circuit to an empty response instead of filtering on the sentinel.
**Why:** `GET /suspenses` filtered at the DB level with the sentinel and returned 500 for any agent lacking an assigned agentName (a valid least-privilege state).
**How to apply:** In DB-filtered list routes, detect `isAgent(id) && !id.agentName` and return empty early; reserve sentinel comparisons for JS `.filter()`/`===` paths only.

## Production demo mode is intentional, not a leak
**Rule:** `.replit` sets `[userenv.production] DEMO_MODE="true"` on purpose — the published app is currently a public no-login demo. Do NOT "fix" this by flipping it to false; that would wall the whole app behind Clerk and show an empty app (the `live` scope starts empty).
**Why:** It is not a real-data leak: the demo identity is confined to `scope='demo'` rows; real client data lives in `scope='live'` and requires a Clerk session + `x-affinity-live: 1` header. A code review flagged this as "production runs demo-open" — technically true but the scope isolation means no live data is exposed. It stays on until machine ingest / go-live.
**How to apply:** Treat demo-mode-in-prod as a product decision. Only turn it off when the agency is ready to go live, and confirm with the user first (it changes the entire published experience).

## Existing Clerk sessions automatically select live scope
**Rule:** When demo mode is globally enabled, any valid signed-in Clerk session must automatically enable the browser's live override, clear cached demo queries, and wait until the live request header is ready before mounting authenticated API consumers.
**Why:** Users may sign in through a parent or combined application rather than the CRM's demo-sidebar button. Requiring that one button left already-authenticated users looking at demo data and could also reuse cached demo dashboard responses.
**How to apply:** Keep signed-out visitors in the public demo. Treat either the explicit override or an authenticated Clerk session as live intent, and preserve the `x-affinity-live: 1` server requirement so a forged header without a session remains unauthorized.

## public-objects route is not truly public in live mode
**Rule:** `GET /storage/public-objects/*` is mounted after `attachIdentity`, so despite the "public" name it still requires a session in live mode (demo identity satisfies it in demo mode). Keep the comment accurate; don't add a truly-unauthenticated public handler unless something actually needs it (mount it before the auth boundary if so).

## COI serving precedence
**Rule:** `GET /policies/:id/coi.pdf` must serve an uploaded COI first (most-recent document of type `certificate_of_insurance` with an `objectPath`), and only fall back to the generated PDF (`buildCoiPdf`) when none exists or the object is missing.
**Why:** Requirement is "uploaded file if present, else generated fallback"; an always-generate implementation silently ignores real uploaded certificates.
