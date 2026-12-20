// supabase/functions/client-sms-consent/index.ts
// A signed-in client reads or changes their own text-message consent (Policies Art. 20, Section 6.1(c)).
// Every change is a new row in text_consent_log (append-only): phone, yes/no, wording version, time, IP.
//   { action: "get" }                                  -> { phone_e164, consent, decided_at }
//   { action: "set", consent: boolean, version: "..." } -> same, after saving
// The number is always the one on the client's profile: a client can't consent for someone else's number.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPrefllight } from "../_shared/cors.ts";
import { checkRateLimitDB } from "../_shared/rate-limit-db.ts";
import { json } from "../_shared/response.ts";
import { getEnv } from "../_shared/env.ts";
import { clientIp, knownConsentVersion } from "../_shared/sms-consent.ts";

function usE164(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let d = input.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  return /^[2-9]\d{9}$/.test(d) ? `+1${d}` : null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return handleCorsPrefllight(req);
  if (req.method !== "POST") return json(req, { error: "Method not allowed." }, 405);

  const limited = await checkRateLimitDB(req, { windowMs: 60000, maxRequests: 20, keyPrefix: "client-sms-consent" }, getCorsHeaders(req));
  if (limited) return limited;

  try {
    const SB_URL = getEnv("SB_URL");
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!jwt) return json(req, { error: "Please sign in again." }, 401);

    const authed = createClient(SB_URL, getEnv("SUPABASE_ANON_KEY"), {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false },
    });
    const { data: u, error: uErr } = await authed.auth.getUser();
    if (uErr || !u?.user) return json(req, { error: "Please sign in again." }, 401);
    const userId = u.user.id;
    const email = (u.user.email || "").toLowerCase() || null;

    const sb = createClient(SB_URL, getEnv("SB_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

    const { data: prof, error: pErr } = await sb.from("client_profiles").select("phone").eq("user_id", userId).maybeSingle();
    if (pErr) return json(req, { error: "Could not read your profile." }, 500);
    const phone = usE164(prof?.phone);

    const current = async () => {
      if (!phone) return { phone_e164: null, consent: false, decided_at: null };
      const { data } = await sb.from("text_consent_log")
        .select("consent, created_at").eq("user_id", userId).eq("phone_e164", phone)
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle();
      return { phone_e164: phone, consent: Boolean(data?.consent), decided_at: data?.created_at ?? null };
    };

    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    if (body.action === "get") return json(req, await current());
    if (body.action !== "set" || typeof body.consent !== "boolean") return json(req, { error: "Invalid request." }, 400);

    if (!phone) return json(req, { error: "Add a US mobile number to your profile first." }, 400);
    const version = body.consent ? knownConsentVersion(body.version) : (knownConsentVersion(body.version) ?? null);
    if (body.consent && !version) return json(req, { error: "Reload the page and try again." }, 400);

    const before = await current();
    if (before.consent !== body.consent) {
      const { error: insErr } = await sb.from("text_consent_log").insert({
        source: "portal", phone_e164: phone, consent: body.consent, consent_version: version,
        ip: clientIp(req), user_id: userId, email,
      });
      if (insErr) return json(req, { error: "Could not save. Try again." }, 500);
    }
    return json(req, await current());
  } catch (e) {
    console.error("client-sms-consent:", e);
    return json(req, { error: "Something went wrong. Try again." }, 500);
  }
});
