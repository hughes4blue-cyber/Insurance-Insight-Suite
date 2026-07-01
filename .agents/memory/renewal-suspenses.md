---
name: Renewal suspense engine
description: Design of the renewal suspense (action-item) system in the Affinity Risk CRM — generation, dedupe, and color-coding.
---

## What it is
Suspenses are renewal action items generated per policy at three milestones before expiration: info_90 (90 days), carrier_60 (60 days), quote_30 (30 days). Each is assigned to the policy's agent.

## Regeneration is idempotent
POST /suspenses/regenerate dedupes by the `policyId:milestone` pair. Re-running must NOT wipe user work — it preserves the existing row's `status` and `note` when a milestone already exists for a policy.
**Why:** agents mark items complete and add notes; a naive delete-and-recreate would destroy that. **How to apply:** any change to regeneration must keep the dedupe-by-pair + preserve-status/note behavior.

## Color thresholds are data, not constants
Urgency colors (red/yellow/green) are driven by a single-row settings table (redDays default 3, yellowDays default 10) served at GET /settings/colors, editable on the Settings screen. Frontend logic lives in `artifacts/crm/src/lib/suspense.ts` (`suspenseTone`, `TONE_STYLES`, `daysUntil`, `dueLabel`) and is reused by the suspenses list, calendar, reports, and the policy-detail renewal timeline.
**Why:** thresholds must stay consistent everywhere and be agency-configurable. **How to apply:** never hardcode day cutoffs in a page; read thresholds from GET /settings/colors and pass them to `suspenseTone`.

## dueDate is a text date
Suspense `dueDate` is stored/served as a plain date string (YYYY-MM-DD), not a timestamp. `daysUntil` compares against today's UTC midnight to avoid off-by-one from timezones.
