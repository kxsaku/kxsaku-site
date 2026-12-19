-- 003_rate_limit_hits.sql
-- Captures the LIVE rate-limit storage used by supabase/functions/_shared/rate-limit-db.ts
-- (dumped from the production DB on 2026-12-19). This supersedes 002_rate_limits_table.sql:
-- no function uses public.rate_limit_entries.
-- Without this table + function every edge-function limiter fails OPEN, and contact-email
-- (failClosed) always answers 429.

CREATE TABLE IF NOT EXISTS public.rate_limit_hits (
    id bigserial PRIMARY KEY,
    key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_hits_key_time
    ON public.rate_limit_hits USING btree (key, created_at DESC);

ALTER TABLE public.rate_limit_hits ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'rate_limit_hits' AND policyname = 'service role only'
  ) THEN
    CREATE POLICY "service role only" ON public.rate_limit_hits
      TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;

REVOKE ALL ON TABLE public.rate_limit_hits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.rate_limit_hits TO service_role;
GRANT ALL ON SEQUENCE public.rate_limit_hits_id_seq TO service_role;

-- Count + record a hit for p_key; false when p_max hits already exist inside the window.
CREATE OR REPLACE FUNCTION public.check_rate_limit(p_key text, p_window_seconds integer, p_max integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_count int;
BEGIN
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

REVOKE ALL ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) TO service_role;

-- NOTE (open): rows for keys that never return are only removed when the same key is checked again.
-- No pg_cron on this DB; add a periodic purge such as:
--   DELETE FROM public.rate_limit_hits WHERE created_at < now() - interval '1 day';
