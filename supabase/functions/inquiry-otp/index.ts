// supabase/functions/inquiry-otp/index.ts
// Public inquiry form: phone OTP (Twilio Verify) + inquiry insert.
//   {action:"send",  phone, captcha_token [, payload]}  -> Turnstile check, SMS code
//   {action:"check", phone, code, payload}              -> validate, verify code, insert
// Reconciled 2026-12-19: live DB rate limiter + live env names, plus server Turnstile,
// required-field validation (before the code is checked), field whitelist, replay guard.
// 2026-12-19 later: resend grace (a phone that passed Turnstile in the last 10 min may get up to
// RESEND_GRACE_MAX more codes without a new token: "Resend code" and fix-and-resubmit on the
// still-live old pages), Twilio expired/too-many mapped to plain 400s, generic 500 text.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { clientIp, knownConsentVersion } from "../_shared/sms-consent.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPrefllight } from "../_shared/cors.ts";
import { RATE_LIMITS } from "../_shared/rate-limit.ts";
import { checkRateLimitDB } from "../_shared/rate-limit-db.ts";

function json(req: Request, data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

// An error whose message is safe to show the visitor (anything else gets a generic 500).
class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function requireEnv(name: string) {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v;
}

// ---------- phone ----------

const FAKE_PHONES = new Set([
  "0000000000", "1111111111", "2222222222", "3333333333", "4444444444",
  "5555555555", "6666666666", "7777777777", "8888888888", "9999999999",
  "1234567890",
]);

function normalizeUSPhone(input: unknown) {
  if (typeof input !== "string") return null;
  let d = input.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  if (d.length !== 10) return null;
  if (FAKE_PHONES.has(d)) return null;
  if (!/^[2-9]/.test(d)) return null; // US area codes never start with 0 or 1
  return `+1${d}`;
}

// ---------- payload validation ----------
// Allowed values = the option/checkbox values on BOTH sns-inquiry/index.html (desktop)
// and sns-inquiry/mobile.html (phone). Keep in sync if the forms change.
const COMPANY_SIZES = new Set(["1-10", "11-25", "26-50", "51-100", "100+"]);
const BUDGETS = new Set(["under-2000", "2000-5000", "5000-10000", "10000+", "unsure"]);
const TIMELINES = new Set(["asap", "30-days", "60-90-days", "planning"]);
const SERVICES = new Set([
  "new_office_network", "upgrade_existing_network", "wifi_aps", "nas_file_server",
  "firewall_security", "ongoing_support", "other",
]);

const LABELS: Record<string, string> = {
  contact_name: "your name",
  business_name: "business name",
  email: "email",
  location: "location",
  company_size: "company size",
  services: "what you need help with",
  goals: "your goals",
  budget: "budget",
  timeline: "timeline",
  current_setup: "current setup",
  extra_notes: "extra notes",
};

const SHORT_MAX = 200;
const LONG_MAX = 5000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type Inquiry = {
  contact_name: string;
  business_name: string;
  email: string;
  location: string;
  company_size: string;
  services: string[];
  current_setup: string | null;
  goals: string;
  budget: string;
  timeline: string;
  extra_notes: string | null;
};

// Returns either { data } (sanitized, whitelisted) or { error, fields } (400).
function validatePayload(payload: unknown):
  | { data: Inquiry }
  | { error: string; fields: string[] } {
  const p = (payload && typeof payload === "object" && !Array.isArray(payload))
    ? payload as Record<string, unknown>
    : {};
  const missing: string[] = [];
  const invalid: string[] = [];

  const str = (key: string, max: number, required: boolean): string | null => {
    const v = p[key];
    if (v === undefined || v === null) {
      if (required) missing.push(key);
      return null;
    }
    if (typeof v !== "string") { invalid.push(key); return null; }
    const t = v.trim();
    if (!t) { if (required) missing.push(key); return null; }
    if (t.length > max) { invalid.push(key); return null; }
    return t;
  };
  const pick = (key: string, allowed: Set<string>): string | null => {
    const t = str(key, SHORT_MAX, true);
    if (t !== null && !allowed.has(t)) { invalid.push(key); return null; }
    return t;
  };

  const contact_name = str("contact_name", SHORT_MAX, true);
  const business_name = str("business_name", SHORT_MAX, true);
  const email = str("email", 254, true);
  if (email !== null && !EMAIL_RE.test(email)) invalid.push("email");
  const location = str("location", SHORT_MAX, true);
  const company_size = pick("company_size", COMPANY_SIZES);

  let services: string[] = [];
  const rawSvc = p.services;
  if (rawSvc === undefined || rawSvc === null) {
    missing.push("services");
  } else if (!Array.isArray(rawSvc) || rawSvc.length > SERVICES.size * 2 ||
    rawSvc.some((s) => typeof s !== "string" || !SERVICES.has(s))) {
    invalid.push("services");
  } else {
    services = [...new Set(rawSvc as string[])];
    if (!services.length) missing.push("services");
  }

  const goals = str("goals", LONG_MAX, true);
  const budget = pick("budget", BUDGETS);
  const timeline = pick("timeline", TIMELINES);
  const current_setup = str("current_setup", LONG_MAX, false);
  const extra_notes = str("extra_notes", LONG_MAX, false);

  if (missing.length || invalid.length) {
    const parts: string[] = [];
    if (missing.length) parts.push(`Please fill in: ${missing.map((k) => LABELS[k] || k).join(", ")}.`);
    if (invalid.length) parts.push(`Please check: ${invalid.map((k) => LABELS[k] || k).join(", ")}.`);
    return { error: parts.join(" "), fields: [...new Set([...missing, ...invalid])] };
  }

  return {
    data: {
      contact_name: contact_name!, business_name: business_name!, email: email!,
      location: location!, company_size: company_size!, services,
      current_setup, goals: goals!, budget: budget!, timeline: timeline!, extra_notes,
    },
  };
}

// ---------- Turnstile ----------

async function verifyTurnstile(token: unknown, ip?: string): Promise<boolean> {
  if (typeof token !== "string" || !token || token.length > 4096) return false;
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret) {
    console.error("inquiry-otp: TURNSTILE_SECRET_KEY missing - refusing to send SMS");
    return false; // fail closed: every SMS costs money
  }
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token, remoteip: ip || undefined }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    if (data?.success !== true) {
      console.warn("inquiry-otp: turnstile rejected", JSON.stringify(data?.["error-codes"] || []));
    }
    return data?.success === true;
  } catch (e) {
    console.error("inquiry-otp: turnstile verify error (failing closed):", (e as any)?.message || e);
    return false;
  }
}

