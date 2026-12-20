-- 007_sms_core.sql - Saku Texts core tables (owner: saku-texts service; reviewed/applied by the kxsaku chat)
-- APPLIED LIVE 2026-12-20 as supabase_admin (inquiries and most public tables belong to supabase_admin; running as postgres fails with "must be owner of table inquiries").
-- Plan: ~/texting-assistant/PLAN.md sections 3.7, 13.H, 14.1, 15, 17.
-- Access model:
--   * role saku_texts  = the saku-texts service (PostgREST JWT with role claim). INSERT/SELECT on sms_*,
--     UPDATE only on named state columns, NO DELETE anywhere, read-only on the consent/billing/inquiry views.
--   * role saku_texts_purge = deletion/retention job only (DELETE on sms_* except sms_suppression).
--   * admins (public.is_sns_admin()) via the portal: SELECT everything, INSERT outbox rows (origin='portal'),
--     link/unlink contacts, PAUSE threads (never un-pause / change autonomy: Face ID app only, via saku-texts).
-- Bodies are stored as plain text (RLS admin + service only) and sms_messages is NOT in the realtime
-- publication; the portal subscribes to sms_events (ids only) and refetches.

BEGIN;

-- ---------- roles ----------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'saku_texts') THEN
    CREATE ROLE saku_texts NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'saku_texts_purge') THEN
    CREATE ROLE saku_texts_purge NOLOGIN NOINHERIT;
  END IF;
END $$;
GRANT saku_texts TO authenticator;        -- lets PostgREST SET ROLE from the JWT role claim
GRANT saku_texts_purge TO authenticator;
GRANT USAGE ON SCHEMA public TO saku_texts, saku_texts_purge;

-- ---------- tables ----------
CREATE TABLE public.sms_contacts (
  id               bigserial PRIMARY KEY,
  e164             text NOT NULL UNIQUE CHECK (e164 ~ '^\+[1-9][0-9]{7,14}$'),
  display_name     text CHECK (display_name IS NULL OR length(display_name) <= 80),
  carddav_uid      text,
  client_user_id   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  default_channel  text NOT NULL DEFAULT 'twilio' CHECK (default_channel IN ('twilio','mac')),
  tz               text NOT NULL DEFAULT 'America/Los_Angeles',
  language         text NOT NULL DEFAULT 'en' CHECK (language IN ('en','es')),
  is_business      boolean NOT NULL DEFAULT true,
  disclosed_at     timestamptz,                -- D23: AI disclosure sent in an autonomous conversation
  approved_at      timestamptz,                -- Brandon approved texting this contact (new-recipient rule)
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.sms_tasks (
  id               bigserial PRIMARY KEY,
  thread_id        bigint NOT NULL,             -- FK added after sms_threads
  version          integer NOT NULL DEFAULT 1,
  goal             text NOT NULL CHECK (length(goal) <= 1000),
  service          text,
  start_price      numeric(10,2),
  floor_price      numeric(10,2),               -- never sent to the worker; guard-only
  max_concessions  integer NOT NULL DEFAULT 3,
  deadline         timestamptz,
  report_condition text,
  status           text NOT NULL DEFAULT 'pending_confirm'
                   CHECK (status IN ('pending_confirm','active','done','stopped','expired')),
  outcome          text,
  issuer_channel   text NOT NULL CHECK (issuer_channel IN ('app_faceid','portal','claude_session','duet','system')),
  cited_text       text,                        -- Brandon's own words that created it
  confirmed_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (floor_price IS NULL OR start_price IS NULL OR floor_price <= start_price)
);

CREATE TABLE public.sms_threads (
  id                      bigserial PRIMARY KEY,
  contact_id              bigint NOT NULL REFERENCES public.sms_contacts(id),
  channel                 text NOT NULL CHECK (channel IN ('twilio','mac')),
  autonomy                text NOT NULL DEFAULT 'draft' CHECK (autonomy IN ('draft','routine','task')),
  paused                  boolean NOT NULL DEFAULT false,
  takeover_at             timestamptz,          -- Brandon sent from elsewhere -> autonomy paused
  active_task_id          bigint REFERENCES public.sms_tasks(id),
  link_suggested_user_id  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  last_message_at         timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contact_id, channel)
);
ALTER TABLE public.sms_tasks
  ADD CONSTRAINT sms_tasks_thread_fk FOREIGN KEY (thread_id) REFERENCES public.sms_threads(id);

