# AgencyCRM — Insurance Agency CRM

A CRM for insurance agencies (a refined alternative to Nowcerts): manages the full lead-to-policy lifecycle, segments business by channel and client type, and preserves lead data after conversion to a policy.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- API contract (source of truth): `lib/api-spec/openapi.yaml` — regenerate hooks/schemas after editing.
- DB schema (source of truth): `lib/db/src/schema/` — `leads.ts`, `policies.ts`, `documents.ts`, `carriers.ts`, `suspenses.ts`, `settings.ts`, re-exported from `index.ts`.
- API routes: `artifacts/api-server/src/routes/` — `leads.ts`, `policies.ts`, `documents.ts`, `carriers.ts`, `suspenses.ts`, `settings.ts`, `dashboard.ts`, registered in `index.ts`. Mounted at `/api`.
- Suspense sync logic (server): `artifacts/api-server/src/lib/suspense-sync.ts` — `syncPolicySuspenses(policyId)` / `syncAllSuspenses()`; called by policy routes and the regenerate endpoint.
- Suspense color logic (frontend): `artifacts/crm/src/lib/suspense.ts` — `suspenseTone`/`TONE_STYLES`/`daysUntil`/`dueLabel`; thresholds come from GET /settings/colors.
- Frontend: `artifacts/crm/` — React + Vite web app at previewPath `/`.
- Generated client hooks + Zod schemas: `lib/api-zod/` (imported by both server and client).

## Architecture decisions

- Contract-first: OpenAPI spec drives generated React Query hooks and Zod schemas; server validates I/O with the same schemas.
- Enum-like fields (channel, clientType, stage, status, renewalStatus, etc.) are stored as `text` columns, constrained by Zod at the API boundary rather than Postgres enums, to keep stage/status sets easy to evolve.
- Leads persist independently of policies (lead rows are never deleted on conversion) — directly addresses the Nowcerts data-loss problem.
- Demo/live data isolation: every tenant table (leads, policies, documents, suspenses, carriers, emails, settings, customer_links) carries a `scope` text column ('demo'|'live', DEFAULT 'demo' so pre-existing prod rows backfill to demo on publish; live starts empty). The public demo (demo mode on, full-access demo executive) is a sandbox that can never read or mutate real client data. `dataScope(identity)` in `access.ts` = `demoMode ? 'demo' : 'live'`. **Invariant: every tenant INSERT must explicitly stamp `scope` (the DEFAULT is only a backfill), every tenant READ must filter by `dataScope`, and every id-based UPDATE/DELETE must be gated by scope.** `demo-seed.ts` only ever deletes/reseeds `scope='demo'`. `settings` has a unique index on `scope` with an atomic `onConflictDoNothing` get-or-create (one row per scope, no fixed SETTINGS_ID). The generated response Zod schemas strip the unknown `scope` field, so no codegen is needed. Per-session `x-affinity-live: 1` forces a live (Clerk-authenticated) identity even in a demo deployment; without a Clerk session it 401s.
- Dashboard aggregation is computed in-process from full table reads (dataset is small for a single agency); revisit with SQL aggregation if data grows large.
- Drizzle `timestamp` columns return `Date` objects; routes serialize `createdAt` to ISO strings before Zod parsing (the response schemas expect `date-time` strings).

## Authentication & security

- Auth provider: Replit-managed Clerk (whitelabel). Both agency staff and (future) external insureds authenticate through Clerk. Web uses same-origin cookie auth via the Clerk proxy — no Bearer tokens.
- Server: `artifacts/api-server/src/app.ts` trusts the proxy, mounts the Clerk proxy path before body parsers, applies `clerkMiddleware`, tightened CORS (Replit domains + localhost + no-origin), and a 300/min rate limiter. `src/middlewares/auth.ts` exposes `requireAuth` (via `getAuth`) and `machineIngestGuard` (x-api-key `INGEST_API_KEY`, fail-closed, allows ONLY `POST /leads` for machine ingest). `routes/index.ts`: `/healthz` public; all data routers behind `machineIngestGuard` + `requireAuth`.
- Client: `App.tsx` wraps everything in `ClerkProvider` (verbatim `publishableKeyFromHost` + `VITE_CLERK_PROXY_URL` wiring, no NODE_ENV gates). Public Landing at `/`, `/sign-in/*?` + `/sign-up/*?` Clerk pages, CRM gated behind `<Show when="signed-in">`; signed-out users hitting protected paths redirect to `/`. Query cache is cleared on user change to prevent cross-account data leaks. Branded Clerk appearance uses `@clerk/themes` shadcn theme (`cssLayerName: "clerk"`, `optimize:false` in Tailwind); logo at `public/affinity-logo-navy.png`. Logout + current user shown in the sidebar footer.
- Machine ingest (`INGEST_API_KEY`) is deferred until Fleetlytics goes live; demo mode is currently on.

### Roles & access control

