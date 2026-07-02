---
name: Demo mode seeding
description: How demo/sample data is seeded, and the enum-validation trap when inserting rows directly.
---

# Demo mode

Demo mode is on by default; it is disabled only when `DEMO_MODE === "false"`. The
seed both wipes+reseeds (reset endpoint) and auto-seeds on server startup when the
DB has no leads/policies (so a freshly published environment is pre-loaded without
clobbering real data).

## Enum-validation trap (cost several restart cycles)

Direct DB inserts bypass the input Zod schemas, but the **list/detail routes still
validate their responses** with the generated `*Response` schemas. Those schemas
reference the OpenAPI enum components, which are **not nullable**. So any seeded row
must use the exact enum spelling AND must not leave an enum column null, or the
route 500s with a ZodError only at read time (seeding itself succeeds silently).

**Why:** the failure surfaces on GET, not on insert, so a bad seed looks fine until
a screen loads. Renewals/policies/leads each broke on a different enum.

**How to apply:** when seeding, cross-check every enum-typed column against the
enum definitions in `lib/api-spec/openapi.yaml` (channel, clientType, PipelineStage,
PolicyStatus, RenewalStatus, PaymentPlan, BusinessType). Give every non-nullable
enum column (incl. `businessType`, `renewalStatus`, `paymentPlan`, `atRisk`) a valid
value on every row — never omit or null them.
