---
name: Financial import confirmations
description: Durable rules for keeping reviewed financial imports unchanged through apply.
---

Financial import approval must be represented by an opaque, authenticated, short-lived server value bound to the tenant, normalized import payload, and the financial data state used for the preview. Applying imports must serialize per tenant and recheck that state while holding the same transaction lock used by other applies.

**Why:** Preview and apply are separate requests. Without both state binding and serialization, changed source records or two concurrent approvals can produce outcomes management did not review.

**How to apply:** Preserve these bindings for every preview/apply financial workflow. If future financial writers can overlap imports, make them participate in the same tenant-scoped serialization rule or replace it with an equivalent database version check.