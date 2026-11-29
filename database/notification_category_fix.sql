-- =================================================================
-- NOTIFICATION category allowlist fix
-- Đồng bộ ck_notifications_category với toàn bộ category mà các API
-- đang gửi qua POST /api/internal/notifications và /api/notifications.
-- Chạy MỘT LẦN trên notification_db, an toàn khi chạy lại.
-- =================================================================

BEGIN;

ALTER TABLE public.notifications
    DROP CONSTRAINT IF EXISTS ck_notifications_category;

ALTER TABLE public.notifications
    ADD CONSTRAINT ck_notifications_category CHECK (category IN (
        'general',
        'event_new',
        'event_approved',
        'event_change',
        'event_cancelled',
        'event_compliance',
        'event_disruption',
        'account',
        'organizer_request_submitted',
        'organizer_approved',
        'organizer_rejected',
        'organizer_verification',
        'voucher_new',
        'support_assignment',
        'support_status',
        'support_note',
        'incident_escalated',
        'admin_change_request',
        'ticket_revocation',
        'ticket_return',
        'fraud_risk'
    ));

-- Giữ ck_notifications_type (nếu tồn tại) đồng bộ với cùng danh sách,
-- vì cột type dùng chung tập giá trị (VD: VoucherService insert type='voucher_new').
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'ck_notifications_type'
          AND conrelid = 'public.notifications'::regclass
    ) THEN
        ALTER TABLE public.notifications DROP CONSTRAINT ck_notifications_type;
        ALTER TABLE public.notifications
            ADD CONSTRAINT ck_notifications_type CHECK (type IN (
                'general',
                'event_new',
                'event_approved',
                'event_change',
                'event_cancelled',
                'event_compliance',
                'event_disruption',
                'account',
                'organizer_request_submitted',
                'organizer_approved',
                'organizer_rejected',
                'organizer_verification',
                'voucher_new',
                'support_assignment',
                'support_status',
                'support_note',
                'incident_escalated',
                'admin_change_request',
                'ticket_revocation',
                'ticket_return',
                'fraud_risk'
            ));
    END IF;
END
$$;

COMMIT;
