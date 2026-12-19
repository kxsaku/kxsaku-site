// supabase/functions/system-status-get/index.ts
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPrefllight } from "../_shared/cors.ts";
import { checkRateLimitDB, RATE_LIMITS } from "../_shared/rate-limit-db.ts";
import { json } from "../_shared/response.ts";
import { getEnv } from "../_shared/env.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return handleCorsPrefllight(req);

  // Rate limit by client IP before any auth/DB work (persistent, DB-backed; fails open on DB error).
  const rateLimitResponse = await checkRateLimitDB(req, { ...RATE_LIMITS.public, keyPrefix: "system-status-get" }, getCorsHeaders(req));
  if (rateLimitResponse) return rateLimitResponse;

  try {
    const SUPABASE_URL = getEnv("SB_URL");
    const SUPABASE_SERVICE_ROLE_KEY = getEnv("SB_SERVICE_ROLE_KEY");
    const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const { data, error } = await sb
      .from("sns_system_status")
      .select("id,mode,message,updated_at")
      .eq("id", 1)
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      const init = { id: 1, mode: "normal", message: "", updated_at: new Date().toISOString() };
      const { data: ins, error: insErr } = await sb
        .from("sns_system_status")
        .insert(init)
        .select("id,mode,message,updated_at")
        .single();
      if (insErr) throw insErr;
      return json(req, ins);
    }

    return json(req, data);
  } catch (e) {
    // Public endpoint: log the detail, do not return internal URLs/DB errors.
    console.error("system-status-get:", (e as any)?.message || e);
    return json(req, { error: "Could not load system status." }, 500);
  }
});
