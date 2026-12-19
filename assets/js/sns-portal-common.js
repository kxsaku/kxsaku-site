/* Shared helpers for the portal pages (ES module).
   friendlyError: plain words for failed requests instead of raw technical text.
   Labels: the inquiry form stores codes; show the same words the form shows. */

export const NET_MSG = "Could not reach the server. Check your connection and try again.";
export const SERVER_MSG = "The server had a problem. Try again in a minute.";

const NET_RE = /failed to fetch|networkerror|network request failed|load failed|failed to send a request|network connection was lost|internet connection appears to be offline/i;
const SERVER_RE = /unexpected token|json|did not match the expected pattern|non-2xx|relay error|unexpected end of/i;

/* err: anything thrown by fetch, supabase-js (auth, functions.invoke, PostgREST) or our own code.
   Returns a sentence that names the problem and what to do. Never throws. */
export async function friendlyError(err, fallback) {
  try {
    if (!err) return fallback || SERVER_MSG;
    // supabase functions.invoke: FunctionsHttpError carries the Response; the function's own message is in its JSON
    const ctx = err.context;
    if (ctx && typeof ctx.json === "function" && typeof ctx.status === "number") {
      let body = null;
      try { body = await (ctx.bodyUsed ? null : (ctx.clone ? ctx.clone() : ctx).json()); } catch (_) { body = null; }
      const m = body && (body.error || body.message || body.msg);
      if (m && typeof m === "string" && !SERVER_RE.test(m)) return m;
      if (ctx.status === 429) return "Too many tries. Wait a minute, then try again.";
      if (ctx.status === 401 || ctx.status === 403) return "Your session has ended. Log in again, then try again.";
      return SERVER_MSG;
    }
    const name = String(err.name || "");
    const msg = String(err.message || (typeof err === "string" ? err : "") || "");
    if (name === "FunctionsFetchError" || name === "AuthRetryableFetchError" || NET_RE.test(msg)) return NET_MSG;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return NET_MSG;
    // PostgREST errors: { code, message, details, hint }
    if (err.code && typeof err.code === "string" && ("details" in err || "hint" in err)) {
      if (err.code === "42501") return "This account is not allowed to make that change. Log in as an admin and try again.";
      return SERVER_MSG;
    }
    if (name === "AuthUnknownError" || err instanceof SyntaxError || SERVER_RE.test(msg)) return SERVER_MSG;
    if (/permission denied/i.test(msg)) return "This account is not allowed to make that change. Log in as an admin and try again.";
    return msg || fallback || SERVER_MSG;
  } catch (_) {
    return fallback || SERVER_MSG;
  }
}

/* Inquiry form codes -> the labels the form shows (sns-inquiry/index.html). Unknown values show as stored. */
export const SERVICE_LABELS = {
  new_office_network: "New office network",
  upgrade_existing_network: "Upgrade existing",
  wifi_aps: "Wi-Fi / APs",
  nas_file_server: "NAS / File server",
  firewall_security: "Firewall / Security",
  ongoing_support: "Ongoing support",
  other: "Other",
};
export const BUDGET_LABELS = {
  "under-2000": "Under $2,000",
  "2000-5000": "$2,000 \u2013 $5,000",
  "5000-10000": "$5,000 \u2013 $10,000",
  "10000+": "$10,000+",
  "unsure": "Not sure yet",
};
export const TIMELINE_LABELS = {
  "asap": "ASAP",
  "30-days": "Within 30 days",
  "60-90-days": "60 \u2013 90 days",
  "planning": "Still exploring",
};

export function serviceLabels(v) {
  const list = Array.isArray(v) ? v : (v ? String(v).split(/\s*,\s*/) : []);
  return list.filter(Boolean).map((s) => SERVICE_LABELS[String(s).trim()] || String(s).trim()).join(", ");
}
export function budgetLabel(v) { return v ? (BUDGET_LABELS[v] || v) : ""; }
export function timelineLabel(v) { return v ? (TIMELINE_LABELS[v] || v) : ""; }

export function fmtWO(n) {
  if (n == null || n === "") return "";
  if (/^WO-/i.test(String(n))) return String(n);
  return "WO-" + String(n).padStart(6, "0");
}

/* Log out even when the network is down: a failed global sign-out leaves the local session, and the
   login page would send the user straight back in. */
export async function signOutSafely(sb) {
  try {
    const { error } = await sb.auth.signOut();
    if (error) await sb.auth.signOut({ scope: "local" });
  } catch (_) {
    try { await sb.auth.signOut({ scope: "local" }); } catch (__) {}
  }
}