// ---------- Twilio Verify ----------

async function twilioVerifySend(phoneE164: string) {
  const accountSid = requireEnv("TWILIO_ACCOUNT_SID");
  const authToken = requireEnv("TWILIO_AUTH_TOKEN");
  const serviceSid = requireEnv("TWILIO_VERIFY_SERVICE_SID");

  const url =
    `https://verify.twilio.com/v2/Services/${serviceSid}/Verifications`;

  const body = new URLSearchParams();
  body.set("To", phoneE164);
  body.set("Channel", "sms");

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${accountSid}:${authToken}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("inquiry-otp: twilio send failed", res.status, data?.code, data?.message);
    if (res.status === 429) {
      throw new UserError("Too many codes were sent to this number. Please wait 10 minutes and try again.", 429);
    }
    if (res.status === 400) {
      throw new UserError("We couldn't text this number. Please check it and try again.", 400);
    }
    throw new Error("twilio send failed");
  }
  return data;
}

async function twilioVerifyCheck(phoneE164: string, code: string) {
  const accountSid = requireEnv("TWILIO_ACCOUNT_SID");
  const authToken = requireEnv("TWILIO_AUTH_TOKEN");
  const serviceSid = requireEnv("TWILIO_VERIFY_SERVICE_SID");

  const url =
    `https://verify.twilio.com/v2/Services/${serviceSid}/VerificationCheck`;

  const body = new URLSearchParams();
  body.set("To", phoneE164);
  body.set("Code", code);

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${accountSid}:${authToken}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  const data = await res.json().catch(() => ({}));
  // 404 = no pending code for this number (expired, already used, or too many wrong tries); 429 = too many checks
  if (res.status === 404) return { status: "expired" };
  if (res.status === 429) return { status: "too_many" };
  if (!res.ok) {
    console.error("inquiry-otp: twilio check failed", res.status, data?.code, data?.message);
    throw new Error("twilio check failed");
  }
  return data;
}

