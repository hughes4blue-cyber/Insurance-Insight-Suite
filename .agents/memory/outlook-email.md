---
name: Outlook email sending
description: How the CRM sends renewal/suspense emails via a connected Microsoft account, and the pending reconciliation.
---

# Outlook / Microsoft 365 email sending

Agents compose and send renewal/suspense emails from the CRM to the insured or carrier via a connected Microsoft account. Sends are logged in the `emails` table against policy/suspense.

## Server client is a hand-written approximation, not the official connector snippet
`artifacts/api-server/src/lib/outlook.ts` fetches the access token from the Replit connectors proxy (`/api/v2/connection?include_secrets=true&connector_names=outlook`) and calls Microsoft Graph `/me/sendMail`. It never caches the token (fetches fresh per request).

**Why:** The user dismissed the Outlook OAuth flow, so no `connection:` existed to pull the official `renderedContent` snippet from.

**How to apply:** Once a Microsoft account is actually connected (Outlook connector `connector:ccfg_outlook_...`), call `addIntegration(connection:...)`, then replace the token/refresh logic in `outlook.ts` with the official snippet (which includes proper expiry/refresh handling) before relying on it in production. Restart the api-server workflow and verify `/api/emails/connection-status` returns connected and a send records a row + returns 201.

## Graceful-degradation contract
Not-connected → `/api/emails/connection-status` returns `{connected:false}`; POST `/api/emails` returns 503; Graph send failure returns 502. The frontend `ComposeEmailDialog` shows a not-connected alert and disables send. This path is verified working; the live send path is not (no connection).

## Prefill
`ComposeEmailDialog` fetches the full policy on open (via `useGetPolicy`) to reliably prefill carrier email (`policy.underwriterEmail`), carrier name, agent, and expiration — because the suspenses/renewals row payloads don't carry those. Policies have no direct insured email field (only the linked lead has one), so insured prefill is left blank for the user to fill.
