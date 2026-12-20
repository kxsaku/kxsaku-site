// supabase/functions/admin-invoice-mark-paid/index.ts
// "Mark paid": the client paid outside Stripe (cash, check, Zelle...). Stripe records it as paid out of band
// (no charge is made) and the mirror row keeps how it was paid.
// Body: { invoice_id: "in_...", method: "cash" | "check" | "zelle" | "bank" | "other", note?: "check 1042" }
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { getCorsHeaders, handleCorsPrefllight } from "../_shared/cors.ts";
import { checkRateLimitDB } from "../_shared/rate-limit-db.ts";
import { logAuditEvent } from "../_shared/audit.ts";
import { json } from "../_shared/response.ts";
import { billingCaller, errorStatus, stripe, StripeError, upsertInvoiceRow } from "../_shared/billing.ts";

const METHODS = new Set(["cash", "check", "zelle", "bank", "other"]);

serve(async (req) => {
  if (req.method === "OPTIONS") return handleCorsPrefllight(req);
  if (req.method !== "POST") return json(req, { error: "Method not allowed." }, 405);
  const limited = await checkRateLimitDB(req, { windowMs: 60000, maxRequests: 30, keyPrefix: "admin-invoice-mark-paid" }, getCorsHeaders(req));
  if (limited) return limited;

  const raw = await req.text();
  let caller;
  try { caller = await billingCaller(req, "admin-invoice-mark-paid", raw); }
  catch (e) { return json(req, { error: (e as Error).message }, errorStatus(e)); }
  const { sb } = caller;

  try {
    const body = (() => { try { return JSON.parse(raw || "{}"); } catch { return {}; } })();
    const id = String(body.invoice_id || "");
    const method = String(body.method || "").toLowerCase();
    const note = typeof body.note === "string" ? body.note.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    if (!/^in_[A-Za-z0-9]{6,}$/.test(id)) return json(req, { error: "Unknown invoice." }, 400);
    if (!METHODS.has(method)) return json(req, { error: "Pick how it was paid." }, 400);

    let inv = await stripe("GET", `invoices/${id}`);
    if (inv.status === "paid") {
      await upsertInvoiceRow(sb, inv);
      return json(req, { ok: true, already: true });
    }
    if (inv.status !== "open") return json(req, { error: `This invoice is ${inv.status}; only open invoices can be marked paid.` }, 409);

    inv = await stripe("POST", `invoices/${id}/pay`, new URLSearchParams({ paid_out_of_band: "true" }), `${id}:paid-oob`);
    await upsertInvoiceRow(sb, inv, { paid_out_of_band: true, payment_note: note ? `${method}: ${note}` : method });
    if (caller.adminEmail) {
      await logAuditEvent(sb, caller.adminEmail, { action: "invoice_mark_paid", targetTable: "billing_invoices", targetId: id, details: { method } });
    }
    return json(req, { ok: true });
  } catch (e) {
    console.error("admin-invoice-mark-paid:", e);
    return json(req, { error: e instanceof StripeError ? "Stripe refused the change. Try again in a minute." : "Could not mark it paid. Try again." }, 502);
  }
});