// ---------- DB ----------

function serviceClient() {
  return createClient(
    requireEnv("PROJECT_SUPABASE_URL"),
    requireEnv("PROJECT_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false } },
  );
}

// Replay guard: one inquiry per phone per 10 minutes. Fails open on DB error (logged).
async function recentInquiryExists(sb: ReturnType<typeof serviceClient>, phoneE164: string) {
  const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data, error } = await sb
    .from("inquiries")
    .select("id")
    .eq("phone", phoneE164)
    .gte("created_at", tenMinAgo)
    .limit(1);
  if (error) {
    console.error("inquiry-otp: replay check failed (allowing):", error.message);
    return false;
  }
  return !!(data && data.length > 0);
}

// ---------- resend grace ----------
// Turnstile tokens are single-use. The live pages (until the new JS is deployed) call "send" again with
// no token on "Resend code", or with the already-used token after a fix-and-resubmit. Allow that only for a
// phone that passed Turnstile within RESEND_GRACE_MS, at most RESEND_GRACE_MAX times; Twilio Verify's own
// per-number send limit caps it further. Stored in rate_limit_hits (isolate memory is recycled).
const RESEND_GRACE_MS = 10 * 60 * 1000;
const RESEND_GRACE_MAX = 3;

async function markTurnstileOk(sb: ReturnType<typeof serviceClient>, phoneE164: string) {
  const key = `inquiry-otp-ok:${phoneE164}`;
  const cutoff = new Date(Date.now() - RESEND_GRACE_MS).toISOString();
  try {
    await sb.from("rate_limit_hits").delete().eq("key", key).lt("created_at", cutoff);
    const { error } = await sb.from("rate_limit_hits").insert({ key });
    if (error) console.error("inquiry-otp: could not record turnstile pass:", error.message);
  } catch (e) {
    console.error("inquiry-otp: could not record turnstile pass:", (e as any)?.message || e);
  }
}

// True if this send may go ahead without a fresh token (and records the use). Fails closed: SMS costs money.
async function useResendGrace(sb: ReturnType<typeof serviceClient>, phoneE164: string): Promise<boolean> {
  const okKey = `inquiry-otp-ok:${phoneE164}`;
  const graceKey = `inquiry-otp-grace:${phoneE164}`;
  const cutoff = new Date(Date.now() - RESEND_GRACE_MS).toISOString();
  try {
    const ok = await sb.from("rate_limit_hits").select("id", { count: "exact", head: true })
      .eq("key", okKey).gte("created_at", cutoff);
    if (ok.error) throw ok.error;
    if (!ok.count) return false;
    await sb.from("rate_limit_hits").delete().eq("key", graceKey).lt("created_at", cutoff);
    const used = await sb.from("rate_limit_hits").select("id", { count: "exact", head: true })
      .eq("key", graceKey).gte("created_at", cutoff);
    if (used.error) throw used.error;
    if ((used.count || 0) >= RESEND_GRACE_MAX) return false;
    const ins = await sb.from("rate_limit_hits").insert({ key: graceKey });
    if (ins.error) throw ins.error;
    return true;
  } catch (e) {
    console.error("inquiry-otp: resend grace check failed (refusing):", (e as any)?.message || e);
    return false;
  }
}

const REPLAY_MSG = "An inquiry from this phone number was just received. Please wait 10 minutes before sending another.";

