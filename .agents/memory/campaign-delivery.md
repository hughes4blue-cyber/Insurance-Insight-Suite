---
name: Bulk campaign delivery
description: Safety rules for bulk recipient snapshots, worker recovery, and campaign flyer attachments.
---

Campaign sends must operate from an immutable recipient snapshot and use a database-backed worker lease. Every recipient claim and transition belongs to that same lease. If a worker is interrupted while a recipient is in flight, mark the outcome for manual review and do not automatically retry it.

**Why:** Microsoft Graph's send action is not idempotent. Retrying a recipient whose prior result is unknown can deliver duplicate email, while allowing an expired worker to mutate a successor's rows corrupts delivery history.

**How to apply:** Any future campaign retry, batching, throttling, or worker change must preserve lease ownership on both the campaign and recipient rows. A successor may retry only known failures and pending recipients.

Marketing delivery is capped per live-data scope and UTC day, with a 100-message first sending day, 250-message second day, then a 500-message daily ceiling. Unknown transport outcomes consume a quota slot and require manual review rather than retry.

**Why:** New-domain warm-up protects sender reputation, and a timeout or provider 5xx does not prove that an email was not accepted.

**How to apply:** Only authoritative provider rejections may release quota and become retryable. Preserve stable provider idempotency keys as defense in depth.

Unsubscribe and delivery must acquire the same transaction-scoped lock for the recipient's normalized scope/email key. Delivery holds it across the final suppression check and provider submission.

**Why:** A suppression check performed immediately before an external send still has a race unless unsubscribe and submission are serialized.

**How to apply:** Any alternate delivery path must use the shared lock protocol. Resend's send-only connector automatically suppresses hard bounces and complaints; local suppression learns those addresses from provider rejections.

The Resend sandbox sender successfully delivered a controlled test, confirming the connector works independently of custom-domain verification.

**Why:** A successful sandbox delivery isolates connector health from DNS/domain authorization; failure from the branded sender should not trigger unnecessary connector replacement.

**How to apply:** Until the branded domain is verified, use the sandbox sender only for controlled connection tests. Never interpret sandbox success as approval to launch branded campaigns.

Flyer uploads must be reserved specifically for a campaign scope, claimed once, and checked against actual storage metadata and file signatures before delivery.

**Why:** Trusting a caller-provided object path or MIME type can attach another private document, cross demo/live scope, or load an oversized object.

**How to apply:** Do not accept generic private object paths as campaign attachments. Keep one attachment-size constant across client and server validation.