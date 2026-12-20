// supabase/functions/_shared/sms-consent.ts
// The exact text-message consent wording shown on the site, by version. The page sends only the version;
// the server stores the version and looks the wording up here, so a record can't claim words nobody saw.
// When the wording changes: add a NEW version here and in the pages, never edit an old one.

export const SMS_CONSENT_TEXTS: Record<string, string> = {
  "2026-12-20":
    "Optional: yes, Saku Network Solutions may text me at this number about my inquiry and service (scheduling, quotes, reminders). " +
    "Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. " +
    "Consent is not a condition of purchase. See SMS Terms and Privacy Policy.",
  // portal: account setup + dashboard (the number is the one on the account)
  "portal-2026-12-20":
    "Yes, Saku Network Solutions may text me at the phone number on my account about my service (scheduling, quotes, reminders). " +
    "Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. " +
    "Consent is not a condition of purchase. See SMS Terms and Privacy Policy.",
};
export const SMS_CONSENT_CURRENT = "2026-12-20";
export const SMS_CONSENT_PORTAL = "portal-2026-12-20";

/** Returns the version if the page sent a known one, else null. */
export function knownConsentVersion(v: unknown): string | null {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(SMS_CONSENT_TEXTS, v) ? v : null;
}

/** Best client IP behind Cloudflare -> tunnel -> Kong. */
export function clientIp(req: Request): string | null {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf.trim().slice(0, 64);
  const xff = req.headers.get("x-forwarded-for");
  return xff ? xff.split(",")[0].trim().slice(0, 64) : null;
}
