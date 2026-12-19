// supabase/functions/get-billing-status/index.ts
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPrefllight } from "../_shared/cors.ts";
import { checkRateLimitDB, RATE_LIMITS } from "../_shared/rate-limit-db.ts";
import { json } from "../_shared/response.ts";
import { getEnv } from "../_shared/env.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return handleCorsPrefllight(req);

  // Rate limit by client IP before any auth/DB work (persistent, DB-backed; fails open on DB error).
  const rateLimitResponse = await checkRateLimitDB(req, { ...RATE_LIMITS.public, keyPrefix: "get-billing-status" }, getCorsHeaders(req));
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const SB_URL = getEnv("SB_URL");
    const SUPABASE_ANON_KEY = getEnv("SUPABASE_ANON_KEY");

    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return json(req, { error: "Missing Authorization bearer token." }, 401);
    }

    // Use the caller's JWT (RLS-safe)
    const sb = createClient(SB_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData, error: userErr } = await sb.auth.getUser();
    if (userErr || !userData?.user) {
      return json(req, { error: "Invalid/expired session.", detail: userErr?.message }, 401);
    }

    const userId = userData.user.id;

    const { data, error } = await sb
      .from("billing_subscriptions")
      .select("status,current_period_end,last_payment_status,last_payment_amount,last_payment_currency")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      return json(req, { error: "DB query failed.", detail: error.message }, 500);
    }

    // If no row exists yet (webhook not processed), return nulls cleanly
    if (!data) {
      return json(req, { subscription: null });
    }

    return json(req, { subscription: data });
  } catch (e) {
    return json(req, { error: "Unhandled exception.", detail: String(e) }, 500);
  }
});
