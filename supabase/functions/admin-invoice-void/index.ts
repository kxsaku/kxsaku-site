// supabase/functions/admin-invoice-void/index.ts
// "Void": cancels an open invoice (the client's payment link stops working). A paid invoice can't be voided:
// refunds stay a deliberate, separate step.
// Body: { invoice_id: "in_..." }
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { getCorsHeaders, handleCorsPrefllight } from "../_shared/cors.ts";
import { checkRateLimitDB } from "../_shared/rate-limit-db.ts";
import { logAuditEvent } from "../_shared/audit.ts";
import { json } from "../_shared/response.ts";
import { billingCaller, errorStatus, stripe, StripeError, upsertInvoiceRow } from "../_shared/billing.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return handleCorsPrefllight(req);
  if (req.method !== "POST") return json(req, { error: "Method not allowed." }, 405);
  const limited = await checkRateLimitDB(req, { windowMs: 60000, maxRequests: 30, keyPrefix: "admin-invoice-void" }, getCorsHeaders(req));
  if (limited) return limited;

  const raw = await req.text();
  let caller;
  try { caller = await billingCaller(req, "admin-invoice-void", raw); }
  catch (e) { return json(req, { error: (e as Error).message }, errorStatus(e)); }
  const { sb } = caller;

  try {
    const body = (() => { try { return JSON.parse(raw || "{}"); } catch { return {}; } })();
    const id = String(body.invoice_id || "");
    if (!/^in_[A-Za-z0-9]{6,}$/.test(id)) return json(req, { error: "Unknown invoice." }, 400);

    let inv = await stripe("GET", `invoices/${id}`);
    if (inv.status === "void") { await upsertInvoiceRow(sb, inv); return json(req, { ok: true, already: true }); }
    if (inv.status === "draft") {
      await stripe("DELETE", `invoices/${id}`);
      await sb.from("billing_invoices").delete().eq("id", id);
      return json(req, { ok: true, deleted: true });
    }
    if (inv.status !== "open" && inv.status !== "uncollectible") {
      return json(req, { error: `This invoice is ${inv.status}; only unpaid invoices can be voided.` }, 409);
    }
    inv = await stripe("POST", `invoices/${id}/void`, new URLSearchParams(), `${id}:void`);
    await upsertInvoiceRow(sb, inv);
    if (caller.adminEmail) {
      await logAuditEvent(sb, caller.adminEmail, { action: "invoice_void", targetTable: "billing_invoices", targetId: id });
    }
    return json(req, { ok: true });
  } catch (e) {
    console.error("admin-invoice-void:", e);
    return json(req, { error: e instanceof StripeError ? "Stripe refused the change. Try again in a minute." : "Could not void it. Try again." }, 502);
  }
});
