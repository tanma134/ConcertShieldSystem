-- Connect to the shared TicketAPI/CheckinAPI database (normally ticket_db).
-- Baseline: origin/develop 55e57b5, fetched 2026-11-29.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SET LOCAL search_path = public, pg_catalog;
DO $$ BEGIN
    IF to_regclass('public.orders') IS NULL OR to_regclass('public.tickets') IS NULL
       OR to_regclass('public.ticket_return_requests') IS NULL THEN
        RAISE EXCEPTION 'Wrong database or missing baseline: orders, tickets and ticket_return_requests are required.';
    END IF;
END $$;

-- Newly persisted fields in the current branch.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS refund_policy_json jsonb;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS refund_state varchar(30) NOT NULL DEFAULT 'None';
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS proof_url text;
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS execution_mode varchar(30) NOT NULL DEFAULT 'Manual';
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS payout_claimed_by integer;
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS payout_claimed_at timestamptz;

-- Present in develop's mapping, but older databases can still miss this column.
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS bank_verification_json jsonb;
DO $$
DECLARE actual_type text;
BEGIN
    SELECT udt_name INTO actual_type FROM information_schema.columns
    WHERE table_schema='public' AND table_name='ticket_return_requests' AND column_name='bank_verification_json';
    IF actual_type IN ('text','varchar','bpchar','json') THEN
        -- Preserve valid JSON; fail and roll back rather than discard invalid evidence.
        ALTER TABLE public.ticket_return_requests ALTER COLUMN bank_verification_json TYPE jsonb
            USING NULLIF(btrim(bank_verification_json::text),'')::jsonb;
    ELSIF actual_type <> 'jsonb' THEN
        RAISE EXCEPTION 'Unsupported bank_verification_json type: %', actual_type;
    END IF;
END $$;

-- Compatibility with old manual-refund and check-in databases.
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS bank_account_name varchar(100);
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS bank_account_number varchar(30);
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS bank_name varchar(100);
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS manual_refund_reference varchar(100);
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS manual_refund_processed_by integer;
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS manual_refund_processed_at timestamptz;
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS refunded_at timestamptz;
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS refund_reference varchar(100);
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS refund_error varchar(500);
ALTER TABLE public.ticket_return_requests ALTER COLUMN status TYPE varchar(40);
ALTER TABLE public.ticket_return_requests DROP CONSTRAINT IF EXISTS ck_ticket_return_requests_status;
ALTER TABLE public.ticket_return_requests ADD CONSTRAINT ck_ticket_return_requests_status
    CHECK (status IN ('Pending','Approved','ApprovedPendingManualRefund','Rejected','Cancelled',
                     'Refunded','RefundFailed','RefundProcessing','RefundInfoRequired'));
CREATE UNIQUE INDEX IF NOT EXISTS uq_ticket_return_requests_open
    ON public.ticket_return_requests(ticket_id) WHERE status='Pending';
