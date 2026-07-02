// Per-session "live mode" override. When the app is running with demo mode
// enabled globally, an individual user can choose to sign in and use their real
// Clerk-authenticated identity instead. That choice is stored locally and
// surfaced to the API as an `x-affinity-live: 1` header so the server skips the
// demo short-circuit for this session only (demo stays on for everyone else).

const LIVE_OVERRIDE_KEY = "affinity:live-override";

export function isLiveOverride(): boolean {
  try {
    return localStorage.getItem(LIVE_OVERRIDE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setLiveOverride(on: boolean): void {
  try {
    if (on) {
      localStorage.setItem(LIVE_OVERRIDE_KEY, "1");
    } else {
      localStorage.removeItem(LIVE_OVERRIDE_KEY);
    }
  } catch {
    // Ignore storage failures (e.g. private mode); override simply won't persist.
  }
}

/** Header getter registered with the API client; adds the flag when active. */
export function liveOverrideHeaders(): Record<string, string> | null {
  return isLiveOverride() ? { "x-affinity-live": "1" } : null;
}
