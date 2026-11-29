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