CREATE INDEX IF NOT EXISTS ix_ticket_return_requests_requester
    ON public.ticket_return_requests(requester_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS ix_ticket_return_requests_event
    ON public.ticket_return_requests(event_id,status);

ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS last_exit_at timestamptz;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS checked_in_gate varchar(100);
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS is_inside boolean NOT NULL DEFAULT false;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS re_entry_count integer NOT NULL DEFAULT 0;

-- Already used by develop, but the original 009 migration disallowed Cancel.
DO $$ BEGIN
    IF to_regclass('public.applied_event_changes') IS NULL THEN
        RAISE EXCEPTION 'Missing event-change baseline: apply TicketAPI/Database/009_ticket_event_changes.sql first.';
    END IF;
END $$;
ALTER TABLE public.applied_event_changes DROP CONSTRAINT IF EXISTS applied_event_changes_type_check;
ALTER TABLE public.applied_event_changes ADD CONSTRAINT applied_event_changes_type_check
    CHECK (type IN ('Postpone','Reschedule','Cancel'));

-- Existing admin ticket features require these tables, omitted by develop's base SQL.
CREATE TABLE IF NOT EXISTS public.ticket_reconciliations (
    reconciliation_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id integer NOT NULL,
    event_title varchar(255) NOT NULL,
    admin_id integer NOT NULL,
    admin_name varchar(100) NOT NULL,
    total_tickets_revoked integer NOT NULL DEFAULT 0,
    reason_type varchar(50) NOT NULL,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    refund_status varchar(50) NOT NULL DEFAULT 'QUEUED'
);
CREATE TABLE IF NOT EXISTS public.ticket_revocations (
    revocation_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ticket_code varchar(100) NOT NULL,
    event_id integer NOT NULL,
    event_title varchar(255) NOT NULL,
    revoked_by_admin_id integer NOT NULL,
    revoked_by_name varchar(100) NOT NULL,
    revoked_at timestamptz NOT NULL DEFAULT now(),
    reason_type varchar(50) NOT NULL,
    reason_note text,
    reconciliation_id integer REFERENCES public.ticket_reconciliations(reconciliation_id),
    is_bulk boolean NOT NULL DEFAULT false,
    refund_queued boolean NOT NULL DEFAULT true,
    notification_sent boolean NOT NULL DEFAULT true,
    seat_or_zone varchar(100),
    customer_name varchar(100)
);
CREATE TABLE IF NOT EXISTS public.ticket_reissues (
    reissue_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    old_ticket_code varchar(100) NOT NULL,
    new_ticket_code varchar(100) NOT NULL,
    event_id integer NOT NULL,
    event_title varchar(255) NOT NULL,
    reissued_by_admin_id integer NOT NULL,
    reissued_by_name varchar(100) NOT NULL,
    reissued_at timestamptz NOT NULL DEFAULT now(),
    reason varchar(255) NOT NULL,
    customer_name varchar(100) NOT NULL,
    customer_email varchar(100) NOT NULL,
    seat_or_zone varchar(100),
    dynamic_qr_status varchar(50) DEFAULT 'ACTIVE'
);
CREATE INDEX IF NOT EXISTS ix_ticket_reconciliations_event ON public.ticket_reconciliations(event_id);
CREATE INDEX IF NOT EXISTS ix_ticket_revocations_event ON public.ticket_revocations(event_id);
CREATE INDEX IF NOT EXISTS ix_ticket_revocations_reconciliation ON public.ticket_revocations(reconciliation_id);
CREATE INDEX IF NOT EXISTS ix_ticket_reissues_event ON public.ticket_reissues(event_id);

-- CheckinAPI uses ticket_db, not database/checkin_db.sql's separate legacy schema.
CREATE TABLE IF NOT EXISTS public.checkin_logs (
    log_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ticket_code varchar(100) NOT NULL,
    customer_name varchar(100) NOT NULL,
    zone_name varchar(100) NOT NULL,
    gate_id varchar(50) NOT NULL,
    gate_name varchar(100) NOT NULL,
    scan_method varchar(50) NOT NULL,
    status varchar(50) NOT NULL,
    staff_user_id integer NOT NULL,
    event_id integer NOT NULL,
    scanned_at timestamptz NOT NULL DEFAULT now(),
    scan_time timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_checkin_logs_event_scanned ON public.checkin_logs(event_id,scanned_at DESC);

DO $$ BEGIN
    IF to_regclass('public.offline_sync_conflicts') IS NOT NULL AND (
        NOT EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema='public' AND table_name='offline_sync_conflicts'
              AND column_name='conflict_id' AND udt_name IN ('varchar','text'))
        OR NOT EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema='public' AND table_name='offline_sync_conflicts' AND column_name='earlier_scanned_at')
    ) THEN
        RAISE EXCEPTION 'offline_sync_conflicts has the incompatible legacy schema (integer ID/ticket_id/device_id). Do not drop its data. A dedicated data migration is required.';
    END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.offline_sync_conflicts (
    conflict_id varchar(100) PRIMARY KEY,
    event_id integer NOT NULL,
    ticket_code varchar(100) NOT NULL,
    attendee_name varchar(100),
    zone_name varchar(100),
    seat_number varchar(100),
    earlier_scanned_at timestamptz NOT NULL,
    earlier_gate_id varchar(50),
    earlier_gate_name varchar(100),
    earlier_staff_name varchar(100),
    earlier_method varchar(50),
    duplicate_scanned_at timestamptz NOT NULL,
    duplicate_gate_id varchar(50),
    duplicate_gate_name varchar(100),
    duplicate_staff_name varchar(100),
    duplicate_method varchar(50),
    status varchar(50) NOT NULL DEFAULT 'PENDING_REVIEW',
    resolution_action varchar(50),
    resolution_notes text,
    resolved_by_user_id integer,
    resolved_by_name varchar(100),
    resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS ix_offline_sync_conflicts_event_status ON public.offline_sync_conflicts(event_id,status);
COMMIT;
