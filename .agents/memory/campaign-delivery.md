---
name: Bulk campaign delivery
description: Safety rules for bulk recipient snapshots, worker recovery, and campaign flyer attachments.
---

Campaign sends must operate from an immutable recipient snapshot and use a database-backed worker lease. Every recipient claim and transition belongs to that same lease. If a worker is interrupted while a recipient is in flight, mark the outcome for manual review and do not automatically retry it.

**Why:** Microsoft Graph's send action is not idempotent. Retrying a recipient whose prior result is unknown can deliver duplicate email, while allowing an expired worker to mutate a successor's rows corrupts delivery history.

**How to apply:** Any future campaign retry, batching, throttling, or worker change must preserve lease ownership on both the campaign and recipient rows. A successor may retry only known failures and pending recipients.

Flyer uploads must be reserved specifically for a campaign scope, claimed once, and checked against actual storage metadata and file signatures before delivery.

**Why:** Trusting a caller-provided object path or MIME type can attach another private document, cross demo/live scope, or load an oversized object.

**How to apply:** Do not accept generic private object paths as campaign attachments. Keep one attachment-size constant across client and server validation.