-- 009_sms_view_fn_grants.sql (2026-12-20, applied live the same night as 005-008)
-- The views from 005/006 gate rows with public.is_sns_admin() and use public.us_e164(). Function EXECUTE is
-- checked as the CALLER, and live PUBLIC has no EXECUTE on is_sns_admin, so saku_texts got
-- "permission denied for function is_sns_admin". is_sns_admin() just returns false for these roles.
-- Run as supabase_admin.
GRANT EXECUTE ON FUNCTION public.is_sns_admin() TO saku_texts, saku_texts_purge;
GRANT EXECUTE ON FUNCTION public.us_e164(text) TO saku_texts, saku_texts_purge, authenticated;
