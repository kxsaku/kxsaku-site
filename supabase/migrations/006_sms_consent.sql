-- 006_sms_consent.sql (2026-12-20)
-- APPLIED LIVE 2026-12-20 as supabase_admin (inquiries and most public tables belong to supabase_admin; running as postgres fails with "must be owner of table inquiries").
-- Text-message consent captured on the site (Policies Art. 20, Section 6.1(b)(c)).
--   * inquiry form: optional checkbox, stored on the inquiry row by inquiry-otp after the code verifies
--   * portal: account-setup checkbox + dashboard toggle, stored in text_consent_log by client-sms-consent
-- Full records (wording version, time, IP) follow the normal retention/deletion rules (Art. 12).
-- The minimal 4-year opt-out/consent evidence (hashed numbers) lives in saku-texts' sms_suppression /
-- sms_consent_log (007). The guard reads v_sms_consent; sms_suppression always wins over it.
-- Grants to the saku_texts role are in 007 (the role is created there).
-- Not applied yet: goes live at push time.

BEGIN;

-- inquiry form consent (inquiries are admin/service-only under RLS, so clients cannot edit these)
ALTER TABLE public.inquiries
  ADD COLUMN IF NOT EXISTS sms_consent         boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sms_consent_at      timestamptz,
  ADD COLUMN IF NOT EXISTS sms_consent_version text,
  ADD COLUMN IF NOT EXISTS sms_consent_ip      text;

-- portal consent: append-only history (latest row per phone wins)
CREATE TABLE IF NOT EXISTS public.text_consent_log (
  id              bigserial PRIMARY KEY,
  created_at      timestamptz NOT NULL DEFAULT now(),
  source          text NOT NULL CHECK (source IN ('portal','admin')),
  phone_e164      text NOT NULL CHECK (phone_e164 ~ '^\+1[2-9][0-9]{9}$'),
  consent         boolean NOT NULL,
  consent_version text,
  ip              text,
  user_id         uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  email           text,
  note            text                                   -- admin: how verbal/written consent was given
);
CREATE INDEX IF NOT EXISTS text_consent_log_phone_idx ON public.text_consent_log (phone_e164, created_at DESC);
CREATE INDEX IF NOT EXISTS text_consent_log_user_idx  ON public.text_consent_log (user_id, created_at DESC);

ALTER TABLE public.text_consent_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS text_consent_log_select ON public.text_consent_log;
CREATE POLICY text_consent_log_select ON public.text_consent_log FOR SELECT
  USING ((SELECT auth.role()) = 'service_role' OR (SELECT auth.uid()) = user_id OR (SELECT public.is_sns_admin()));
DROP POLICY IF EXISTS text_consent_log_insert ON public.text_consent_log;
CREATE POLICY text_consent_log_insert ON public.text_consent_log FOR INSERT
  WITH CHECK ((SELECT auth.role()) = 'service_role');
REVOKE ALL ON public.text_consent_log FROM anon, public;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.text_consent_log FROM authenticated;
GRANT SELECT ON public.text_consent_log TO authenticated;

-- E.164 for US numbers as the site stores them ("+1XXXXXXXXXX", "(555) 555-5555", "555-555-5555", ...)
CREATE OR REPLACE FUNCTION public.us_e164(p text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN d ~ '^1[2-9][0-9]{9}$' THEN '+' || d
    WHEN d ~ '^[2-9][0-9]{9}$'  THEN '+1' || d
    ELSE NULL END
  FROM (SELECT regexp_replace(coalesce(p, ''), '\D', '', 'g') AS d) x
$$;

-- Latest consent decision per number, from both sources.
CREATE OR REPLACE VIEW public.v_sms_consent AS
SELECT DISTINCT ON (phone_e164) phone_e164, consent, decided_at, consent_version, source, user_id, email
  FROM (
    SELECT public.us_e164(i.phone) AS phone_e164, true AS consent, i.sms_consent_at AS decided_at,
           i.sms_consent_version AS consent_version, 'inquiry'::text AS source, NULL::uuid AS user_id,
           lower(i.email) AS email, 0::bigint AS tiebreak
      FROM public.inquiries i
     WHERE i.sms_consent AND i.phone_verified AND public.us_e164(i.phone) IS NOT NULL
    UNION ALL
    SELECT c.phone_e164, c.consent, c.created_at, c.consent_version, c.source, c.user_id, lower(c.email), c.id
      FROM public.text_consent_log c
  ) s
 WHERE current_user IN ('postgres','service_role','saku_texts') OR public.is_sns_admin()
 ORDER BY phone_e164, decided_at DESC, tiebreak DESC;

-- Inquiry phones for auto-link SUGGESTIONS only (Brandon confirms every link). No email proof exists yet.
CREATE OR REPLACE VIEW public.v_inquiry_phone AS
SELECT i.id AS inquiry_id, public.us_e164(i.phone) AS phone_e164, i.phone_verified, lower(i.email) AS email,
       false AS email_verified, i.created_at
  FROM public.inquiries i
 WHERE public.us_e164(i.phone) IS NOT NULL
   AND (current_user IN ('postgres','service_role','saku_texts') OR public.is_sns_admin());

REVOKE ALL ON public.v_sms_consent, public.v_inquiry_phone FROM anon, public;
GRANT SELECT ON public.v_sms_consent, public.v_inquiry_phone TO authenticated;   -- admins only (WHERE above)

COMMIT;
