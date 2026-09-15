---
name: Revenue accounting
description: Durable definitions for the CRM revenue dashboard, business-side split, and broker-data privacy.
---

Treat broker-channel policies as Affinity Risk wholesale and all other policy channels as Apex Risk retail. Expected agency revenue comes from the policy commission amount, falling back to premium times commission percentage. Earned and unearned revenue are prorated over the policy term; assume 12 months only when expiration is missing, and leave revenue unearned when effective date is missing. Actual revenue and paid broker commission come only from completed ledger records, never inferred from premium or expected commission.

**Why:** Management reporting must distinguish policy value, earned accounting revenue, and cash actually received. Conflating these values would overstate revenue and commission payments.

**How to apply:** Preserve these definitions in dashboards, exports, and integrations. Scheduled or overdue ledger entries may describe receivables/payables but must not count as received or paid cash.

Keep imported real HubSpot brokers in live scope only. Demo scope may contain invented broker records, never copied contacts from the real directory. Link policies automatically only when a HubSpot deal name uniquely identifies the policy insured; do not overwrite manual broker links.

**Why:** Broker contacts are private business data, and ambiguous matching can assign commission liability to the wrong broker.

**How to apply:** Any future broker import or policy-linking feature must be scope-filtered, idempotent, and conservative about ambiguous matches.