CREATE TABLE public.sms_messages (
  id               bigserial PRIMARY KEY,
  thread_id        bigint NOT NULL REFERENCES public.sms_threads(id),
  direction        text NOT NULL CHECK (direction IN ('in','out')),
  body             text NOT NULL CHECK (length(body) <= 1600),
  media            jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{storage_path, content_type, bytes}]
  status           text NOT NULL CHECK (status IN
                   ('queued','draft','approved','sending','sent','delivered','failed',
                    'received','blocked','canceled','expired')),
  origin           text NOT NULL CHECK (origin IN ('inbound','worker','app','portal','claude_session','system')),
  provider         text CHECK (provider IN ('twilio','bluebubbles')),
  provider_sid     text UNIQUE,
  temp_guid        text UNIQUE,
  idempotency_key  text UNIQUE,
  created_by       uuid DEFAULT auth.uid(),
  draft_expires_at timestamptz,
  approved_at      timestamptz,
  approved_via     text CHECK (approved_via IN ('app_faceid','ntfy','portal')),
  guard            jsonb,                        -- guard decision summary (no secrets)
  error            text,
  caller_id_unverified boolean NOT NULL DEFAULT false,  -- voicemail transcripts
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sms_messages_thread_created ON public.sms_messages (thread_id, created_at DESC);
CREATE INDEX sms_messages_queued ON public.sms_messages (status) WHERE status IN ('queued','approved');

CREATE TABLE public.sms_scheduled (
  id            bigserial PRIMARY KEY,
  thread_id     bigint NOT NULL REFERENCES public.sms_threads(id),
  kind          text NOT NULL CHECK (kind IN ('reminder_appointment','reminder_invoice','follow_up','custom')),
  send_at       timestamptz NOT NULL,
  valid_until   timestamptz NOT NULL,
  condition     jsonb NOT NULL DEFAULT '{}'::jsonb,  -- e.g. {"invoice_outstanding": true}
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','skipped','expired','canceled')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until > send_at)
);

CREATE TABLE public.sms_suppression (            -- never purged (TCPA); hashed numbers only
  e164_sha256   text PRIMARY KEY CHECK (e164_sha256 ~ '^[0-9a-f]{64}$'),
  opted_out_at  timestamptz NOT NULL DEFAULT now(),
  source        text NOT NULL CHECK (source IN ('keyword','free_text','brandon','deletion','carrier')),
  cleared_at    timestamptz,                     -- set on START re-opt-in; active = cleared_at IS NULL OR opted_out_at > cleared_at
  clear_source  text CHECK (clear_source IS NULL OR clear_source IN ('keyword_start','written_consent'))
);

