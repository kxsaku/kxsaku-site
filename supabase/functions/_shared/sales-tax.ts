// supabase/functions/_shared/sales-tax.ts
// California sales tax on the parts lines of a work invoice (labour and fees are not taxed).
// The rate is the one for the place where the client gets the parts: the job address, or SNS's own
// business location for a pickup. It comes from the state's (CDTFA) rate service. Anything less than one
// certain match is refused: a wrong rate must never be guessed onto an invoice.
import { stripe } from "./billing.ts";

export type JobAddress = { line1: string; city: string; zip: string };
export type TaxRate = { rateE6: number; percent: string; jurisdiction: string; tac: string };

/** A refusal the caller can show as it is. Nothing has been created when it is thrown. */
export class TaxError extends Error {
  constructor(public status: number, public code: string, msg: string) { super(msg); }
}

const LOOKUP = "https://services.maps.cdtfa.ca.gov/api/taxrate/GetRateByAddress";
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** round-half-up(parts * rate), in whole cents, without floating point. */
export function taxCents(partsCents: number, rateE6: number): number {
  return Math.floor((partsCents * rateE6 + 500_000) / 1_000_000);
}

/** Where the parts change hands, from the request body. */
// deno-lint-ignore no-explicit-any
export function taxPlace(body: any): { pickup: boolean; address: JobAddress } {
  const hasAddress = body?.job_address !== undefined && body?.job_address !== null;
  if (body?.pickup === true && hasAddress) {
    throw new TaxError(400, "tax_place", "Choose either the job address or a pickup, not both.");
  }
  if (body?.pickup === true) {
    const address = {
      line1: clean(Deno.env.get("SNS_PICKUP_LINE1"), 120), city: clean(Deno.env.get("SNS_PICKUP_CITY"), 60), zip: clean(Deno.env.get("SNS_PICKUP_ZIP"), 10),
    };
    if (!address.line1 || !address.city || !address.zip) {
      throw new TaxError(503, "pickup_not_configured", "Pickup is not set up yet: the business address is missing on the server. Nothing was sent.");
    }
    return { pickup: true, address };
  }
  const a = hasAddress ? body.job_address : {};
  const address = { line1: clean(a.line1, 120), city: clean(a.city, 60), zip: clean(a.zip, 10) };
  if (!address.line1 && !address.city && !address.zip) {
    throw new TaxError(400, "tax_place", "Parts are taxed: add the address where they are delivered or installed, or mark them as picked up.");
  }
  if (!/^\d+[A-Za-z0-9\/-]*\s+\S/.test(address.line1)) throw new TaxError(400, "tax_place", "The job address needs a house number and street.");
  if (!address.city) throw new TaxError(400, "tax_place", "The job address needs a city.");
  if (!/^\d{5}(-\d{4})?$/.test(address.zip)) throw new TaxError(400, "tax_place", "The job address needs a 5-digit ZIP code.");
  return { pickup: false, address };
}

export async function lookupRate(a: JobAddress): Promise<TaxRate> {
  const unsure = (why: string) => {
    console.error("sales tax lookup refused:", why);
    return new TaxError(422, "tax_rate_uncertain", "The state's tax service could not match that address to one certain rate. Check the street, city and ZIP. Nothing was sent.");
  };
  // deno-lint-ignore no-explicit-any
  let d: any, status = 0;
  try {
    // The service's input check rejects any address with a space followed by "ox" (every Oxnard St address: "Invalid value: ' Ox'").
    // With a comma there it accepts and matches the same address; the checks below still decide whether it is the right one.
    const line1 = a.line1.replace(/,?\s+(?=ox)/gi, ", ");
    const q = new URLSearchParams({ address: line1, city: a.city, zip: a.zip.slice(0, 5) });
    const res = await fetch(`${LOOKUP}?${q}`, { signal: AbortSignal.timeout(10_000) });
    status = res.status;
    d = await res.json();
  } catch (e) {
    console.error("sales tax lookup failed:", status, (e as Error)?.name);
  }
  if (!d || status >= 500 || status === 429) {
    throw new TaxError(503, "tax_lookup_down", "The state's tax rate service did not answer. Nothing was sent; try again in a few minutes.");
  }
  if (status !== 200) throw unsure(`status ${status}`);

  const rates = Array.isArray(d.taxRateInfo) ? d.taxRateInfo : [];
  const g = d.geocodeInfo ?? {};
  if (rates.length !== 1) throw unsure(`${rates.length} rates`);
  if (g.confidence !== "High") throw unsure(`confidence ${g.confidence}`);
  // "High" only means it is sure of the place it found, which can be another one: with a wrong ZIP or city the service
  // still answers "High" for a different address. The matched ZIP and house number must be the ones that were asked for.
  const found = String(g.formattedAddress ?? "");
  const foundZip = found.match(/\bCA\s+(\d{5})(?:-\d{4})?\s*$/)?.[1];
  if (foundZip !== a.zip.slice(0, 5)) throw unsure("matched another ZIP");
  if (found.split(/\s+/)[0].toLowerCase() !== a.line1.split(/\s+/)[0].toLowerCase()) throw unsure("matched another house number");

  const rate = rates[0].rate, rateE6 = Math.round(Number(rate) * 1_000_000);
  // California's statewide minimum is 7.25%; far outside the known range means the answer changed shape
  if (typeof rate !== "number" || !(rate >= 0.0725 && rate <= 0.15) || Math.abs(rate * 1_000_000 - rateE6) > 1e-3) throw unsure("rate out of range");
  const jurisdiction = clean(rates[0].jurisdiction, 50);
  if (!jurisdiction) throw unsure("no jurisdiction");
  return { rateE6, percent: String(rateE6 / 10_000), jurisdiction, tac: clean(rates[0].tac, 30) };
}

/** The Stripe tax rate (added on top of the price) for this percentage and jurisdiction; created the first time. */
export async function stripeTaxRateId(t: TaxRate, idempotencyKey: string): Promise<string> {
  let after = "";
  for (let page = 0; page < 10; page++) {
    const p = new URLSearchParams({ active: "true", inclusive: "false", limit: "100" });
    if (after) p.set("starting_after", after);
    const list = await stripe("GET", "tax_rates", p);
    // deno-lint-ignore no-explicit-any
    const rows: any[] = list?.data ?? [];
    const hit = rows.find((r) => r.display_name === "Sales tax" && r.jurisdiction === t.jurisdiction && Math.round(Number(r.percentage) * 10_000) === t.rateE6);
    if (hit) return hit.id;
    if (!list?.has_more || !rows.length) break;
    after = rows[rows.length - 1].id;
  }
  const made = await stripe("POST", "tax_rates", new URLSearchParams({
    display_name: "Sales tax", percentage: t.percent, inclusive: "false", country: "US", state: "CA", jurisdiction: t.jurisdiction,
  }), idempotencyKey);
  return made.id;
}
