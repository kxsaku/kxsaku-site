// supabase/functions/admin-invoice-create/index.ts
// "Bill job": creates, finalizes and emails a one-time Stripe invoice (card or bank transfer, due in 15 days)
// and mirrors it in billing_invoices. Business clients only. Safe to retry with the same job_id.
//
// Body: {
//   job_id: "job-2026-12-20-abc",               // one per job; a repeat returns the same invoice
//   user_id?: uuid,  email?: string,             // portal client, or an email for someone without an account
//   business_name?: string,                      // required when the client has no profile business name
//   description: "Network closet cleanup",
//   lines: [ { kind: "labour", minutes: 80, description?: "On-site work" },        // $75/h, 15-min blocks, 1-h min
//            { kind: "parts", amount_cents: 4599, description: "Cat6 patch cables (10)" },
//            { kind: "fee",   amount_cents: 5000, description: "Travel" } ]
// }
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { getCorsHeaders, handleCorsPrefllight } from "../_shared/cors.ts";
import { checkRateLimitDB } from "../_shared/rate-limit-db.ts";
import { logAuditEvent } from "../_shared/audit.ts";
import { json } from "../_shared/response.ts";
import {
  billableHours, billingCaller, DAYS_UNTIL_DUE, errorStatus, HOURLY_RATE_CENTS, INVOICE_FOOTER,
  MAX_INVOICE_CENTS, stripe, StripeError, upsertInvoiceRow,
} from "../_shared/billing.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

type Line = { kind: "labour" | "parts" | "fee"; amount: number; description: string };

