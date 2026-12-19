// supabase/functions/_shared/turnstile.ts
// Cloudflare Turnstile server-side verification. FAILS CLOSED: a missing secret, a network error or
// any non-success answer returns false (same behaviour as inquiry-otp's inline check).
// Secret: TURNSTILE_SECRET_KEY in the edge-functions container env (read per call, never logged).

export async function verifyTurnstile(token: unknown, ip?: string): Promise<boolean> {
  if (typeof token !== "string" || !token || token.length > 4096) return false;
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret) {
    console.error("turnstile: TURNSTILE_SECRET_KEY missing - refusing");
    return false;
  }
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token, remoteip: ip || undefined }),
    });
    const data = await res.json().catch(() => null);
    if (data?.success !== true) {
      console.warn("turnstile: rejected", JSON.stringify(data?.["error-codes"] || [], null, 0));
    }
    return data?.success === true;
  } catch (e) {
    console.error("turnstile: verify error (failing closed):", (e as Error)?.message || e);
    return false;
  }
}
