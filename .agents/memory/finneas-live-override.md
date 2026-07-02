---
name: Finneas AI assistant & per-session live override
description: How the Finneas chat endpoint streams, and how a single user opts out of global demo mode without turning it off for others.
---

# Finneas AI assistant (SSE chat)

- Server route `POST /api/finneas/chat` (behind `requireStaff`) streams Server-Sent
  Events: `data: {"content":"..."}\n\n` chunks then a terminal `data: {"done":true}`,
  and `data: {"error":"..."}` on failure. Context is a role-scoped snapshot built
  from the same `scopePolicies/scopeLeads/scopeSuspenses` RBAC helpers, so Finneas
  never sees more than the caller's role allows.
- **The generated `customFetch` cannot read a stream** — the Finneas page uses raw
  `fetch` + a `ReadableStream` reader and parses SSE by hand. Because it bypasses
  `customFetch`, any session-scoped headers (see below) must be added **manually**
  to that raw fetch; they are NOT injected automatically.
- Orval naming: the request component in openapi.yaml is `FinneasChatRequest`, but
  the generated Zod schema is `FinneasChatBody` (derived from the operationId).
  Naming the component `FinneasChatBody` collides — keep them distinct.
- Streaming endpoints must guard cost/abuse: cap message count + per-message length,
  and abort the OpenAI stream on `res.on("close")` (client disconnect) — otherwise
  generation (and billing) continues after the client is gone. Treat the resulting
  abort error as normal, not an error to log.

# Per-session live override (demo opt-out)

**Rule:** demo mode is a *global* server toggle, but an individual browser can opt
into real Clerk auth for its own session via an `x-affinity-live: 1` request header.

**Why:** the app ships with global demo mode ON (full-access demo executive, no
login). Staff still need to reach their *real* role-scoped account without disabling
demo for everyone else.

**How to apply:**
- Client: `lib/live-mode.ts` stores the flag in localStorage; `App.tsx` registers it
  globally with `setHeaderGetter(liveOverrideHeaders)` (new hook in
  `lib/api-client-react/custom-fetch.ts` that merges extra headers without overriding
  explicit ones) so every `customFetch` call carries the header. Raw-fetch callers
  (Finneas) must spread `liveOverrideHeaders()` themselves.
- `AppContent` renders demo only when `demoMode && !isLiveOverride()`.
- Server `attachIdentity` skips the demo short-circuit when `x-affinity-live === "1"`,
  forcing a Clerk session (401 without one).
- **Security:** the header can only *reduce* access — demo identity is a full-access
  executive, so forcing live auth yields an equal-or-lower role. It cannot bypass auth.
- Sign-in button (demo footer) sets the override then `window.location.assign` to
  `/sign-in` (full reload re-evaluates the demo/live branch). Sign-out clears the
  override first so the browser returns to demo mode.
