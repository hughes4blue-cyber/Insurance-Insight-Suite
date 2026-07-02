---
name: RBAC, demo mode, and customer portal
description: How roles, demo-no-login mode, Clerk provider isolation, presigned uploads, and COI serving fit together in the Affinity Risk CRM.
---

# Roles, demo mode, portal

## Demo mode must not touch Clerk
**Rule:** In demo mode (dev, `GET /api/demo/status` → `{demoMode:true}`) there is NO `ClerkProvider` mounted — the CRM renders directly with a synthetic full-access executive identity. Any component that calls a Clerk hook (`useClerk`, `useUser`, `useAuth`) will crash with "useClerk can only be used within <ClerkProvider>" if it is on the demo render path.
**Why:** Requirement is demo = no login. `App.tsx` branches: `DemoApp` (RoleProvider only) vs `LiveApp` (ClerkProvider + gating). Shared components (sidebar, layout) render in BOTH.
**How to apply:** Never call Clerk hooks in a component reachable from `DemoApp`. Isolate Clerk usage in leaf components that only mount live (gate on `!identity.demoMode` from `useRole()`), e.g. `LiveSidebarFooter`. The customer portal is live-only so it may use Clerk directly.

## Presigned upload flow
**Rule:** Request URL body field is `size` (min 1), not `sizeBytes`. Response gives `uploadURL` (absolute GCS) + `objectPath`. PUT the file with **raw `fetch`** (NOT the generated `customFetch`) because the URL is absolute/off-origin, then attach via `POST /policies/:id/documents` with `{objectPath, contentType, sizeBytes}` (this attach body DOES use `sizeBytes`).
**Why:** Two different schemas use different field names for the byte count; mixing them causes silent 400s.

## COI serving precedence
**Rule:** `GET /policies/:id/coi.pdf` must serve an uploaded COI first (most-recent document of type `certificate_of_insurance` with an `objectPath`), and only fall back to the generated PDF (`buildCoiPdf`) when none exists or the object is missing.
**Why:** Requirement is "uploaded file if present, else generated fallback"; an always-generate implementation silently ignores real uploaded certificates.
