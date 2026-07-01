---
name: Workers Comp class codes
description: How class codes are modeled on leads/policies and the nullable-input rule for clearable optional fields.
---

# Workers Comp class codes

Leads and policies carry a single optional `classCode` (an NCCI-style workers-comp class code). The reference list of valid codes is a static frontend constant (`artifacts/crm/src/lib/class-codes.ts`), not a DB table — the set is small and fixed, so there is no `/class-codes` endpoint. A shared `ClassCodePicker` combobox is reused on both the lead and policy detail forms.

## Clearable optional fields must be nullable in the *input* schema, not just the response
An optional field that the user can clear must be typed `["string","null"]` in the **Input/Update** OpenAPI schemas, and the UI must send `null` (not `undefined`) to clear it.

**Why:** Update routes do `db.update(...).set(parsed.data)`. Drizzle omits `undefined` keys, so sending `undefined` leaves the existing DB value untouched — "clear" silently no-ops. Sending `null` is what actually nulls the column.

**How to apply:** For any optional-but-clearable field: make the Input/Update schema nullable, regenerate, and have the picker/clear handler emit `null`. Verify with a set→clear curl round-trip against both resources.