CREATE TABLE public.sms_consent_log (            -- minimal evidence, kept 4 years, no bodies
  id            bigserial PRIMARY KEY,
  e164_sha256   text NOT NULL,
  event         text NOT NULL CHECK (event IN ('opt_in','opt_out','re_opt_in')),
  source        text NOT NULL,
  text_version  text,
  at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.sms_audit (                   -- append-only
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  actor       text NOT NULL,                     -- 'service','worker','admin:<uid>','app','ntfy','duet'
  action      text NOT NULL,
  thread_id   bigint,
  message_id  bigint,
  detail      jsonb NOT NULL DEFAULT '{}'::jsonb -- ids, hashes, guard codes; never bodies
);

CREATE TABLE public.sms_events (                  -- realtime ping table: ids only
  id          bigserial PRIMARY KEY,
  thread_id   bigint NOT NULL,
  kind        text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);

-- ---------- guards / triggers ----------
CREATE OR REPLACE FUNCTION public.sms_touch_updated() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE TRIGGER sms_contacts_touch BEFORE UPDATE ON public.sms_contacts
  FOR EACH ROW EXECUTE FUNCTION public.sms_touch_updated();

-- Portal outbox inserts: admin only, existing thread only, forced to queued/portal, stamped created_by.
CREATE OR REPLACE FUNCTION public.sms_messages_portal_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF current_user IN ('saku_texts','postgres','supabase_admin','service_role') THEN
    RETURN NEW;
  END IF;
  IF NOT public.is_sns_admin() THEN
    RAISE EXCEPTION 'sms: admin only';
  END IF;
  NEW.origin := 'portal';
  NEW.direction := 'out';
  NEW.status := 'queued';
  NEW.created_by := auth.uid();
  NEW.provider := NULL; NEW.provider_sid := NULL; NEW.temp_guid := NULL;
  NEW.approved_at := NULL; NEW.approved_via := NULL; NEW.guard := NULL;
  IF NOT EXISTS (SELECT 1 FROM public.sms_threads t WHERE t.id = NEW.thread_id) THEN
    RAISE EXCEPTION 'sms: unknown thread';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sms_messages_portal_insert BEFORE INSERT ON public.sms_messages
  FOR EACH ROW EXECUTE FUNCTION public.sms_messages_portal_insert();

-- Admins (portal) may only PAUSE a thread, never un-pause or change autonomy/task.
CREATE OR REPLACE FUNCTION public.sms_threads_admin_update() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF current_user IN ('saku_texts','postgres','supabase_admin','service_role') THEN
    RETURN NEW;
  END IF;
  IF NEW.autonomy IS DISTINCT FROM OLD.autonomy
     OR NEW.active_task_id IS DISTINCT FROM OLD.active_task_id
     OR NEW.channel IS DISTINCT FROM OLD.channel
     OR NEW.contact_id IS DISTINCT FROM OLD.contact_id
     OR (OLD.paused AND NOT NEW.paused) THEN
    RAISE EXCEPTION 'sms: use the Face ID Texts app for this change';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sms_threads_admin_update BEFORE UPDATE ON public.sms_threads
  FOR EACH ROW EXECUTE FUNCTION public.sms_threads_admin_update();

-- Every insert/update on messages/threads drops an id-only event for realtime subscribers.
CREATE OR REPLACE FUNCTION public.sms_emit_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'sms_threads' THEN
    INSERT INTO public.sms_events(thread_id, kind) VALUES (NEW.id, 'sms_threads:' || lower(TG_OP));
  ELSE
    INSERT INTO public.sms_events(thread_id, kind) VALUES (NEW.thread_id, TG_TABLE_NAME || ':' || lower(TG_OP));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sms_messages_event AFTER INSERT OR UPDATE ON public.sms_messages
  FOR EACH ROW EXECUTE FUNCTION public.sms_emit_event();
CREATE TRIGGER sms_threads_event AFTER UPDATE ON public.sms_threads
  FOR EACH ROW EXECUTE FUNCTION public.sms_emit_event();

-- sms_audit is append-only for everyone (no UPDATE/DELETE grants; also block via trigger for owners).
CREATE OR REPLACE FUNCTION public.sms_audit_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'sms_audit is append-only'; END $$;
CREATE TRIGGER sms_audit_no_update BEFORE UPDATE OR DELETE ON public.sms_audit
  FOR EACH ROW EXECUTE FUNCTION public.sms_audit_immutable();

-- ---------- RLS ----------
ALTER TABLE public.sms_contacts    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_threads     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_tasks       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_messages    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_scheduled   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_suppression ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_consent_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_audit       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_events      ENABLE ROW LEVEL SECURITY;

-- service + purge roles: all rows (privileges limited by GRANTs below)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sms_contacts','sms_threads','sms_tasks','sms_messages','sms_scheduled',
                           'sms_suppression','sms_consent_log','sms_audit','sms_events'] LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I TO saku_texts USING (true) WITH CHECK (true)',
                   t || '_service', t);
    EXECUTE format('CREATE POLICY %I ON public.%I TO saku_texts_purge USING (true)',
                   t || '_purge', t);
  END LOOP;
END $$;

-- admins (authenticated + is_sns_admin)
CREATE POLICY sms_contacts_admin_sel  ON public.sms_contacts  FOR SELECT TO authenticated USING ((SELECT public.is_sns_admin()));
CREATE POLICY sms_contacts_admin_upd  ON public.sms_contacts  FOR UPDATE TO authenticated USING ((SELECT public.is_sns_admin())) WITH CHECK ((SELECT public.is_sns_admin()));
CREATE POLICY sms_threads_admin_sel   ON public.sms_threads   FOR SELECT TO authenticated USING ((SELECT public.is_sns_admin()));
CREATE POLICY sms_threads_admin_upd   ON public.sms_threads   FOR UPDATE TO authenticated USING ((SELECT public.is_sns_admin())) WITH CHECK ((SELECT public.is_sns_admin()));
CREATE POLICY sms_tasks_admin_sel     ON public.sms_tasks     FOR SELECT TO authenticated USING ((SELECT public.is_sns_admin()));
CREATE POLICY sms_messages_admin_sel  ON public.sms_messages  FOR SELECT TO authenticated USING ((SELECT public.is_sns_admin()));
CREATE POLICY sms_messages_admin_ins  ON public.sms_messages  FOR INSERT TO authenticated WITH CHECK ((SELECT public.is_sns_admin()));
CREATE POLICY sms_scheduled_admin_sel ON public.sms_scheduled FOR SELECT TO authenticated USING ((SELECT public.is_sns_admin()));
CREATE POLICY sms_audit_admin_sel     ON public.sms_audit     FOR SELECT TO authenticated USING ((SELECT public.is_sns_admin()));
CREATE POLICY sms_events_admin_sel    ON public.sms_events    FOR SELECT TO authenticated USING ((SELECT public.is_sns_admin()));