function parseLines(raw: unknown): Line[] | string {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 20) return "Add between 1 and 20 lines.";
  const out: Line[] = [];
  for (const l of raw) {
    const kind = l?.kind;
    const desc = clean(l?.description, 200);
    if (kind === "labour") {
      const minutes = Number(l?.minutes);
      if (Number.isFinite(minutes) && minutes > 0 && minutes <= 24 * 60) {
        const hours = billableHours(minutes);
        const amount = Math.round(hours * HOURLY_RATE_CENTS);
        out.push({ kind, amount, description: `Labour${desc ? `: ${desc}` : ""} (${minutes} min worked, billed ${hours} h at ${usd(HOURLY_RATE_CENTS)}/h; 1-hour minimum, 15-minute blocks)` });
        continue;
      }
      const amount = Number(l?.amount_cents);
      if (!Number.isInteger(amount) || amount <= 0) return "Each labour line needs minutes worked or an amount.";
      out.push({ kind, amount, description: `Labour${desc ? `: ${desc}` : ""}` });
      continue;
    }
    if (kind !== "parts" && kind !== "fee") return "Each line must be labour, parts or a fee.";
    const amount = Number(l?.amount_cents);
    if (!Number.isInteger(amount) || amount <= 0) return "Each parts or fee line needs an amount above $0.";
    if (!desc) return "Each parts or fee line needs a description.";
    out.push({ kind, amount, description: `${kind === "parts" ? "Parts" : "Fee"}: ${desc}` });
  }
  return out;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return handleCorsPrefllight(req);
  if (req.method !== "POST") return json(req, { error: "Method not allowed." }, 405);
  const limited = await checkRateLimitDB(req, { windowMs: 60000, maxRequests: 20, keyPrefix: "admin-invoice-create" }, getCorsHeaders(req));
  if (limited) return limited;

  const raw = await req.text();
  let caller;
  try { caller = await billingCaller(req, "admin-invoice-create", raw); }
  catch (e) { return json(req, { error: (e as Error).message }, errorStatus(e)); }
  const { sb } = caller;

  try {
    const body = (() => { try { return JSON.parse(raw || "{}"); } catch { return {}; } })();
    const jobId = clean(body.job_id, 80);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(jobId)) return json(req, { error: "Missing job id. Reload and try again." }, 400);

    // Same job again: hand back what was already billed.
    const { data: done } = await sb.from("billing_invoices").select("*").eq("job_id", jobId).maybeSingle();
    if (done) return json(req, { invoice: done, repeated: true });

    const description = clean(body.description, 200);
    if (!description) return json(req, { error: "Add a short description of the job." }, 400);
    const lines = parseLines(body.lines);
    if (typeof lines === "string") return json(req, { error: lines }, 400);
    const total = lines.reduce((s, l) => s + l.amount, 0);
    if (total <= 0 || total > MAX_INVOICE_CENTS) return json(req, { error: `The total must be between $0.01 and ${usd(MAX_INVOICE_CENTS)}.` }, 400);

    // Who is billed
    let userId: string | null = UUID.test(String(body.user_id || "")) ? String(body.user_id) : null;
    let email = clean(body.email, 254).toLowerCase();
    let business = clean(body.business_name, 120);
    let contact = "";
    let customerId: string | null = null;
    if (userId) {
      const { data: prof } = await sb.from("client_profiles").select("email,business_name,contact_name").eq("user_id", userId).maybeSingle();
      if (!prof) return json(req, { error: "That client has no portal profile." }, 400);
      email = (prof.email || email || "").toLowerCase();
      business = business || clean(prof.business_name, 120);
      contact = clean(prof.contact_name, 120);
      const { data: bs } = await sb.from("billing_subscriptions").select("stripe_customer_id").eq("user_id", userId).maybeSingle();
      customerId = bs?.stripe_customer_id ?? null;
    }
    if (!EMAIL.test(email)) return json(req, { error: "A valid email is needed to send the invoice." }, 400);
    if (!business) return json(req, { error: "Invoices are for business clients: add the business name." }, 400);

    if (!customerId) {
      const found = await stripe("GET", "customers", new URLSearchParams({ email, limit: "1" }));
      customerId = found?.data?.[0]?.id ?? null;
    }
    if (!customerId) {
      const p = new URLSearchParams({ email, name: business, description: contact ? `Contact: ${contact}` : "" });
      if (userId) p.set("metadata[user_id]", userId);
      customerId = (await stripe("POST", "customers", p, `${jobId}:customer`)).id;
    }

    // Draft invoice: emailed, due in 15 days, card or US bank account (falls back to card if bank is off)
    const base = new URLSearchParams({
      customer: customerId!, collection_method: "send_invoice", days_until_due: String(DAYS_UNTIL_DUE),
      description, footer: INVOICE_FOOTER, auto_advance: "false", pending_invoice_items_behavior: "exclude",
      "metadata[job_id]": jobId, "metadata[source]": caller.source, "automatic_tax[enabled]": "false",
    });
    if (userId) base.set("metadata[user_id]", userId);
    let inv;
    try {
      const p = new URLSearchParams(base);
      p.append("payment_settings[payment_method_types][]", "card");
      p.append("payment_settings[payment_method_types][]", "us_bank_account");
      inv = await stripe("POST", "invoices", p, `${jobId}:invoice`);
    } catch (e) {
      if (!(e instanceof StripeError) || !String(e.param || "").includes("payment_method_types")) throw e;
      const p = new URLSearchParams(base);
      p.append("payment_settings[payment_method_types][]", "card");
      inv = await stripe("POST", "invoices", p, `${jobId}:invoice:card`);
    }

    for (let i = 0; i < lines.length; i++) {
      await stripe("POST", "invoiceitems", new URLSearchParams({
        customer: customerId!, invoice: inv.id, amount: String(lines[i].amount), currency: "usd",
        description: lines[i].description, "metadata[kind]": lines[i].kind,
      }), `${jobId}:item:${i}`);
    }
    inv = await stripe("POST", `invoices/${inv.id}/finalize`, new URLSearchParams({ auto_advance: "false" }), `${jobId}:finalize`);
    inv = await stripe("POST", `invoices/${inv.id}/send`, new URLSearchParams(), `${jobId}:send`);

    await upsertInvoiceRow(sb, inv, { job_id: jobId, source: caller.source, created_by: caller.adminId, user_id: userId });
    if (caller.adminEmail) {
      await logAuditEvent(sb, caller.adminEmail, { action: "invoice_create", targetTable: "billing_invoices", targetId: inv.id,
        details: { job_id: jobId, amount_cents: total, lines: lines.length } });
    }
    const { data: row } = await sb.from("billing_invoices").select("*").eq("id", inv.id).maybeSingle();
    return json(req, { invoice: row ?? { id: inv.id, number: inv.number, hosted_invoice_url: inv.hosted_invoice_url, amount_due: inv.amount_due, status: inv.status } });
  } catch (e) {
    console.error("admin-invoice-create:", e);
    return json(req, { error: e instanceof StripeError ? "Stripe refused the invoice. Nothing was emailed; try again in a minute." : "Could not create the invoice. Try again." }, 502);
  }
});
