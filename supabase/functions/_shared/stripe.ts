// supabase/functions/_shared/stripe.ts
// Shared Stripe API helper

import { getEnv } from "./env.ts";

/**
 * Make a POST request to the Stripe API.
 *
 * @param path - The Stripe API path (e.g., "checkout/sessions")
 * @param params - URL-encoded parameters
 * @returns The parsed JSON response from Stripe
 * @throws Error if the Stripe request fails (Stripe's own error body is logged, not put in the message)
 */
// deno-lint-ignore no-explicit-any
export async function stripePost(path: string, params: URLSearchParams): Promise<any> {
  const sk = getEnv("STRIPE_SECRET_KEY");
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sk}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Stripe ${path} failed (${res.status}):`, JSON.stringify(data?.error ?? data));
    throw new Error(`Payment provider error (${res.status}). Please try again.`);
  }
  return data;
}
