// supabase/functions/contact-email/index.ts
// Public contact form -> email via Resend.
//   POST {subject, message, captcha_token, page?, userAgent?}  -> {ok:true} | {error}
// Same request/response shape for the live (origin/main) and redesign contact pages: both send
// captcha_token and only check res.ok.
// 2026-12-19: DB rate limit (fails closed: every send is an email), Turnstile fails closed, type/length
// checks, provider error text logged instead of returned, send grace for a reused token (below).
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPrefllight } from "../_shared/cors.ts";
import { checkRateLimitDB, RATE_LIMITS } from "../_shared/rate-limit-db.ts";
import { getClientIP } from "../_shared/rate-limit.ts";
import { json } from "../_shared/response.ts";
import { verifyTurnstile } from "../_shared/turnstile.ts";

const MAX_SUBJECT = 200;
const MAX_MESSAGE = 5000;
const MAX_PAGE = 500;
const MAX_UA = 500;

// ---------- send grace ----------
// Turnstile tokens are single-use, and the contact pages keep the same token after a send (they never
// call turnstile.reset()), so a second message or a retry after an error re-sends a spent token.
// An IP that passed Turnstile in the last GRACE_MS may send up to GRACE_MAX more messages without a
// fresh token. Stored in rate_limit_hits (edge isolates are recycled). Fails closed.
const GRACE_MS = 10 * 60 * 1000;
const GRACE_MAX = 2;

function serviceClient() {
  const url = Deno.env.get("SB_URL");
  const key = Deno.env.get("SB_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("missing SB_URL / SB_SERVICE_ROLE_KEY");
  return createClient(url, key, { auth: { persistSession: false } });
}

async function markTurnstileOk(ip: string) {
  const key = `contact-email-ok:${ip}`;
  const cutoff = new Date(Date.now() - GRACE_MS).toISOString();
  try {
    const sb = serviceClient();
    await sb.from("rate_limit_hits").delete().eq("key", key).lt("created_at", cutoff);
    const { error } = await sb.from("rate_limit_hits").insert({ key });
    if (error) console.error("contact-email: could not record turnstile pass:", error.message);
  } catch (e) {
    console.error("contact-email: could not record turnstile pass:", (e as Error)?.message || e);
  }
}

async function useSendGrace(ip: string): Promise<boolean> {
  if (!ip || ip === "unknown") return false;
  const okKey = `contact-email-ok:${ip}`;
  const graceKey = `contact-email-grace:${ip}`;
  const cutoff = new Date(Date.now() - GRACE_MS).toISOString();
  try {
    const sb = serviceClient();
    const ok = await sb.from("rate_limit_hits").select("id", { count: "exact", head: true })
      .eq("key", okKey).gte("created_at", cutoff);
    if (ok.error) throw ok.error;
    if (!ok.count) return false;
    await sb.from("rate_limit_hits").delete().eq("key", graceKey).lt("created_at", cutoff);
    const used = await sb.from("rate_limit_hits").select("id", { count: "exact", head: true })
      .eq("key", graceKey).gte("created_at", cutoff);
    if (used.error) throw used.error;
    if ((used.count || 0) >= GRACE_MAX) return false;
    const ins = await sb.from("rate_limit_hits").insert({ key: graceKey });
    if (ins.error) throw ins.error;
    return true;
  } catch (e) {
    console.error("contact-email: send grace check failed (refusing):", (e as Error)?.message || e);
    return false;
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return handleCorsPrefllight(req);

  // Rate limit by client IP (persistent). Fail closed: this endpoint sends email.
  const rateLimitResponse = await checkRateLimitDB(
    req,
    { ...RATE_LIMITS.public, keyPrefix: "contact-email", failClosed: true },
    getCorsHeaders(req),
  );
  if (rateLimitResponse) return rateLimitResponse;

  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);

  try {
    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    const TO_EMAIL = Deno.env.get("CONTACT_TO_EMAIL");
    const FROM_EMAIL = Deno.env.get("CONTACT_FROM_EMAIL");

    if (!RESEND_API_KEY || !TO_EMAIL || !FROM_EMAIL) {
      console.error("contact-email: missing env", {
        RESEND_API_KEY: !RESEND_API_KEY,
        CONTACT_TO_EMAIL: !TO_EMAIL,
        CONTACT_FROM_EMAIL: !FROM_EMAIL,
      });
      return json(req, { error: "The contact form is not available right now. Please email instead." }, 500);
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json(req, { error: "Invalid request." }, 400);
    const { subject, message, page, userAgent, captcha_token } = body as Record<string, unknown>;

    // Verify Turnstile before anything else is looked at.
    const clientIp = getClientIP(req);
    if (await verifyTurnstile(captcha_token, clientIp === "unknown" ? undefined : clientIp)) {
      await markTurnstileOk(clientIp);
    } else if (await useSendGrace(clientIp)) {
      console.log("contact-email: send allowed by grace (reused token)");
    } else {
      return json(req, { error: "CAPTCHA verification failed. Please try again." }, 403);
    }

    if (typeof subject !== "string" || typeof message !== "string" || !subject.trim() || !message.trim()) {
      return json(req, { error: "Missing subject/message" }, 400);
    }
    if (page != null && typeof page !== "string") return json(req, { error: "Invalid page field" }, 400);
    if (userAgent != null && typeof userAgent !== "string") return json(req, { error: "Invalid userAgent field" }, 400);

    // Server-side length validation (pages cap subject 120 / message 4000)
    if (subject.length > MAX_SUBJECT) return json(req, { error: `Subject too long (max ${MAX_SUBJECT} characters)` }, 400);
    if (message.length > MAX_MESSAGE) return json(req, { error: `Message too long (max ${MAX_MESSAGE} characters)` }, 400);
    if (typeof page === "string" && page.length > MAX_PAGE) {
      return json(req, { error: `Page field too long (max ${MAX_PAGE} characters)` }, 400);
    }
    const ua = typeof userAgent === "string" ? userAgent.slice(0, MAX_UA) : "";

    // One-line subject (no CR/LF) for the email header
    const subjectLine = subject.replace(/[\r\n\t]+/g, " ").trim();

    const emailText =
`SNS Website Contact Form

Subject: ${subjectLine}

Message:
${message}

Meta:
- Page: ${page || "n/a"}
- UA: ${ua || "n/a"}
- Time: ${new Date().toISOString()}
`;

    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: TO_EMAIL,
        subject: `[SNS] ${subjectLine}`,
        text: emailText,
      }),
    });

    const raw = await r.text();

    if (!r.ok) {
      console.error(`contact-email: Resend error ${r.status}:`, raw.slice(0, 2000));
      return json(req, { error: "Email provider error. Please try again or email instead." }, 502);
    }

    return json(req, { ok: true });
  } catch (e) {
    console.error("contact-email: unhandled:", (e as Error)?.message || e);
    return json(req, { error: "Something went wrong. Please try again." }, 500);
  }
});
