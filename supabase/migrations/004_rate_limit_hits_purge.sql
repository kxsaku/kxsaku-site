-- 004_rate_limit_hits_purge.sql (2026-12-19)
-- rate_limit_hits rows were only deleted when the SAME key was checked again, so one-off
-- visitors ("<fn>:<ip>") left rows behind forever. This DB has no pg_cron, so
-- check_rate_limit now also does a cheap global purge on ~1% of calls.
-- The longest window any caller uses is 10 min (contact-email send grace), so dropping
-- rows older than 1 day never changes a limiter decision.
-- Applied live on supabase-vm 2026-12-19; previous definition is in 003_rate_limit_hits.sql.

CREATE OR REPLACE FUNCTION public.check_rate_limit(p_key text, p_window_seconds integer, p_max integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_count int;
BEGIN
  -- Global housekeeping (no pg_cron): about 1 in 100 calls drops rows older than 1 day.
  IF random() < 0.01 THEN
    DELETE FROM public.rate_limit_hits WHERE created_at < now() - interval '1 day';
  END IF;

  DELETE FROM public.rate_limit_hits
   WHERE key = p_key AND created_at < now() - make_interval(secs => p_window_seconds);
  SELECT count(*) INTO v_count
    FROM public.rate_limit_hits
   WHERE key = p_key AND created_at >= now() - make_interval(secs => p_window_seconds);
  IF v_count >= p_max THEN RETURN false; END IF;
  INSERT INTO public.rate_limit_hits (key) VALUES (p_key);
  RETURN true;
END;
$function$;

-- CREATE OR REPLACE keeps the existing grants; restated so the file is self-contained.
REVOKE ALL ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) TO service_role;

-- One-time catch-up of anything already older than 1 day.
DELETE FROM public.rate_limit_hits WHERE created_at < now() - interval '1 day';
