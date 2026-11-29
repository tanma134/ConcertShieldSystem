-- Connect to the EventAPI database before running this file (normally event_db).
-- Baseline: origin/develop 55e57b5, fetched 2026-11-29.
-- Additive upgrade only: no seed, data deletion, or identity reset.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SET LOCAL search_path = public, pg_catalog;

DO $$ BEGIN
    IF to_regclass('public.events') IS NULL OR to_regclass('public.ticket_types') IS NULL THEN
        RAISE EXCEPTION 'Wrong database or missing baseline: events and ticket_types are required.';
    END IF;
END $$;

-- New in the current working tree: durable idempotency for inventory release.
CREATE TABLE IF NOT EXISTS public.ticket_inventory_releases (
    release_key varchar(100) PRIMARY KEY,
    event_id integer NOT NULL,
    ticket_type_id integer NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0)
);

-- Compatibility repair for databases created using the earlier governance migration.
-- The code already accepts cancellation; these fields/constraints are not new branch features.
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS hold_timeout_minutes integer NOT NULL DEFAULT 10;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS re_entry_policy varchar(30) NOT NULL DEFAULT 'NoReEntry';
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS re_entry_duration_minutes integer;

-- Already mapped by develop, but absent from its database/event_db.sql baseline.
ALTER TABLE public.event_staff ADD COLUMN IF NOT EXISTS shift_date date;
ALTER TABLE public.event_staff ADD COLUMN IF NOT EXISTS shift_end_date date;
ALTER TABLE public.event_staff ADD COLUMN IF NOT EXISTS shift_start_time varchar(50);
ALTER TABLE public.event_staff ADD COLUMN IF NOT EXISTS shift_end_time varchar(50);
ALTER TABLE public.event_staff ADD COLUMN IF NOT EXISTS can_checkin boolean NOT NULL DEFAULT true;
ALTER TABLE public.event_staff ADD COLUMN IF NOT EXISTS can_manage_incidents boolean NOT NULL DEFAULT false;
ALTER TABLE public.event_staff ADD COLUMN IF NOT EXISTS can_manage_support_cases boolean NOT NULL DEFAULT false;
ALTER TABLE public.seats ADD COLUMN IF NOT EXISTS held_by_user_id integer;
ALTER TABLE public.seats ADD COLUMN IF NOT EXISTS hold_expires_at timestamptz;

DO $$ BEGIN
    IF to_regclass('public.event_change_requests') IS NULL THEN
        RAISE EXCEPTION 'Missing governance baseline: apply EventAPI/Migrations/008_event_governance.sql first.';
    END IF;
END $$;
ALTER TABLE public.event_change_requests ADD COLUMN IF NOT EXISTS evidence_url text;
ALTER TABLE public.event_change_requests DROP CONSTRAINT IF EXISTS event_change_requests_type_check;
ALTER TABLE public.event_change_requests ADD CONSTRAINT event_change_requests_type_check
    CHECK (type IN ('Postpone', 'Reschedule', 'Cancel'));
ALTER TABLE public.event_change_requests DROP CONSTRAINT IF EXISTS event_change_requests_check;
ALTER TABLE public.event_change_requests ADD CONSTRAINT event_change_requests_check
    CHECK (
        (type IN ('Postpone', 'Cancel') AND new_starts_at IS NULL AND new_ends_at IS NULL)
        OR (type = 'Reschedule' AND new_starts_at IS NOT NULL AND new_ends_at > new_starts_at)
    );
COMMIT;
