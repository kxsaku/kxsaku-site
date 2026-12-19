// supabase/functions/_shared/rate-limit-db.ts
// Persistent, cold-start-safe rate limiting backed by Postgres:
//   public.check_rate_limit(p_key text, p_window_seconds int, p_max int) -> boolean
//   (SECURITY DEFINER; counts + records hits in public.rate_limit_hits)
// This is the Dec 17 2026 (Strix) live version, made to accept both call styles that exist in this repo:
//   checkRateLimitDB(req, config, corsHeaders)        <- live style (inquiry-otp, all functions here)
//   checkRateLimitDB(req, sb, config, corsHeaders)    <- April 2026 style; `sb` is accepted and IGNORED
// The limiter always uses its own service-role client: a caller's client may carry a user JWT, and the
// limiter must not depend on that user's grants.
//
// Transport: the RPC goes straight to PostgREST on the internal docker network (http://rest:3000, override
// with RATE_LIMIT_REST_URL) with the service-role JWT, NOT through Kong. Kong's rate-limiting plugin keys on
// the TCP peer, so every edge-function call shares ONE per-IP bucket (/rest/v1 60/min); a limiter call per
// request through Kong would eat that shared bucket. If the direct call fails (network), it falls back to
// supabase-js via SB_URL (Kong).
//
// On a DB/limiter error it FAILS OPEN (logs + allows) unless config.failClosed is set, so a limiter
// problem never locks real users out of the portal. A malformed call (no usable config) FAILS CLOSED,
// so a wrong call style can never silently switch limiting off.
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getClientIP, RateLimitConfig } from "./rate-limit.ts";
export { RATE_LIMITS } from "./rate-limit.ts";
export type { RateLimitConfig } from "./rate-limit.ts";

export type RateLimitDBConfig = RateLimitConfig & { failClosed?: boolean };

let svc: SupabaseClient | null = null;
function serviceClient(): SupabaseClient {
  if (svc) return svc;
  const url = Deno.env.get("SB_URL");
  const key = Deno.env.get("SB_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("missing SB_URL / SB_SERVICE_ROLE_KEY");
  svc = createClient(url, key, { auth: { persistSession: false } });
  return svc;
}

type RpcArgs = { p_key: string; p_window_seconds: number; p_max: number };

async function rpcDirect(args: RpcArgs): Promise<boolean> {
  const key = Deno.env.get("SB_SERVICE_ROLE_KEY");
  if (!key) throw new Error("missing SB_SERVICE_ROLE_KEY");
  // Only a JWT-format service key is accepted by PostgREST directly (new sb_secret_ keys need Kong).
  if (!key.startsWith("eyJ")) throw new Error("service key is not a JWT; skipping direct PostgREST");
  const base = (Deno.env.get("RATE_LIMIT_REST_URL") || "http://rest:3000").replace(/\/+$/, "");
  const res = await fetch(`${base}/rpc/check_rate_limit`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(3000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`direct check_rate_limit ${res.status}: ${text.slice(0, 200)}`);
  const v = JSON.parse(text);
  if (typeof v !== "boolean") throw new Error(`direct check_rate_limit: unexpected body ${text.slice(0, 100)}`);
  return v;
}

async function rpcViaSbUrl(args: RpcArgs): Promise<boolean> {
  const { data, error } = await serviceClient().rpc("check_rate_limit", args);
  if (error) throw error;
  if (typeof data !== "boolean") throw new Error(`check_rate_limit: unexpected result ${JSON.stringify(data)}`);
  return data;
}

function isConfig(v: unknown): v is RateLimitDBConfig {
  if (!v || typeof v !== "object") return false;
  const c = v as Record<string, unknown>;
  return typeof c.windowMs === "number" && c.windowMs > 0 &&
    typeof c.maxRequests === "number" && c.maxRequests > 0;
}

function tooMany(windowSeconds: number, corsHeaders: Record<string, string>): Response {
  return new Response(
    JSON.stringify({ error: "Too many requests", retryAfterSeconds: windowSeconds }),
    {
      status: 429,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": String(windowSeconds) },
    },
  );
}

/**
 * Returns a 429 Response if this client IP is over the limit for config.keyPrefix, else null.
 */
export function checkRateLimitDB(
  req: Request,
  config: RateLimitDBConfig,
  corsHeaders?: Record<string, string>,
): Promise<Response | null>;
export function checkRateLimitDB(
  req: Request,
  sb: unknown,
  config: RateLimitDBConfig,
  corsHeaders?: Record<string, string>,
): Promise<Response | null>;
export async function checkRateLimitDB(
  req: Request,
  a: unknown,
  b?: unknown,
  c?: unknown,
): Promise<Response | null> {
  // (req, config, cors) or (req, sb, config, cors)
  const config = isConfig(a) ? a : b;
  const cors = ((isConfig(a) ? b : c) ?? {}) as Record<string, string>;

  if (!isConfig(config)) {
    console.error("checkRateLimitDB: called without a valid {windowMs, maxRequests} config - refusing request");
    return tooMany(60, cors);
  }

  const ip = getClientIP(req);
  const key = `${config.keyPrefix || "default"}:${ip}`;
  const windowSeconds = Math.max(1, Math.ceil(config.windowMs / 1000));
  const args = { p_key: key, p_window_seconds: windowSeconds, p_max: config.maxRequests };
  // Path 1: direct PostgREST (no Kong bucket). Path 2: supabase-js through SB_URL (Kong).
  // A second attempt after a hit that did land only over-counts by one.
  let lastErr: unknown = null;
  for (const call of [() => rpcDirect(args), () => rpcViaSbUrl(args)]) {
    try {
      const allowed = await call();
      return allowed ? null : tooMany(windowSeconds, cors);
    } catch (e) {
      lastErr = e;
    }
  }
  console.error(
    `checkRateLimitDB(${config.keyPrefix || "default"}) failing ${config.failClosed ? "closed" : "open"}:`,
    (lastErr as Error)?.message || lastErr,
  );
  return config.failClosed ? tooMany(windowSeconds, cors) : null;
}
