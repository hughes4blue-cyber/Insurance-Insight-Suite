---
name: RBAC, demo mode, and customer portal
description: How roles, demo-no-login mode, Clerk provider isolation, presigned uploads, and COI serving fit together in the Affinity Risk CRM.
---

# Roles, demo mode, portal

## Least-privilege role defaulting and escalation control
**Rule:** A verified staff-domain user with no explicit role must default to the LEAST-privileged staff role (agent), never executive — even when the bootstrap executive list is empty. Executives come only from an explicit bootstrap list or explicit metadata. A staff-role mutation endpoint must not let a non-executive assign the executive role or modify anyone who currently resolves to executive (server-side check, not just UI).
**Why:** A prior implementation defaulted everyone to executive when the bootstrap list was unset, and let management escalate themselves/peers to executive — both broken access control. UI hiding is not sufficient; enforce server-side.
**How to apply:** In production, ensure at least one bootstrap executive exists (env list or Clerk metadata) or the agency locks itself out of role management.

## Unscoped object routes are management-only
**Rule:** A generic private-object accessor with no per-object ACL (e.g. `GET /storage/objects/*`) must be management/executive-only. Agents and customers download files exclusively through the policy-scoped, access-checked document route so they cannot reach files outside their book by guessing object paths.

## ClerkProvider stays mounted in all modes; demo just skips the session gate
**Rule:** `ClerkProvider` must be mounted in EVERY mode (no NODE_ENV/demo gating on the provider itself). Demo mode (dev, `GET /api/demo/status` → `{demoMode:true}`) does not remove the provider — it simply renders the CRM directly with a synthetic executive identity and requires no session. Live mode gates rendering on `<Show when="signed-in">`.
**Why:** This is a project auth constraint. An earlier attempt bifurcated into a provider-less demo app + a provider-wrapped live app; that was rejected as a contract violation and made shared components fragile. With the provider always mounted, Clerk hooks never crash in any mode, so provider-presence is not something to design around.
**How to apply:** Keep `ClerkProvider` above the demo/live branch (`AppRoot`). Demo/live is only about whether a session is required, not whether Clerk exists.

## Presigned upload flow
**Rule:** Request URL body field is `size` (min 1), not `sizeBytes`. Response gives `uploadURL` (absolute GCS) + `objectPath`. PUT the file with **raw `fetch`** (NOT the generated `customFetch`) because the URL is absolute/off-origin, then attach via `POST /policies/:id/documents` with `{objectPath, contentType, sizeBytes}` (this attach body DOES use `sizeBytes`).
**Why:** Two different schemas use different field names for the byte count; mixing them causes silent 400s.

## COI serving precedence
**Rule:** `GET /policies/:id/coi.pdf` must serve an uploaded COI first (most-recent document of type `certificate_of_insurance` with an `objectPath`), and only fall back to the generated PDF (`buildCoiPdf`) when none exists or the object is missing.
**Why:** Requirement is "uploaded file if present, else generated fallback"; an always-generate implementation silently ignores real uploaded certificates.