-- ---------- GRANTs ----------
REVOKE ALL ON public.sms_contacts, public.sms_threads, public.sms_tasks, public.sms_messages,
              public.sms_scheduled, public.sms_suppression, public.sms_consent_log, public.sms_audit,
              public.sms_events FROM anon, authenticated, public;

-- service
GRANT SELECT, INSERT ON public.sms_contacts, public.sms_threads, public.sms_tasks, public.sms_messages,
                        public.sms_scheduled, public.sms_suppression, public.sms_consent_log,
                        public.sms_audit, public.sms_events TO saku_texts;
GRANT UPDATE (display_name, carddav_uid, client_user_id, default_channel, tz, language, is_business,
              disclosed_at, approved_at) ON public.sms_contacts TO saku_texts;
GRANT UPDATE (autonomy, paused, takeover_at, active_task_id, link_suggested_user_id, last_message_at)
  ON public.sms_threads TO saku_texts;
GRANT UPDATE (version, status, outcome, confirmed_at, goal, service, start_price, floor_price,
              max_concessions, deadline, report_condition) ON public.sms_tasks TO saku_texts;
GRANT UPDATE (status, provider, provider_sid, temp_guid, approved_at, approved_via, guard, error, media)
  ON public.sms_messages TO saku_texts;
GRANT UPDATE (status) ON public.sms_scheduled TO saku_texts;
GRANT UPDATE (opted_out_at, source, cleared_at, clear_source) ON public.sms_suppression TO saku_texts;
GRANT USAGE ON SEQUENCE public.sms_contacts_id_seq, public.sms_threads_id_seq, public.sms_tasks_id_seq,
  public.sms_messages_id_seq, public.sms_scheduled_id_seq, public.sms_consent_log_id_seq,
  public.sms_audit_id_seq, public.sms_events_id_seq TO saku_texts;

-- purge job (never sms_suppression / sms_consent_log)
GRANT SELECT, DELETE ON public.sms_contacts, public.sms_threads, public.sms_tasks, public.sms_messages,
                        public.sms_scheduled, public.sms_events TO saku_texts_purge;
GRANT SELECT ON public.sms_audit TO saku_texts_purge;

-- portal admins
GRANT SELECT ON public.sms_contacts, public.sms_threads, public.sms_tasks, public.sms_messages,
                public.sms_scheduled, public.sms_audit, public.sms_events TO authenticated;
GRANT UPDATE (client_user_id, display_name) ON public.sms_contacts TO authenticated;
GRANT UPDATE (paused) ON public.sms_threads TO authenticated;
GRANT INSERT (thread_id, body, idempotency_key) ON public.sms_messages TO authenticated;
GRANT USAGE ON SEQUENCE public.sms_messages_id_seq TO authenticated;

-- Portal: open (or find) a thread with a client/number. Admin only; draft autonomy; Twilio channel.
-- The service still applies consent/suppression/quiet-hours before anything is sent.
CREATE OR REPLACE FUNCTION public.sms_portal_open_thread(p_e164 text, p_user_id uuid DEFAULT NULL,
                                                         p_display_name text DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c_id bigint; t_id bigint;
BEGIN
  IF NOT public.is_sns_admin() THEN RAISE EXCEPTION 'sms: admin only'; END IF;
  IF p_e164 !~ '^\+[1-9][0-9]{7,14}$' THEN RAISE EXCEPTION 'sms: bad number'; END IF;
  INSERT INTO public.sms_contacts(e164, client_user_id, display_name)
    VALUES (p_e164, p_user_id, left(p_display_name, 80))
    ON CONFLICT (e164) DO UPDATE SET client_user_id = COALESCE(public.sms_contacts.client_user_id, EXCLUDED.client_user_id)
    RETURNING id INTO c_id;
  INSERT INTO public.sms_threads(contact_id, channel) VALUES (c_id, 'twilio')
    ON CONFLICT (contact_id, channel) DO NOTHING;
  SELECT id INTO t_id FROM public.sms_threads WHERE contact_id = c_id AND channel = 'twilio';
  INSERT INTO public.sms_audit(actor, action, thread_id) VALUES ('admin:' || auth.uid(), 'portal_open_thread', t_id);
  RETURN t_id;
END $$;
REVOKE ALL ON FUNCTION public.sms_portal_open_thread(text, uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.sms_portal_open_thread(text, uuid, text) TO authenticated;

-- realtime: ids only
ALTER PUBLICATION supabase_realtime ADD TABLE public.sms_events;

-- views from 005/006 (kxsaku chat): read-only for the service (the role exists only from here on)
GRANT SELECT ON public.v_sms_consent, public.v_billing_flags, public.v_inquiry_phone TO saku_texts;

COMMIT;
