// supabase/functions/create-checkout-session/index.ts
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { getCorsHeaders, handleCorsPrefllight } from "../_shared/cors.ts";
import { checkRateLimitDB, RATE_LIMITS } from "../_shared/rate-limit-db.ts";
import { ensureAuthenticated } from "../_shared/auth.ts";
import { json } from "../_shared/response.ts";
import { getEnv } from "../_shared/env.ts";
import { stripePost } from "../_shared/stripe.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return handleCorsPrefllight(req);

  // Rate limit by client IP before any auth/DB work (persistent, DB-backed; fails open on DB error).
  const rateLimitResponse = await checkRateLimitDB(req, { ...RATE_LIMITS.auth, keyPrefix: "create-checkout-session" }, getCorsHeaders(req));
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const SITE_URL = getEnv("SITE_URL").replace(/\/+$/, "");
    const PRICE_ID = getEnv("STRIPE_PRICE_ID");

    // Verify caller is authenticated
    const { sb, email, userId } = await ensureAuthenticated(req.headers.get("Authorization"));

    // Look up existing Stripe customer ID (if any)
    const { data: subRow, error: subErr } = await sb
      .from("billing_subscriptions")
      .select("stripe_customer_id,status")
      .eq("user_id", userId)
      .maybeSingle();

    if (subErr) throw subErr;

    // One plan per client: any live subscription (new plans start "trialing" for their first 30 days, and a
    // failed renewal is "past_due" / "unpaid") blocks a second checkout, so nobody can be charged twice
    const LIVE_STATUSES = ["active", "trialing", "past_due", "unpaid", "incomplete"];
    if (subRow?.status && LIVE_STATUSES.includes(subRow.status)) {
      return json(req, { error: "You already have a support plan. Use Manage subscription." }, 400);
    }

    let stripeCustomerId = subRow?.stripe_customer_id ?? null;

    // Create Stripe customer if needed
    if (!stripeCustomerId) {
      const cust = await stripePost("customers", new URLSearchParams({ email }));
      stripeCustomerId = cust.id;

      await sb.from("billing_subscriptions").upsert({
        user_id: userId,
        email,
        stripe_customer_id: stripeCustomerId,
        status: subRow?.status ?? "inactive",
      });
    }

    // Create Checkout Session (subscription) with one-time $100 initiation added to first invoice
    const params = new URLSearchParams();
    params.set("mode", "subscription");
    params.set("customer", stripeCustomerId);

    // 1) One-time initiation fee ($100) charged immediately
    params.set("line_items[0][price_data][currency]", "usd");
    params.set("line_items[0][price_data][product_data][name]", "SNS support plan setup fee (non-refundable)");
    params.set("line_items[0][price_data][product_data][description]", "One-time fee charged today. Covers your first month of support.");
    params.set("line_items[0][price_data][unit_amount]", "10000");
    params.set("line_items[0][quantity]", "1");

    // 2) Monthly subscription ($75/mo) starts after ~30 days
    params.set("line_items[1][price]", PRICE_ID);
    params.set("line_items[1][quantity]", "1");

    // Delay the subscription billing; the $100 still charges now
    params.set("subscription_data[trial_period_days]", "30");

    params.set("payment_method_types[0]", "card");

    // Fee disclosure shown above the Pay button
    params.set(
      "custom_text[submit][message]",
      "Today you pay the one-time $100 setup fee, which covers your first month. Monthly billing of $75 starts 30 days after signup. The setup fee is non-refundable."
    );

    params.set(
      "success_url",
      `${SITE_URL}/sns-subscribe-success/index.html?session_id={CHECKOUT_SESSION_ID}`
    );
    params.set("cancel_url", `${SITE_URL}/sns-subscribe-cancel/index.html`);

    // Helpful mapping (checkout session)
    params.set("client_reference_id", userId);
    params.set("metadata[user_id]", userId);
    params.set("metadata[email]", email);

    // IMPORTANT: also attach mapping to the *subscription* so customer.subscription.* events can map to user
    params.set("subscription_data[metadata][user_id]", userId);
    params.set("subscription_data[metadata][email]", email);

    const session = await stripePost("checkout/sessions", params);

    return json(req, { url: session.url });
  } catch (e) {
    console.error(e);
    return json(req, { error: String((e as any)?.message ?? e) }, 500);
  }
});
