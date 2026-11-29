-- ====================================================================
-- Migration: Ensure checkin_logs and offline_sync_conflicts tables
-- Supports: Offline check-in, duplicate conflict review, and scanner history
-- ====================================================================

-- 1. Table for Check-in Scan History & Audit Logs
CREATE TABLE IF NOT EXISTS public.checkin_logs (
    log_id SERIAL PRIMARY KEY,
    ticket_code VARCHAR(100),
    customer_name VARCHAR(100),
    zone_name VARCHAR(100),
    gate_id VARCHAR(50),
    gate_name VARCHAR(100),
    scan_method VARCHAR(50),
    status VARCHAR(50),
    staff_user_id INTEGER,
    event_id INTEGER NOT NULL DEFAULT 1,
    scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    scan_time TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_checkin_logs_event_id ON public.checkin_logs(event_id);
CREATE INDEX IF NOT EXISTS ix_checkin_logs_scanned_at ON public.checkin_logs(scanned_at);

-- 2. Table for Offline Sync Duplicate Ticket Conflicts
CREATE TABLE IF NOT EXISTS public.offline_sync_conflicts (
    conflict_id VARCHAR(100) PRIMARY KEY,
    event_id INTEGER NOT NULL DEFAULT 1,
    ticket_code VARCHAR(100),
    attendee_name VARCHAR(100),
    zone_name VARCHAR(100),
    seat_number VARCHAR(100),
    earlier_scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    earlier_gate_id VARCHAR(50),
    earlier_gate_name VARCHAR(100),
    earlier_staff_name VARCHAR(100),
    earlier_method VARCHAR(50),
    duplicate_scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    duplicate_gate_id VARCHAR(50),
    duplicate_gate_name VARCHAR(100),
    duplicate_staff_name VARCHAR(100),
    duplicate_method VARCHAR(50),
    status VARCHAR(50) NOT NULL DEFAULT 'PENDING_REVIEW',
    resolution_action VARCHAR(50),
    resolution_notes TEXT,
    resolved_by_user_id INTEGER,
    resolved_by_name VARCHAR(100),
    resolved_at TIMESTAMPTZ
);

-- Ensure all expected columns exist if the table was created earlier with a minimal schema
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS ticket_code VARCHAR(100);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS attendee_name VARCHAR(100);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS zone_name VARCHAR(100);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS seat_number VARCHAR(100);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS earlier_scanned_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS earlier_gate_id VARCHAR(50);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS earlier_gate_name VARCHAR(100);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS earlier_staff_name VARCHAR(100);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS earlier_method VARCHAR(50);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS duplicate_scanned_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS duplicate_gate_id VARCHAR(50);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS duplicate_gate_name VARCHAR(100);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS duplicate_staff_name VARCHAR(100);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS duplicate_method VARCHAR(50);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS resolution_action VARCHAR(50);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS resolution_notes TEXT;
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS resolved_by_user_id INTEGER;
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS resolved_by_name VARCHAR(100);
ALTER TABLE public.offline_sync_conflicts ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS ix_offline_sync_conflicts_event_status ON public.offline_sync_conflicts(event_id, status);
