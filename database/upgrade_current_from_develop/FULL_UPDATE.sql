-- ConcertShield: complete upgrade from develop 55e57b5 to the current working tree.
-- Run this combined file with psql. For pgAdmin use 01/02/03 separately on their databases.
-- Each database has its own transaction. No application data is deleted.
\set ON_ERROR_STOP on

-- ==================== event_db ====================
\connect event_db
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

-- Read-only verification of mapped columns for event_db.
-- EventAPI's unused legacy reviews mapping is intentionally excluded.
-- xmin is checked against pg_attribute because it is a PostgreSQL system column.
DO $$
DECLARE missing_columns text;
BEGIN
    WITH expected(table_name,column_name) AS (VALUES
        ('event_change_requests','id'),
        ('event_change_requests','event_id'),
        ('event_change_requests','event_version'),
        ('event_change_requests','evidence_url'),
        ('event_change_requests','new_ends_at'),
        ('event_change_requests','new_starts_at'),
        ('event_change_requests','old_ends_at'),
        ('event_change_requests','old_starts_at'),
        ('event_change_requests','old_status'),
        ('event_change_requests','processing_status'),
        ('event_change_requests','reason'),
        ('event_change_requests','review_notes'),
        ('event_change_requests','reviewed_at'),
        ('event_change_requests','reviewed_by'),
        ('event_change_requests','status'),
        ('event_change_requests','submitted_at'),
        ('event_change_requests','submitted_by'),
        ('event_change_requests','type'),
        ('event_compliance_documents','id'),
        ('event_compliance_documents','content_type'),
        ('event_compliance_documents','document_type'),
        ('event_compliance_documents','event_id'),
        ('event_compliance_documents','file_name'),
        ('event_compliance_documents','public_id'),
        ('event_compliance_documents','resource_type'),
        ('event_compliance_documents','secure_url'),
        ('event_compliance_documents','size'),
        ('event_compliance_documents','submitted_at'),
        ('event_compliance_documents','submitted_by'),
        ('event_compliance_documents','version'),
        ('event_compliance_reviews','id'),
        ('event_compliance_reviews','decision'),
        ('event_compliance_reviews','event_id'),
        ('event_compliance_reviews','notes'),
        ('event_compliance_reviews','reviewed_at'),
        ('event_compliance_reviews','reviewed_by'),
        ('event_compliance_reviews','version'),
        ('event_gates','gate_id'),
        ('event_gates','allowed_ticket_types'),
        ('event_gates','created_at'),
        ('event_gates','description'),
        ('event_gates','event_id'),
        ('event_gates','gate_name'),
        ('event_images','image_id'),
        ('event_images','created_at'),
        ('event_images','deleted_at'),
        ('event_images','deleted_by'),
        ('event_images','event_id'),
        ('event_images','image_url'),
        ('event_images','is_deleted'),
        ('event_images','is_main'),
        ('event_images','public_id'),
        ('event_images','sort_order'),
        ('event_reminder_deliveries','event_id'),
        ('event_reminder_deliveries','user_id'),
        ('event_reminder_deliveries','scheduled_start_at'),
        ('event_reminder_deliveries','attempt_count'),
        ('event_reminder_deliveries','created_at'),
        ('event_reminder_deliveries','next_attempt_at'),
        ('event_reminder_deliveries','sent_at'),
        ('event_sale_confirmations','order_id'),
        ('event_sale_confirmations','confirmed_at_utc'),
        ('event_sale_confirmations','event_id'),
        ('event_staff','event_staff_id'),
        ('event_staff','assigned_at'),
        ('event_staff','assigned_by'),
        ('event_staff','can_checkin'),
        ('event_staff','can_manage_incidents'),
        ('event_staff','can_manage_support_cases'),
        ('event_staff','can_review_returns'),
        ('event_staff','event_id'),
        ('event_staff','gate_name'),
        ('event_staff','is_active'),
        ('event_staff','shift_date'),
        ('event_staff','shift_end_date'),
        ('event_staff','shift_end_time'),
        ('event_staff','shift_start_time'),
        ('event_staff','staff_user_id'),
        ('event_staff','unassigned_at'),
        ('event_staff','unassigned_by'),
        ('events','event_id'),
        ('events','address'),
        ('events','approved_at'),
        ('events','banner_public_id'),
        ('events','banner_url'),
        ('events','category_id'),
        ('events','city'),
        ('events','compliance_reviewed_version'),
        ('events','compliance_status'),
        ('events','compliance_version'),
        ('events','created_at'),
        ('events','created_by'),
        ('events','deleted_at'),
        ('events','deleted_by'),
        ('events','description'),
        ('events','ends_at'),
        ('events','has_seating_chart'),
        ('events','hold_timeout_minutes'),
        ('events','is_deleted'),
        ('events','is_featured'),
        ('events','latitude'),
        ('events','location_name'),
        ('events','longitude'),
        ('events','max_tickets_per_account'),
        ('events','meta_description'),
        ('events','meta_title'),
        ('events','min_tickets_per_account'),
        ('events','organizer_id'),
        ('events','poster_public_id'),
        ('events','poster_url'),
        ('events','published_at'),
        ('events','re_entry_duration_minutes'),
        ('events','re_entry_policy'),
        ('events','rejected_at'),
        ('events','rejected_reason'),
        ('events','requires_virtual_queue'),
        ('events','reviewed_by'),
        ('events','sales_frozen'),
        ('events','schedule_version'),
        ('events','seating_mode'),
        ('events','short_description'),
        ('events','slug'),
        ('events','sold_tickets'),
        ('events','starts_at'),
        ('events','status'),
        ('events','submitted_at'),
        ('events','timezone'),
        ('events','title'),
        ('events','total_tickets'),
        ('events','updated_at'),
        ('events','updated_by'),
        ('events','view_count'),
        ('events','xmin'),
        ('governance_outbox','id'),
        ('governance_outbox','attempts'),
        ('governance_outbox','completed_at'),
        ('governance_outbox','created_at'),
        ('governance_outbox','kind'),
        ('governance_outbox','last_error'),
        ('governance_outbox','next_attempt_at'),
        ('governance_outbox','payload'),
        ('pricing_rules','pricing_rule_id'),
        ('pricing_rules','adjusted_price'),
        ('pricing_rules','created_at'),
        ('pricing_rules','discount_percent'),
        ('pricing_rules','is_active'),
        ('pricing_rules','priority'),
        ('pricing_rules','quantity_threshold'),
        ('pricing_rules','rule_name'),
        ('pricing_rules','rule_type'),
        ('pricing_rules','ticket_type_id'),
        ('pricing_rules','trigger_from'),
        ('pricing_rules','trigger_to'),
        ('refund_policies','refund_policy_id'),
        ('refund_policies','created_at'),
        ('refund_policies','deadline_before_event_hours'),
        ('refund_policies','description'),
        ('refund_policies','event_id'),
        ('refund_policies','is_active'),
        ('refund_policies','policy_name'),
        ('refund_policies','refund_percent'),
        ('refund_policies','requires_organizer_approval'),
        ('seat_maps','seat_map_id'),
        ('seat_maps','created_at'),
        ('seat_maps','deleted_at'),
        ('seat_maps','deleted_by'),
        ('seat_maps','event_id'),
        ('seat_maps','is_deleted'),
        ('seat_maps','layout_json'),
        ('seat_maps','name'),
        ('seat_maps','updated_at'),
        ('seat_zones','seat_zone_id'),
        ('seat_zones','capacity'),
        ('seat_zones','seat_map_id'),
        ('seat_zones','shape_json'),
        ('seat_zones','ticket_type_id'),
        ('seat_zones','zone_name'),
        ('seat_zones','zone_type'),
        ('seating_templates','seating_template_id'),
        ('seating_templates','created_at'),
        ('seating_templates','created_by'),
        ('seating_templates','deleted_at'),
        ('seating_templates','description'),
        ('seating_templates','is_deleted'),
        ('seating_templates','is_public'),
        ('seating_templates','layout_json'),
        ('seating_templates','name'),
        ('seating_templates','organizer_id'),
        ('seating_templates','seating_mode'),
        ('seating_templates','updated_at'),
        ('seating_templates','zones_json'),
        ('seats','seat_id'),
        ('seats','held_by_user_id'),
        ('seats','hold_expires_at'),
        ('seats','row_label'),
        ('seats','seat_number'),
        ('seats','seat_zone_id'),
        ('seats','status'),
        ('seats','updated_at'),
        ('seats','x_coordinate'),
        ('seats','y_coordinate'),
        ('ticket_types','ticket_type_id'),
        ('ticket_types','color_code'),
        ('ticket_types','created_at'),
        ('ticket_types','deleted_at'),
        ('ticket_types','deleted_by'),
        ('ticket_types','description'),
        ('ticket_types','event_id'),
        ('ticket_types','is_deleted'),
        ('ticket_types','max_per_order'),
        ('ticket_types','min_per_order'),
        ('ticket_types','original_price'),
        ('ticket_types','price'),
        ('ticket_types','quantity'),
        ('ticket_types','sales_ends_at'),
        ('ticket_types','sales_starts_at'),
        ('ticket_types','sold_quantity'),
        ('ticket_types','sort_order'),
        ('ticket_types','status'),
        ('ticket_types','type_name'),
        ('ticket_types','updated_at'),
        ('wishlists','wishlist_id'),
        ('wishlists','created_at'),
        ('wishlists','event_id'),
        ('wishlists','user_id')
    )
    SELECT string_agg(e.table_name||'.'||e.column_name,', ' ORDER BY e.table_name,e.column_name)
    INTO missing_columns FROM expected e
    WHERE NOT EXISTS (
        SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
        JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relname=e.table_name AND a.attname=e.column_name AND NOT a.attisdropped
    );
    IF missing_columns IS NOT NULL THEN RAISE EXCEPTION 'Missing mapped columns: %',missing_columns; END IF;
