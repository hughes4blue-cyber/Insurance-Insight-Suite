---
name: Customer invites by email
description: How customer portal access is granted by email, including the pending-invite model and claim-on-sign-in resolution.
---

# Customer invites by email

Staff grant customer portal access by **email + client name** (not by pasting a Clerk user id). The `customer_links` table doubles as both the active mapping and the pending-invite store.

## Key decisions
- `customer_links.clerkUserId` is **nullable**: `null` = pending invite, set = active link. Never assume it's populated.
- A grant only becomes *active* immediately when a Clerk account has a **verified** copy of the invite email. Unverified/no-account → pending, claimed on first sign-in (which itself only resolves verified emails). Rationale: don't hand live client data to an unproven address.
- Two unique indexes coexist: `(email, clientKey)` and legacy `(clerkUserId, clientKey)`. Because clerkUserId is nullable, dedup must check clientKey against BOTH the email and the matched clerkUserId, and the insert must catch SQLSTATE 23505 → 400. Checking only email lets legacy rows (null email) collide on the clerkUserId index and 500.
- Claiming a pending invite must delete (not update) a pending row whose clientKey the user already has active, or the update violates the clerkUserId unique index.

**How to apply:** any new consumer of `customer_links` must handle `clerkUserId === null`.

## Pending invites are emailed (best-effort)
Creating a pending invite now sends a sign-up-link email via the Outlook sender (`sendMail`). The invite row is written first; email is best-effort AFTER insert so a send failure never loses the grant. Outcome is reported to staff via the create-response `inviteEmailStatus` (`sent`/`failed`/null), not swallowed. Null = no email needed (grant activated immediately because a verified Clerk account already existed).

**Why:** don't couple grant persistence to email transport; without a connected Microsoft account sends fail, but the pending invite + claim-on-sign-in must still work.
