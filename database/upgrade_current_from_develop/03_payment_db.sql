-- Connect to the PaymentAPI database (normally payment_db).
-- Baseline: origin/develop 55e57b5, fetched 2026-11-29.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SET LOCAL search_path = public, pg_catalog;
DO $$ BEGIN
    IF to_regclass('public.payment_refunds') IS NULL THEN
        RAISE EXCEPTION 'Wrong database or missing baseline: payment_refunds is required.';
    END IF;
END $$;

-- Separate the caller's operation identity from the gateway result reference.
ALTER TABLE public.payment_refunds ADD COLUMN IF NOT EXISTS operation_key varchar(100);
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM public.payment_refunds
               WHERE operation_key IS NOT NULL GROUP BY operation_key HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'Duplicate operation_key values exist. Reconcile them before creating the unique index; no rows were deleted.';
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_refunds_operation_key
    ON public.payment_refunds(operation_key);
COMMIT;
