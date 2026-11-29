-- Preserve purchase-time policy and payout ownership across API requests and restarts.
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS proof_url text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS refund_policy_json jsonb;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS refund_state varchar(30) NOT NULL DEFAULT 'None';
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS execution_mode varchar(30) NOT NULL DEFAULT 'Manual';
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS payout_claimed_by integer;
ALTER TABLE public.ticket_return_requests ADD COLUMN IF NOT EXISTS payout_claimed_at timestamptz;
