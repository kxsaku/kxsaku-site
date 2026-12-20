-- 005_billing_invoices.sql (2026-12-20)
-- APPLIED LIVE 2026-12-20 (as postgres).
-- One-time work invoices (assessment, fix & deploy, hourly IT help), tracked automatically.
-- Written by: admin-invoice-create / -mark-paid / -void / -sync and stripe-webhooks (service role).
-- Read by: admins (portal), the client (own rows), and saku-texts through v_billing_flags (grant in 007,
-- after the saku_texts role exists). Subscription invoices stay in billing_subscriptions.
-- Not applied yet: goes live at push time with the edge-function deploy.

BEGIN;

CREATE TABLE IF NOT EXISTS public.billing_invoices (
  id                 text PRIMARY KEY,                 -- Stripe invoice id (in_...)
  user_id            uuid REFERENCES auth.users(id) ON DELETE SET NULL,   -- null = not linked to a portal account
  stripe_customer_id text,
  customer_email     text,
  customer_name      text,
  number             text,                             -- Stripe invoice number once finalized
  description        text,
  currency           text NOT NULL DEFAULT 'usd',
  amount_due         integer NOT NULL DEFAULT 0,       -- cents
  amount_paid        integer NOT NULL DEFAULT 0,
  amount_remaining   integer NOT NULL DEFAULT 0,
  status             text NOT NULL CHECK (status IN ('open','paid','void','uncollectible')),
  paid_out_of_band   boolean NOT NULL DEFAULT false,
  payment_note       text,                             -- e.g. "cash", "zelle", "check 1042"
  due_date           timestamptz,
  hosted_invoice_url text,
  paid_at            timestamptz,
  voided_at          timestamptz,
  job_id             text,                             -- idempotency key of the "Bill job" action
  source             text NOT NULL DEFAULT 'stripe' CHECK (source IN ('portal','texts','stripe')),
  created_by         uuid,                             -- admin who billed it (portal)
  stripe_created_at  timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS billing_invoices_user_idx  ON public.billing_invoices (user_id);
CREATE INDEX IF NOT EXISTS billing_invoices_email_idx ON public.billing_invoices (lower(customer_email));
CREATE INDEX IF NOT EXISTS billing_invoices_open_idx  ON public.billing_invoices (status) WHERE status = 'open';
CREATE UNIQUE INDEX IF NOT EXISTS billing_invoices_job_idx ON public.billing_invoices (job_id) WHERE job_id IS NOT NULL;

ALTER TABLE public.billing_invoices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS billing_invoices_select ON public.billing_invoices;
CREATE POLICY billing_invoices_select ON public.billing_invoices FOR SELECT
  USING ((SELECT auth.role()) = 'service_role' OR (SELECT auth.uid()) = user_id OR (SELECT public.is_sns_admin()));
DROP POLICY IF EXISTS billing_invoices_write ON public.billing_invoices;
CREATE POLICY billing_invoices_write ON public.billing_invoices FOR ALL
  USING ((SELECT auth.role()) = 'service_role') WITH CHECK ((SELECT auth.role()) = 'service_role');

REVOKE ALL ON public.billing_invoices FROM anon, public;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.billing_invoices FROM authenticated;
GRANT SELECT ON public.billing_invoices TO authenticated;

-- Outstanding money per portal account (and per email for invoices not linked to an account).
-- Rows are visible only to the service, saku-texts and admins (checked inside the view, because a view
-- runs with its owner's rights). Subscription state comes from billing_subscriptions.
CREATE OR REPLACE VIEW public.v_billing_flags AS
WITH inv AS (
  SELECT user_id, lower(customer_email) AS email,
         count(*) FILTER (WHERE status = 'open' AND amount_remaining > 0)            AS open_count,
         coalesce(sum(amount_remaining) FILTER (WHERE status = 'open'), 0)          AS amount_outstanding_cents,
         min(due_date) FILTER (WHERE status = 'open' AND amount_remaining > 0)       AS oldest_due,
         bool_or(status = 'open' AND amount_remaining > 0 AND due_date < now())      AS overdue
    FROM public.billing_invoices
   GROUP BY user_id, lower(customer_email)
)
SELECT coalesce(inv.user_id, bs.user_id)                                        AS user_id,
       coalesce(inv.email, lower(bs.email))                                       AS email,
       (coalesce(inv.open_count, 0) > 0)                                          AS invoice_outstanding,
       coalesce(inv.amount_outstanding_cents, 0)                                  AS amount_outstanding_cents,
       inv.oldest_due,
       coalesce(inv.overdue, false)                                               AS invoice_overdue,
       bs.status                                                                  AS subscription_status,
       coalesce(bs.status IN ('past_due','unpaid') OR bs.last_payment_status = 'failed', false) AS subscription_past_due
  FROM inv
  FULL OUTER JOIN public.billing_subscriptions bs ON bs.user_id = inv.user_id
 WHERE current_user IN ('postgres','service_role','saku_texts') OR public.is_sns_admin();

REVOKE ALL ON public.v_billing_flags FROM anon, public;
GRANT SELECT ON public.v_billing_flags TO authenticated;   -- admins only, enforced in the WHERE above

COMMIT;