END $$;
SELECT current_database() AS database_name,'Mapped column verification passed' AS result;


-- ==================== ticket_db ====================
\connect ticket_db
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

-- Read-only verification of mapped columns for ticket_db.
-- EventAPI's unused legacy reviews mapping is intentionally excluded.
-- xmin is checked against pg_attribute because it is a PostgreSQL system column.
DO $$
DECLARE missing_columns text;
BEGIN
    WITH expected(table_name,column_name) AS (VALUES
        ('affected_tickets','id'),
        ('affected_tickets','change_id'),
        ('affected_tickets','customer_id'),
        ('affected_tickets','notified_at'),
        ('affected_tickets','order_id'),
        ('affected_tickets','paid_amount'),
        ('affected_tickets','ticket_id'),
        ('applied_event_changes','change_id'),
        ('applied_event_changes','applied_at'),
        ('applied_event_changes','ends_at'),
        ('applied_event_changes','event_id'),
        ('applied_event_changes','reason'),
        ('applied_event_changes','schedule_version'),
        ('applied_event_changes','slug'),
        ('applied_event_changes','starts_at'),
        ('applied_event_changes','title'),
        ('applied_event_changes','type'),
        ('order_attendees','attendee_id'),
        ('order_attendees','citizen_id'),
        ('order_attendees','full_name'),
        ('order_attendees','is_primary_buyer'),
        ('order_attendees','order_id'),
        ('order_attendees','phone'),
        ('order_attendees','seat_id'),
        ('order_attendees','ticket_type_id'),
        ('order_details','order_detail_id'),
        ('order_details','order_id'),
        ('order_details','quantity'),
        ('order_details','seat_ids'),
        ('order_details','ticket_type_id'),
        ('order_details','ticket_type_name'),
        ('order_details','unit_price'),
        ('orders','order_id'),
        ('orders','customer_id'),
        ('orders','deleted_at'),
        ('orders','deleted_by'),
        ('orders','discount_amount'),
        ('orders','email'),
        ('orders','ends_at'),
        ('orders','event_id'),
        ('orders','event_name'),
        ('orders','expires_at'),
        ('orders','final_amount'),
        ('orders','full_name'),
        ('orders','hold_token'),
        ('orders','is_deleted'),
        ('orders','order_date'),
        ('orders','payment_gateway_ref'),
        ('orders','payment_method'),
        ('orders','phone'),
        ('orders','poster_url'),
        ('orders','queue_session_id'),
        ('orders','refund_policy_json'),
        ('orders','refund_state'),
        ('orders','starts_at'),
        ('orders','status'),
        ('orders','total_amount'),
        ('orders','voucher_id'),
        ('status_histories','status_history_id'),
        ('status_histories','action'),
        ('status_histories','actor_role'),
        ('status_histories','actor_user_id'),
        ('status_histories','created_at'),
        ('status_histories','customer_id'),
        ('status_histories','event_id'),
        ('status_histories','hold_id'),
        ('status_histories','metadata'),
        ('status_histories','new_status'),
        ('status_histories','old_status'),
        ('status_histories','order_id'),
        ('status_histories','quantity'),
        ('status_histories','reason'),
        ('status_histories','seat_id'),
        ('status_histories','target_id'),
        ('status_histories','target_type'),
        ('status_histories','ticket_id'),
        ('status_histories','ticket_type_id'),
        ('ticket_qr_tokens','ticket_qr_token_id'),
        ('ticket_qr_tokens','expires_at'),
        ('ticket_qr_tokens','is_revoked'),
        ('ticket_qr_tokens','is_used'),
        ('ticket_qr_tokens','issued_at'),
        ('ticket_qr_tokens','qr_token'),
        ('ticket_qr_tokens','revoked_at'),
        ('ticket_qr_tokens','ticket_id'),
        ('ticket_qr_tokens','used_at'),
        ('ticket_reconciliations','reconciliation_id'),
        ('ticket_reconciliations','admin_id'),
        ('ticket_reconciliations','admin_name'),
        ('ticket_reconciliations','created_at'),
        ('ticket_reconciliations','event_id'),
        ('ticket_reconciliations','event_title'),
        ('ticket_reconciliations','notes'),
        ('ticket_reconciliations','reason_type'),
        ('ticket_reconciliations','refund_status'),
        ('ticket_reconciliations','total_tickets_revoked'),
        ('ticket_reissues','reissue_id'),
        ('ticket_reissues','customer_email'),
        ('ticket_reissues','customer_name'),
        ('ticket_reissues','dynamic_qr_status'),
        ('ticket_reissues','event_id'),
        ('ticket_reissues','event_title'),
        ('ticket_reissues','new_ticket_code'),
        ('ticket_reissues','old_ticket_code'),
        ('ticket_reissues','reason'),
        ('ticket_reissues','reissued_at'),
        ('ticket_reissues','reissued_by_admin_id'),
        ('ticket_reissues','reissued_by_name'),
        ('ticket_reissues','seat_or_zone'),
        ('ticket_return_requests','ticket_return_request_id'),
        ('ticket_return_requests','bank_account_name'),
        ('ticket_return_requests','bank_account_number'),
        ('ticket_return_requests','bank_name'),
        ('ticket_return_requests','bank_verification_json'),
        ('ticket_return_requests','cancelled_at'),
        ('ticket_return_requests','created_at'),
        ('ticket_return_requests','event_id'),
        ('ticket_return_requests','execution_mode'),
        ('ticket_return_requests','manual_refund_processed_at'),
        ('ticket_return_requests','manual_refund_processed_by'),
        ('ticket_return_requests','manual_refund_reference'),
        ('ticket_return_requests','order_id'),
        ('ticket_return_requests','payout_claimed_at'),
        ('ticket_return_requests','payout_claimed_by'),
        ('ticket_return_requests','proof_url'),
        ('ticket_return_requests','reason'),
        ('ticket_return_requests','refund_amount'),
        ('ticket_return_requests','refund_error'),
        ('ticket_return_requests','refund_reference'),
        ('ticket_return_requests','refunded_at'),
        ('ticket_return_requests','requester_user_id'),
        ('ticket_return_requests','review_note'),
        ('ticket_return_requests','reviewed_at'),
        ('ticket_return_requests','reviewed_by'),
        ('ticket_return_requests','status'),
        ('ticket_return_requests','ticket_id'),
        ('ticket_return_requests','updated_at'),
        ('ticket_revocations','revocation_id'),
        ('ticket_revocations','customer_name'),
        ('ticket_revocations','event_id'),
        ('ticket_revocations','event_title'),
        ('ticket_revocations','is_bulk'),
        ('ticket_revocations','notification_sent'),
        ('ticket_revocations','reason_note'),
        ('ticket_revocations','reason_type'),
        ('ticket_revocations','reconciliation_id'),
        ('ticket_revocations','refund_queued'),
        ('ticket_revocations','revoked_at'),
        ('ticket_revocations','revoked_by_admin_id'),
        ('ticket_revocations','revoked_by_name'),
        ('ticket_revocations','seat_or_zone'),
        ('ticket_revocations','ticket_code'),
        ('tickets','ticket_id'),
        ('tickets','checked_in_at'),
        ('tickets','checked_in_by'),
        ('tickets','checked_in_gate'),
        ('tickets','deleted_at'),
        ('tickets','deleted_by'),
        ('tickets','event_id'),
        ('tickets','gate_id'),
        ('tickets','is_deleted'),
        ('tickets','is_inside'),
        ('tickets','last_exit_at'),
        ('tickets','order_attendee_id'),
        ('tickets','order_id'),
        ('tickets','owner_name'),
        ('tickets','owner_user_id'),
        ('tickets','re_entry_count'),
        ('tickets','seat_id'),
        ('tickets','status'),
        ('tickets','ticket_code'),
        ('tickets','ticket_type_id'),
        ('tickets','ticket_type_name'),
        ('checkin_logs','log_id'),
        ('checkin_logs','customer_name'),
        ('checkin_logs','event_id'),
        ('checkin_logs','gate_id'),
        ('checkin_logs','gate_name'),
        ('checkin_logs','scan_method'),
        ('checkin_logs','scan_time'),
        ('checkin_logs','scanned_at'),
        ('checkin_logs','staff_user_id'),
        ('checkin_logs','status'),
        ('checkin_logs','ticket_code'),
        ('checkin_logs','zone_name'),
        ('offline_sync_conflicts','conflict_id'),
        ('offline_sync_conflicts','attendee_name'),
        ('offline_sync_conflicts','duplicate_gate_id'),
        ('offline_sync_conflicts','duplicate_gate_name'),
        ('offline_sync_conflicts','duplicate_method'),
        ('offline_sync_conflicts','duplicate_scanned_at'),
        ('offline_sync_conflicts','duplicate_staff_name'),
        ('offline_sync_conflicts','earlier_gate_id'),
        ('offline_sync_conflicts','earlier_gate_name'),
        ('offline_sync_conflicts','earlier_method'),
        ('offline_sync_conflicts','earlier_scanned_at'),
        ('offline_sync_conflicts','earlier_staff_name'),
        ('offline_sync_conflicts','event_id'),
        ('offline_sync_conflicts','resolution_action'),
        ('offline_sync_conflicts','resolution_notes'),
        ('offline_sync_conflicts','resolved_at'),
        ('offline_sync_conflicts','resolved_by_name'),
        ('offline_sync_conflicts','resolved_by_user_id'),
        ('offline_sync_conflicts','seat_number'),
        ('offline_sync_conflicts','status'),
        ('offline_sync_conflicts','ticket_code'),
        ('offline_sync_conflicts','zone_name')
    )
    SELECT string_agg(e.table_name||'.'||e.column_name,', ' ORDER BY e.table_name,e.column_name)
    INTO missing_columns FROM expected e
    WHERE NOT EXISTS (
        SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
        JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relname=e.table_name AND a.attname=e.column_name AND NOT a.attisdropped
    );
    IF missing_columns IS NOT NULL THEN RAISE EXCEPTION 'Missing mapped columns: %',missing_columns; END IF;
