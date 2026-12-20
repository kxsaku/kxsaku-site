-- 008: portal opt-out source for sms_suppression + private MMS bucket (owner: saku-texts; applied by the kxsaku chat)
-- APPLIED LIVE 2026-12-20 as supabase_admin.
-- RUN AS supabase_admin (not postgres): storage.objects/buckets belong to supabase_storage_admin and
-- postgres is not a superuser on this DB, so CREATE POLICY there fails as postgres.
-- storage-api (v1.44.2) connects as supabase_storage_admin and SETs the JWT role; it reaches saku_texts*
-- through authenticator (granted in 007).
BEGIN;
ALTER TABLE public.sms_suppression DROP CONSTRAINT IF EXISTS sms_suppression_source_check;
ALTER TABLE public.sms_suppression ADD CONSTRAINT sms_suppression_source_check
  CHECK (source IN ('keyword','free_text','brandon','deletion','carrier','portal'));

-- Private bucket for MMS media. Path layout: <thread_id>/<message_id>/<n>.<ext>  (ext in jpg|png|gif|heic)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('sms-media', 'sms-media', false, 5242880, ARRAY['image/jpeg','image/png','image/gif','image/heic'])
ON CONFLICT (id) DO NOTHING;

GRANT USAGE ON SCHEMA storage TO saku_texts;
GRANT SELECT, INSERT ON storage.objects TO saku_texts;
CREATE POLICY sms_media_service_rw ON storage.objects TO saku_texts
  USING (bucket_id = 'sms-media') WITH CHECK (bucket_id = 'sms-media');
CREATE POLICY sms_media_admin_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'sms-media' AND (SELECT public.is_sns_admin()));
-- purge job removes media with the thread
GRANT USAGE ON SCHEMA storage TO saku_texts_purge;
GRANT SELECT, DELETE ON storage.objects TO saku_texts_purge;
CREATE POLICY sms_media_purge ON storage.objects TO saku_texts_purge USING (bucket_id = 'sms-media');
-- bucket row visible to the roles that use it (storage-api looks the bucket up under the caller's role)
GRANT SELECT ON storage.buckets TO saku_texts, saku_texts_purge;
CREATE POLICY sms_media_bucket_read ON storage.buckets FOR SELECT TO saku_texts, saku_texts_purge
  USING (id = 'sms-media');
CREATE POLICY sms_media_bucket_admin ON storage.buckets FOR SELECT TO authenticated
  USING (id = 'sms-media' AND (SELECT public.is_sns_admin()));
COMMIT;