serve(async (req) => {
  if (req.method === "OPTIONS") return handleCorsPrefllight(req);
  if (req.method !== "POST") return json(req, { ok: false, error: "Method not allowed." }, 405);

  // Rate limiting for auth-related endpoints (OTP is sensitive to abuse)
  const rateLimitResponse = await checkRateLimitDB(req, { ...RATE_LIMITS.auth, keyPrefix: "inquiry-otp" }, getCorsHeaders(req));
  if (rateLimitResponse) return rateLimitResponse;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json(req, { ok: false, error: "Invalid request." }, 400);
  }
  if (!body || typeof body !== "object") return json(req, { ok: false, error: "Invalid request." }, 400);

  try {
    const { action, phone, code, payload, captcha_token } = body;

    const phoneE164 = normalizeUSPhone(phone);
    if (!phoneE164) {
      return json(req, { ok: false, error: "Please enter a valid US phone number (10 digits).", fields: ["phone"] }, 400);
    }

    if (action === "send") {
      // If the page sends the form with the code request, reject a bad form before any SMS.
      if (payload !== undefined && payload !== null) {
        const v = validatePayload(payload);
        if ("error" in v) return json(req, { ok: false, error: v.error, fields: v.fields }, 400);
      }

      const clientIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;
      const sb = serviceClient();
      if (await verifyTurnstile(captcha_token, clientIp)) {
        await markTurnstileOk(sb, phoneE164);
      } else if (await useResendGrace(sb, phoneE164)) {
        console.log("inquiry-otp: send allowed by resend grace");
      } else {
        return json(req, { ok: false, error: "The security check expired or failed. Please complete it again and resubmit." }, 403);
      }

      if (await recentInquiryExists(sb, phoneE164)) {
        return json(req, { ok: false, error: REPLAY_MSG }, 429);
      }

      await twilioVerifySend(phoneE164);
      return json(req, { ok: true });
    }

    if (action === "check") {
      if (typeof code !== "string" || !/^\d{4,10}$/.test(code.trim())) {
        return json(req, { ok: false, error: "Enter the code from the text message." }, 400);
      }

      // Validate BEFORE the code is checked, so a rejected form doesn't use up the code.
      const v = validatePayload(payload);
      if ("error" in v) return json(req, { ok: false, error: v.error, fields: v.fields }, 400);

      // Insert into Supabase using SERVICE ROLE (bypasses RLS)
      const sb = serviceClient();
      if (await recentInquiryExists(sb, phoneE164)) {
        return json(req, { ok: false, error: REPLAY_MSG }, 429);
      }

      const check = await twilioVerifyCheck(phoneE164, code.trim());
      if (check?.status === "expired") {
        return json(req, { ok: false, error: "This code expired. Tap Resend code." }, 400);
      }
      if (check?.status === "too_many") {
        return json(req, { ok: false, error: "Too many tries with this code. Tap Resend code for a new one." }, 400);
      }
      if (check?.status !== "approved") {
        return json(req, { ok: false, error: "Invalid code." }, 400);
      }

      // Optional text-message consent (Policies Art. 20): only a known wording version counts.
      const p = (payload && typeof payload === "object") ? payload as Record<string, unknown> : {};
      const consentVersion = p.sms_consent === true ? knownConsentVersion(p.sms_consent_version) : null;
      const consent = consentVersion
        ? { sms_consent: true, sms_consent_at: new Date().toISOString(), sms_consent_version: consentVersion,
            sms_consent_ip: clientIp(req) }
        : {};

      // Only whitelisted, validated fields - never spread the raw client payload.
      const { error } = await sb.from("inquiries").insert({
        ...v.data,
        ...consent,
        phone: phoneE164,
        phone_verified: true,
      });

      if (error) {
        console.error("inquiry-otp: insert failed:", error.message);
        return json(req, { ok: false, error: "Could not save your inquiry. Please try again." }, 500);
      }
      return json(req, { ok: true });
    }

    return json(req, { ok: false, error: "Invalid action." }, 400);
  } catch (e) {
    if (e instanceof UserError) return json(req, { ok: false, error: e.message }, e.status);
    console.error("inquiry-otp:", (e as any)?.message || e);
    return json(req, { ok: false, error: "Something went wrong. Please try again." }, 500);
  }
});
