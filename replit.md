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
- Dashboard aggregation is computed in-process from full table reads (dataset is small for a single agency); revisit with SQL aggregation if data grows large.
- Drizzle `timestamp` columns return `Date` objects; routes serialize `createdAt` to ISO strings before Zod parsing (the response schemas expect `date-time` strings).

## Authentication & security

- Auth provider: Replit-managed Clerk (whitelabel). Both agency staff and (future) external insureds authenticate through Clerk. Web uses same-origin cookie auth via the Clerk proxy — no Bearer tokens.
- Server: `artifacts/api-server/src/app.ts` trusts the proxy, mounts the Clerk proxy path before body parsers, applies `clerkMiddleware`, tightened CORS (Replit domains + localhost + no-origin), and a 300/min rate limiter. `src/middlewares/auth.ts` exposes `requireAuth` (via `getAuth`) and `machineIngestGuard` (x-api-key `INGEST_API_KEY`, fail-closed, allows ONLY `POST /leads` for machine ingest). `routes/index.ts`: `/healthz` public; all data routers behind `machineIngestGuard` + `requireAuth`.
- Client: `App.tsx` wraps everything in `ClerkProvider` (verbatim `publishableKeyFromHost` + `VITE_CLERK_PROXY_URL` wiring, no NODE_ENV gates). Public Landing at `/`, `/sign-in/*?` + `/sign-up/*?` Clerk pages, CRM gated behind `<Show when="signed-in">`; signed-out users hitting protected paths redirect to `/`. Query cache is cleared on user change to prevent cross-account data leaks. Branded Clerk appearance uses `@clerk/themes` shadcn theme (`cssLayerName: "clerk"`, `optimize:false` in Tailwind); logo at `public/logo.svg`. Logout + current user shown in the sidebar footer.
- Machine ingest (`INGEST_API_KEY`) is deferred until Fleetlytics goes live; demo mode is currently on.
- Roles (admin/agent/insured) + insured-portal data isolation are NOT yet built — future scope, confirm before implementing customer-facing insured screens.

## Product

- Executive Dashboard: agency-wide financial rollups (premium, commission, collection rate, at-risk, renewal rate) plus a 2x2 segment breakdown (broker/retail x transportation/traditional commercial).
- Employee Workspace: per-agent metrics, upcoming follow-ups, recent activity.
- Pipeline: kanban board of leads across 8 sales stages, filterable by channel and client type.
- Leads: searchable/filterable list + editable detail.
- Policies: list + editable detail with financials, carrier/underwriting, renewal data, and document attachments.
- Renewals: policies expiring within 3 months with renewal metrics.
- Suspenses: renewal action items auto-generated at 90/60/30-day marks before each policy's expiration (info_90 "Work on information", carrier_60 "Information to carrier", quote_30 "Where is my quote"), assigned to the policy's agent. Generation is automatic: policy create/update calls `syncPolicySuspenses`, policy delete cascades. Sync is idempotent (dedupes by policyId:milestone, preserving status/note) and removes open suspenses when a policy becomes ineligible (cancelled/expired/non_renewal or no expiration), keeping completed ones as history. Manual "Regenerate" (POST /suspenses/regenerate → `syncAllSuspenses`) is a repair/admin path. Filter by agent/status; mark complete/reopen; per-item notes.
- Calendar: month grid plotting suspenses on their due dates, color-coded by urgency.
- Reports (Renewal Report): rollup cards (open/overdue/due-soon/complete/at-risk), by-agent and by-milestone breakdowns, overdue/upcoming lists.
- Settings: editable color thresholds (redDays/yellowDays) that drive suspense urgency coloring across list, calendar, reports, and policy timeline.
- Carriers: carrier contact/underwriter directory.

## User preferences

- No emojis in the UI.

## Gotchas

- After editing `lib/api-spec/openapi.yaml`, run `pnpm --filter @workspace/api-spec run codegen` before typechecking server/client.
- Drizzle `timestamp` fields come back as `Date`; convert to ISO string before parsing with a generated `*Response` Zod schema, or you get a ZodError (`expected string, received date`).
- Restart the `artifacts/api-server: API Server` workflow after route changes; the frontend is `artifacts/crm: web`.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