END $$;
SELECT current_database() AS database_name,'Mapped column verification passed' AS result;


-- ==================== payment_db ====================
\connect payment_db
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

-- Read-only verification of mapped columns for payment_db.
-- EventAPI's unused legacy reviews mapping is intentionally excluded.
-- xmin is checked against pg_attribute because it is a PostgreSQL system column.
DO $$
DECLARE missing_columns text;
BEGIN
    WITH expected(table_name,column_name) AS (VALUES
        ('payment_reconciliation_resolutions','payment_reconciliation_resolution_id'),
        ('payment_reconciliation_resolutions','payment_transaction_id'),
        ('payment_reconciliation_resolutions','resolution_action'),
        ('payment_reconciliation_resolutions','resolution_note'),
        ('payment_reconciliation_resolutions','resolution_status'),
        ('payment_reconciliation_resolutions','resolved_at'),
        ('payment_reconciliation_resolutions','resolved_by_user_id'),
        ('payment_refunds','payment_refund_id'),
        ('payment_refunds','amount'),
        ('payment_refunds','completed_at'),
        ('payment_refunds','created_at'),
        ('payment_refunds','customer_name'),
        ('payment_refunds','error_message'),
        ('payment_refunds','event_id'),
        ('payment_refunds','event_name'),
        ('payment_refunds','gateway'),
        ('payment_refunds','gateway_amount'),
        ('payment_refunds','gateway_error_code'),
        ('payment_refunds','gateway_refund_ref'),
        ('payment_refunds','last_retry_at'),
        ('payment_refunds','operation_key'),
        ('payment_refunds','order_id'),
        ('payment_refunds','processed_by_user_id'),
        ('payment_refunds','processed_by_user_name'),
        ('payment_refunds','reason'),
        ('payment_refunds','reconciliation_status'),
        ('payment_refunds','refund_type'),
        ('payment_refunds','retry_count'),
        ('payment_refunds','return_request_id'),
        ('payment_refunds','status'),
        ('payment_transactions','payment_transaction_id'),
        ('payment_transactions','amount'),
        ('payment_transactions','client_ip'),
        ('payment_transactions','device_fp'),
        ('payment_transactions','gateway'),
        ('payment_transactions','gateway_transaction_ref'),
        ('payment_transactions','order_id'),
        ('payment_transactions','requested_at'),
        ('payment_transactions','responded_at'),
        ('payment_transactions','session_id'),
        ('payment_transactions','status'),
        ('payment_transactions','user_id'),
        ('payment_transactions','webhook_payload'),
        ('voucher_usages','voucher_usage_id'),
        ('voucher_usages','discount_amount'),
        ('voucher_usages','order_id'),
        ('voucher_usages','used_at'),
        ('voucher_usages','user_id'),
        ('voucher_usages','voucher_id'),
        ('vouchers','voucher_id'),
        ('vouchers','code'),
        ('vouchers','created_at'),
        ('vouchers','created_by'),
        ('vouchers','deleted_at'),
        ('vouchers','deleted_by'),
        ('vouchers','discount_amount'),
        ('vouchers','discount_percent'),
        ('vouchers','discount_type'),
        ('vouchers','ends_at'),
        ('vouchers','event_id'),
        ('vouchers','is_active'),
        ('vouchers','is_deleted'),
        ('vouchers','max_discount_amount'),
        ('vouchers','max_usage_per_user'),
        ('vouchers','min_order_amount'),
        ('vouchers','organizer_id'),
        ('vouchers','scope'),
        ('vouchers','starts_at'),
        ('vouchers','total_quantity'),
        ('vouchers','used_quantity')
    )
    SELECT string_agg(e.table_name||'.'||e.column_name,', ' ORDER BY e.table_name,e.column_name)
    INTO missing_columns FROM expected e
    WHERE NOT EXISTS (
        SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
        JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relname=e.table_name AND a.attname=e.column_name AND NOT a.attisdropped
    );
    IF missing_columns IS NOT NULL THEN RAISE EXCEPTION 'Missing mapped columns: %',missing_columns; END IF;
END $$;
SELECT current_database() AS database_name,'Mapped column verification passed' AS result;
