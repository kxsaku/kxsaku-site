// supabase/functions/_shared/billing.ts
// One-time work invoices (Bill job / Mark paid / Void) and their mirror in public.billing_invoices.
// Brandon never opens the Stripe dashboard: the portal (and saku-texts, over a signed LAN call) does it all.
import { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getEnv } from "./env.ts";
import { ensureAdmin } from "./auth.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const INVOICE_FOOTER =
  "Saku Network Solutions · Terms: kxsaku.com/resources/ · Questions: brandon.sns@proton.me";
export const DAYS_UNTIL_DUE = 15;
export const HOURLY_RATE_CENTS = 7500;     // General IT help: $75/hr, 1-hour minimum, 15-minute blocks
export const MAX_INVOICE_CENTS = 2_000_000; // $20,000 sanity cap

/** Billable hours for General IT help: round up to 15 minutes, at least 1 hour. 80 min -> 1.5 h. */
export function billableHours(minutes: number): number {
  const m = Math.max(60, Math.ceil(Math.max(0, minutes) / 15) * 15);
  return m / 60;
}

export class StripeError extends Error {
  constructor(public status: number, public code: string | undefined, public param: string | undefined, msg: string) {
    super(msg);
  }
}

// deno-lint-ignore no-explicit-any
export async function stripe(method: "GET" | "POST" | "DELETE", path: string, params?: URLSearchParams, idempotencyKey?: string): Promise<any> {
  const headers: Record<string, string> = { Authorization: `Bearer ${getEnv("STRIPE_SECRET_KEY")}` };
  if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (idempotencyKey && method === "POST") headers["Idempotency-Key"] = idempotencyKey.slice(0, 255);
  const qs = method === "GET" && params ? `?${params}` : "";
  const res = await fetch(`https://api.stripe.com/v1/${path}${qs}`, {
    method, headers, body: method === "POST" && params ? params.toString() : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Stripe ${method} ${path} failed (${res.status}):`, JSON.stringify(data?.error ?? data));
    throw new StripeError(res.status, data?.error?.code, data?.error?.param, `Payment provider error (${res.status}).`);
  }
  return data;
}

// deno-lint-ignore no-explicit-any
export function isSubscriptionInvoice(inv: any): boolean {
  return Boolean(
    inv?.subscription ||
    inv?.parent?.subscription_details?.subscription ||
    (typeof inv?.billing_reason === "string" && inv.billing_reason.startsWith("subscription")),
  );
}

/** Portal account for a Stripe customer / email (null = not linked to a portal account). */
export async function resolveUserId(sb: SupabaseClient, customerId: string | null, email: string | null): Promise<string | null> {
  if (customerId) {
    const { data } = await sb.from("billing_subscriptions").select("user_id").eq("stripe_customer_id", customerId).limit(1).maybeSingle();
    if (data?.user_id) return data.user_id;
  }
  const e = (email || "").trim().toLowerCase();
  if (e) {
    const { data: cp } = await sb.from("client_profiles").select("user_id").ilike("email", e).limit(1).maybeSingle();
    if (cp?.user_id) return cp.user_id;
    const { data: up } = await sb.from("user_profiles").select("user_id").ilike("email", e).limit(1).maybeSingle();
    if (up?.user_id) return up.user_id;
  }
  return null;
}

const iso = (s: unknown) => (typeof s === "number" && s > 0 ? new Date(s * 1000).toISOString() : null);

/** Write (or refresh) the mirror row from a Stripe invoice object. Never downgrades a known user link. */
export async function upsertInvoiceRow(
  sb: SupabaseClient,
  // deno-lint-ignore no-explicit-any
  inv: any,
  extra: Record<string, unknown> = {},
): Promise<void> {
  if (!inv?.id || isSubscriptionInvoice(inv)) return;
  if (inv.status === "draft" && !extra.job_id) return;   // drafts are tracked only once we create them ourselves
  const customerId = typeof inv.customer === "string" ? inv.customer : inv.customer?.id ?? null;
  const email = inv.customer_email ?? null;

  const { data: existing } = await sb.from("billing_invoices").select("user_id,paid_out_of_band,payment_note").eq("id", inv.id).maybeSingle();
  const userId = existing?.user_id ?? (extra.user_id as string | undefined) ?? (await resolveUserId(sb, customerId, email));

  const status = ["open", "paid", "void", "uncollectible"].includes(inv.status) ? inv.status : "open";
  const row: Record<string, unknown> = {
    id: inv.id,
    user_id: userId,
    stripe_customer_id: customerId,
    customer_email: email,
    customer_name: inv.customer_name ?? null,
    number: inv.number ?? null,
    description: inv.description ?? null,
    currency: inv.currency ?? "usd",
    amount_due: inv.amount_due ?? 0,
    amount_paid: inv.amount_paid ?? 0,
    amount_remaining: inv.amount_remaining ?? 0,
    status,
    due_date: iso(inv.due_date),
    hosted_invoice_url: inv.hosted_invoice_url ?? null,
    paid_at: iso(inv.status_transitions?.paid_at),
    voided_at: iso(inv.status_transitions?.voided_at),
    stripe_created_at: iso(inv.created),
    updated_at: new Date().toISOString(),
    ...extra,
  };
  if (inv.metadata?.job_id && !row.job_id) row.job_id = inv.metadata.job_id;
  if (existing?.paid_out_of_band && row.paid_out_of_band === undefined) row.paid_out_of_band = true;
  const { error } = await sb.from("billing_invoices").upsert(row, { onConflict: "id" });
  if (error) console.error("billing_invoices upsert failed:", error.message);
}

// ---------- who is calling: Brandon in the portal, or saku-texts over a signed LAN call ----------

export type Caller = { sb: SupabaseClient; actor: string; adminEmail: string | null; adminId: string | null; source: "portal" | "texts" };

async function hmacHex(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/**
 * Admin JWT, or (if SAKU_TEXTS_BILLING_HMAC is set) X-Saku-Ts + X-Saku-Sig where
 * sig = hex HMAC-SHA256(secret, `${ts}.${fn}.${sha256hex(rawBody)}`), ts = unix seconds within 300 s.
 */
export async function billingCaller(req: Request, fn: string, rawBody: string): Promise<Caller> {
  const sigHdr = req.headers.get("x-saku-sig");
  if (sigHdr) {
    const secret = Deno.env.get("SAKU_TEXTS_BILLING_HMAC") || "";
    const ts = Number(req.headers.get("x-saku-ts") || 0);
    if (!secret || secret.length < 32) throw new Error("Forbidden.");
    if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) throw new Error("Forbidden: stale signature.");
    const want = await hmacHex(secret, `${ts}.${fn}.${await sha256Hex(rawBody)}`);
    if (!safeEqual(want, sigHdr.trim().toLowerCase())) throw new Error("Forbidden.");
    const sb = createClient(getEnv("SB_URL"), getEnv("SB_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    return { sb, actor: "saku-texts", adminEmail: null, adminId: null, source: "texts" };
  }
  const { sb, email, userId } = await ensureAdmin(req.headers.get("authorization"));
  return { sb, actor: email, adminEmail: email, adminId: userId, source: "portal" };
}

export function errorStatus(e: unknown): number {
  const m = String((e as Error)?.message || "");
  if (m.startsWith("Forbidden")) return 403;
  if (m.startsWith("Unauthorized") || m.startsWith("Missing")) return 401;
  return 500;
}
