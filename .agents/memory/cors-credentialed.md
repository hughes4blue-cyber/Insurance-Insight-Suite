---
name: Credentialed CORS on shared hosting
description: Why credentialed CORS must use an exact-origin allowlist, not domain suffix wildcards.
---

Rule: when a browser-facing API sets `credentials: true`, the CORS origin check must match **exact** origins from `REPLIT_DOMAINS` (plus explicit http localhost for dev). Never allow by hostname suffix (e.g. `.replit.dev`, `.replit.app`, `.repl.co`).

**Why:** Replit apps share those parent domains, so a suffix wildcard means *any* attacker-controlled Replit-hosted page becomes an allowed credentialed origin and can read authenticated `/api/*` responses (PII exfiltration) from a logged-in victim.

**How to apply:** Build the allowlist as a `Set` of `https://<domain>` from `REPLIT_DOMAINS`. Allow no-Origin requests (same-origin browser calls, curl, server-to-server). Localhost only over `http:`. This applies to any credentialed cross-origin API on a shared eTLD+1.
