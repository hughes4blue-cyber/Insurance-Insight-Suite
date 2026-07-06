---
name: Renewal suspense engine
description: Design of the renewal suspense (action-item) system in the Affinity Risk CRM — generation, dedupe, and color-coding.
---

## What it is
Suspenses are renewal action items generated per policy at three milestones before expiration: info_90 (90 days), carrier_60 (60 days), quote_30 (30 days). Each is assigned to the policy's agent.

## Generation is automatic + idempotent
Suspenses sync automatically on policy lifecycle events (create/update in the policies route call `syncPolicySuspenses`); policy delete cascades via FK. The manual POST /suspenses/regenerate is a repair/admin path that runs `syncAllSuspenses` over every policy — not the primary mechanism.
Sync dedupes by the `policyId:milestone` pair and preserves the existing row's `status` and `note`. Eligible = active-ish status (not cancelled/expired/non_renewal) AND has an expirationDate. When a policy becomes ineligible, sync deletes its OPEN suspenses but keeps COMPLETED ones as history.
**Why:** renewals must be a hands-off workflow (a manual-only button was rejected in review); and agents' completed/noted work must never be wiped. **How to apply:** any policy write that changes expirationDate/status/agent must call the shared sync; keep dedupe-by-pair + preserve-status/note + open-only-cleanup. A DB unique index on (policy_id, milestone) enforces no duplicates regardless of path.

## Color thresholds are data, not constants
Urgency colors (red/yellow/green) are driven by a single-row settings table (redDays default 3, yellowDays default 10) served at GET /settings/colors, editable on the Settings screen. Frontend logic lives in `artifacts/crm/src/lib/suspense.ts` (`suspenseTone`, `TONE_STYLES`, `daysUntil`, `dueLabel`) and is reused by the suspenses list, calendar, reports, and the policy-detail renewal timeline.
**Why:** thresholds must stay consistent everywhere and be agency-configurable. **How to apply:** never hardcode day cutoffs in a page; read thresholds from GET /settings/colors and pass them to `suspenseTone`.

## dueDate is a text date
Suspense `dueDate` is stored/served as a plain date string (YYYY-MM-DD), not a timestamp. `daysUntil` compares against today's UTC midnight to avoid off-by-one from timezones.

## Manual suspenses (lead follow-ups)
Besides the auto 90/60/30 rows, users can create ad-hoc suspenses with milestone `manual` (custom title). These attach to a lead (nullable `leadId` FK) rather than a policy — `policyId` is now nullable, so a suspense is keyed to a lead OR a policy. Created via `POST /suspenses`; listed with `?leadId=`. They flow through the same list/calendar/reports/complete-reopen machinery.
**Why:** the sync engine only manages policy-keyed auto milestones, so manual rows must be a distinct milestone the sync never touches. **How to apply:** `syncPolicySuspenses` must skip `milestone==='manual'` in its ineligible-policy cleanup (it already ignores them in the upsert loop, which only iterates the 3 auto milestones). Any report/list/calendar aggregation that dereferences `policyMap.get(s.policyId)` must guard `policyId==null` (use a `policyOf(s)` helper) and fall back to the lead for clientName/channel/clientType. The (policy_id, milestone) unique index still allows many manual rows per lead because NULL policyId is distinct in Postgres.