- Four roles resolved server-side per request in `artifacts/api-server/src/lib/access.ts` (`attachIdentity` middleware): `executive`, `management`, `agent`, `customer`. Staff are recognized by a verified `@affinityrisk.com` email; role/agentName overrides live in Clerk `publicMetadata`, except bootstrap executive emails always remain executive even if stale lower-role metadata exists. Customers are non-staff users with rows in `customer_links` mapping their Clerk user id to one or more client names.
- Role defaulting is least-privilege: a verified staff-domain user with no explicit `publicMetadata.role` defaults to `agent`. Executives come only from an explicit `role` or the `EXECUTIVE_EMAILS` bootstrap list (ensure at least one bootstrap executive exists in prod, or the agency locks itself out of role management).
- Demo mode (dev, `GET /api/demo/status` → `{demoMode:true}`): NO login. `attachIdentity` yields a full-access demo `executive` identity; frontend renders the CRM directly with no Clerk. Live/prod enforces Clerk auth + roles.
- Per-session live override: an individual browser can opt out of global demo mode and use its real Clerk account by sending header `x-affinity-live: 1`. Client stores the flag in `artifacts/crm/src/lib/live-mode.ts` (localStorage); `App.tsx` registers it via `setHeaderGetter(liveOverrideHeaders)` so every `customFetch` call carries it (raw-fetch callers like Finneas must add it manually). `AppContent` automatically sets the override for any existing signed-in Clerk session (including one established by a parent/combined app), clears cached demo queries, and waits for the header to be ready before mounting live API consumers. Signed-out visitors remain in the demo. Server `attachIdentity` skips the demo short-circuit when the header is present (requires a Clerk session). The header can only *reduce* access (demo identity is full-access executive). Demo sidebar footer "Sign in with your account" still sets the override + full-reloads to `/sign-in`; sign-out clears it.
- Guards (`access.ts`): `requireStaff` (blocks customers), `requireManagement` (executive/management only), and `agentScope`/NO_MATCH sentinel for agent book-of-business filtering. Applied across dashboard, suspenses, carriers, emails, settings, storage routers. Agents strictly see only policies/leads/suspenses for their own `agentName`.
- Customer portal API: `GET /api/portal/policies` (agent-scoped to the caller's linked clients). Access admin (management+): `GET/POST/PATCH/DELETE /api/customer-links` + `POST /api/customer-links/:id/resend`, `GET /api/staff` + `PATCH /api/staff/:userId` (set role/agentName). Note: the access router mounts at `/api` (no `/access` prefix), so paths are `/api/customer-links`, `/api/staff`. PATCH edits the email on a *pending* invite (rejected once claimed); resend re-checks for a now-verified Clerk account (claims → active) and is the hook point for the invitation email once it exists. Pending rows in the Access UI expose resend + inline email edit; active rows only expose revoke. Escalation control: non-executives cannot assign the `executive` role nor modify a user who currently resolves to executive (server-side, not just UI).
- Generic unscoped private-object route `GET /api/storage/objects/*` is management-only (no per-object ACL). Agents/customers download documents exclusively via the policy-scoped, access-checked `GET /api/policies/:id/documents/:docId/download`.
- Object storage (App Storage): `POST /api/storage/uploads/request-url` returns a GCS presigned PUT URL + `objectPath`; the client PUTs the file directly to GCS (raw fetch, NOT customFetch — the URL is absolute), then attaches it via `POST /api/policies/:id/documents` with `{objectPath, contentType, sizeBytes}`. `RequestUploadUrlBody` uses `size` (not `sizeBytes`). Download proxied + access-checked at `GET /api/policies/:id/documents/:docId/download`.
- COI: `GET /api/policies/:id/coi.pdf` serves an uploaded certificate file if present, else a generated PDF fallback (`lib/coi.ts` / `buildCoiPdf`).

### Frontend role wiring

- `artifacts/crm/src/App.tsx`: `QueryClientProvider` outermost → `AppRoot` mounts `ClerkProvider` in ALL modes (no NODE_ENV/demo gating on the provider) → `AppContent` fetches `useGetDemoStatus`. Demo → `DemoApp` (RoleProvider with demo executive; renders CRM directly, no session required). Live → `LiveApp` (session gating): signed-in fetches `useGetIdentity`; `customer` role → `CustomerPortal`, staff → `StaffApp`. Query cache cleared on Clerk user change.
- `artifacts/crm/src/lib/role.tsx`: `Identity` type, `RoleProvider`/`useRole`, helpers `isManagement`/`isExecutive`/`isAgent`/`isCustomer`.
- `ClerkProvider` is always mounted (`AppRoot`), so Clerk hooks (`useClerk`/`useUser`) are safe to call in any mode. Demo mode still shows a static sidebar footer (no real user) via `LiveSidebarFooter` gated on `!identity.demoMode` — a UX choice, not a crash guard.
- Sidebar filters nav by role (executive/management see Executive dashboard, Settings, Access; agents do not). `StaffApp` route guards redirect agents away from management-only screens.
- Pages: `pages/portal.tsx` (customer portal), `pages/access.tsx` (staff roles + customer link admin, management+; the executive role option is hidden from non-executives).

## Product

- Executive Dashboard: agency-wide financial rollups (premium, commission, collection rate, at-risk, renewal rate) plus a 2x2 segment breakdown (broker/retail x transportation/traditional commercial).
- Employee Workspace: per-agent metrics, upcoming follow-ups, recent activity.
- Pipeline: kanban board of leads across 8 sales stages, filterable by channel and client type.
- Leads: searchable/filterable list + editable detail.
- Policies: list + editable detail with financials, carrier/underwriting, renewal data, and document attachments.
- Renewals: policies expiring within 3 months with renewal metrics.
- Suspenses: renewal action items auto-generated at 90/60/30-day marks before each policy's expiration (info_90 "Work on information", carrier_60 "Information to carrier", quote_30 "Where is my quote"), assigned to the policy's agent. Generation is automatic: policy create/update calls `syncPolicySuspenses`, policy delete cascades. Sync is idempotent (dedupes by policyId:milestone, preserving status/note) and removes open suspenses when a policy becomes ineligible (cancelled/expired/non_renewal or no expiration), keeping completed ones as history. Manual "Regenerate" (POST /suspenses/regenerate → `syncAllSuspenses`) is a repair/admin path. Filter by agent/status; mark complete/reopen; per-item notes.
- Manual suspenses (lead follow-ups): users can attach an ad-hoc follow-up (milestone `manual`, custom title + due date) to a lead from the Leads detail page — e.g. "follow up with carrier Amtrust on quote status". `suspensesTable.policyId` is nullable and a nullable `leadId` FK (cascade) was added, so a suspense is keyed to a lead OR a policy. Created via `POST /suspenses` (`createSuspense`; agents forced to their own agentName, managers may assign); listed with `?leadId=`. They flow through the same list/calendar/reports/complete-reopen surfaces (lead-linked items link to `/leads/:id` and show their title). The sync engine never touches `manual` rows (skipped in ineligible-policy cleanup; the upsert loop only iterates the 3 auto milestones), so regenerate cannot delete them. Report/list/calendar aggregations use a `policyOf(s)` null-guard and fall back to the lead for clientName/channel/clientType.
- Calendar: month grid plotting suspenses on their due dates, color-coded by urgency.
- Reports (Renewal Report): rollup cards (open/overdue/due-soon/complete/at-risk), by-agent and by-milestone breakdowns, overdue/upcoming lists.
- Settings: editable color thresholds (redDays/yellowDays) that drive suspense urgency coloring across list, calendar, reports, and policy timeline.
- Carriers: carrier contact/underwriter directory.
- Finneas (AI assistant): dedicated sidebar page (`pages/finneas.tsx`, all staff) — answers questions about the agency's own data (role-scoped), drafts emails/messages, and acts as a general assistant. Backed by `POST /api/finneas/chat` (SSE stream, `requireStaff`); context is a role-scoped snapshot in `src/lib/finneas-context.ts` (uses the same scope* RBAC helpers). Uses OpenAI via `@workspace/integrations-openai-ai-server`. The frontend uses raw `fetch` (not `customFetch`) to read the stream and renders Markdown via `react-markdown` + `prose`.

## Branding

- Affinity Risk palette: primary = navy `hsl(210 73% 17%)` (#0A2540 family), accent = gold `hsl(41 55% 54%)` (#C9A24A). Driven by CSS vars in `artifacts/crm/src/index.css` (primary, ring, chart-1/2, sidebar-*) plus the Clerk `colorPrimary` in `App.tsx`.
- Logo assets: `artifacts/crm/src/assets/affinity-logo.png` (white, for the dark sidebar/portal) and `artifacts/crm/public/affinity-logo-navy.png` (navy, for light backgrounds — Landing/Splash/Clerk). Favicon is a navy shield in `public/favicon.svg`. The navy logo is derived from the white one (white→navy recolor, gold preserved).
- Sidebar active nav item uses a gold left indicator + gold icon (`sidebar-primary`).

## User preferences

- No emojis in the UI.

## Gotchas

- After editing `lib/api-spec/openapi.yaml`, run `pnpm --filter @workspace/api-spec run codegen` before typechecking server/client.
- Drizzle `timestamp` fields come back as `Date`; convert to ISO string before parsing with a generated `*Response` Zod schema, or you get a ZodError (`expected string, received date`).
- Restart the `artifacts/api-server: API Server` workflow after route changes; the frontend is `artifacts/crm: web`.

## AI integrations

- OpenAI access is via `@workspace/integrations-openai-ai-server` (Replit AI Integrations proxy; env `AI_INTEGRATIONS_OPENAI_BASE_URL` / `AI_INTEGRATIONS_OPENAI_API_KEY`). No user-supplied API key. Import `openai` from the package.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
