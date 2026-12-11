
-- EarnTaka production hardening: preserve data and existing table shapes.

-- Trigger-only function: it should not be callable through the public Data API.
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- Wallet balance is safely computed under the caller's own-row ledger RLS policy.
CREATE OR REPLACE FUNCTION public.get_my_wallet_balance()
RETURNS bigint
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT COALESCE(SUM(l.coins), 0)::bigint
  FROM public.ledger AS l
  WHERE l.user_id = (SELECT auth.uid());
$function$;
REVOKE EXECUTE ON FUNCTION public.get_my_wallet_balance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_wallet_balance() TO authenticated, service_role;

-- Keep the single-column global request_key unique constraint; it is the
-- conflict target used by the idempotent withdrawal RPC. Remove redundant
-- composite uniqueness only after confirming the live table has no data.
DROP INDEX IF EXISTS public.withdrawals_user_request_key;

-- Keep the provider/transaction unique constraint and remove its identical
-- standalone duplicate.
DROP INDEX IF EXISTS public.provider_events_provider_tx_unique;

-- Cover the currently unindexed foreign keys identified by Supabase advisors.
CREATE INDEX IF NOT EXISTS idx_audit_logs_admin_user_id
  ON public.audit_logs (admin_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_target_user_id
  ON public.audit_logs (target_user_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id
  ON public.support_tickets (user_id);

-- Correct atomic, user-scoped idempotency. The profile row lock serializes
-- new withdrawals from the same account; the key is rechecked after locking.
CREATE OR REPLACE FUNCTION public.create_withdrawal(
  p_user_id uuid,
  p_request_key uuid,
  p_coins bigint,
  p_method text,
  p_destination_encrypted text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_balance bigint;
  v_fee bigint;
  v_withdrawal_id uuid;
  v_existing public.withdrawals%ROWTYPE;
BEGIN
  IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL
     OR p_request_key IS NULL
     OR p_coins IS NULL
     OR p_coins < 50
     OR p_coins > 1000000000
     OR p_method IS NULL
     OR p_destination_encrypted IS NULL
     OR length(btrim(p_destination_encrypted)) = 0
     OR length(p_destination_encrypted) > 1200
     OR left(p_destination_encrypted, 3) <> 'v1:' THEN
    RAISE EXCEPTION 'Invalid withdrawal details' USING ERRCODE = '22023';
  END IF;

  -- Fast idempotency path: do not re-encrypt or revalidate changed request data.
  SELECT * INTO v_existing
  FROM public.withdrawals
  WHERE user_id = p_user_id AND request_key = p_request_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'withdrawal_id', v_existing.id,
      'reserved_coins', v_existing.coins,
      'fee_coins', v_existing.fee_coins,
      'net_coins', v_existing.net_coins,
      'status', v_existing.status,
      'idempotent_replay', true
    );
  END IF;

  -- Serialize first-time withdrawal attempts for this account.
  PERFORM 1 FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User profile not found' USING ERRCODE = 'P0002';
  END IF;

  -- Another request with this key may have completed while this request waited.
  SELECT * INTO v_existing
  FROM public.withdrawals
  WHERE user_id = p_user_id AND request_key = p_request_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'withdrawal_id', v_existing.id,
      'reserved_coins', v_existing.coins,
      'fee_coins', v_existing.fee_coins,
      'net_coins', v_existing.net_coins,
      'status', v_existing.status,
      'idempotent_replay', true
    );
  END IF;

  SELECT fee_coins INTO v_fee
  FROM public.withdrawal_fee_config
  WHERE method = p_method AND enabled = true
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Withdrawal method is not currently available' USING ERRCODE = '22023';
  END IF;

  IF v_fee IS NULL OR v_fee < 0 OR p_coins <= v_fee THEN
    RAISE EXCEPTION 'Withdrawal amount must exceed the fee' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(SUM(coins), 0)::bigint
  INTO v_balance
  FROM public.ledger
  WHERE user_id = p_user_id;

  IF v_balance < p_coins THEN
    RAISE EXCEPTION 'Insufficient coin balance' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.withdrawals (
    user_id, coins, method, destination_encrypted,
    fee_coins, net_coins, request_key, status
  )
  VALUES (
    p_user_id, p_coins, p_method, p_destination_encrypted,
    v_fee, p_coins - v_fee, p_request_key, 'pending'
  )
  ON CONFLICT (request_key) DO NOTHING
  RETURNING id INTO v_withdrawal_id;

  IF v_withdrawal_id IS NULL THEN
    -- A globally colliding UUID belonging to a different user is not replayable.
    RAISE EXCEPTION 'Request key conflict; generate a new request key' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.ledger (
    user_id, coins, entry_type, reference_id, description
  )
  VALUES (
    p_user_id, -p_coins, 'withdrawal_reservation',
    v_withdrawal_id::text, 'Coins reserved for withdrawal'
  );

  INSERT INTO public.audit_logs (admin_user_id, action, target_user_id, details)
  VALUES (
    NULL, 'withdrawal_created', p_user_id,
    jsonb_build_object(
      'withdrawal_id', v_withdrawal_id,
      'coins', p_coins,
      'fee_coins', v_fee,
      'net_coins', p_coins - v_fee,
      'method', p_method
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'withdrawal_id', v_withdrawal_id,
    'reserved_coins', p_coins,
    'fee_coins', v_fee,
    'net_coins', p_coins - v_fee,
    'status', 'pending',
    'idempotent_replay', false
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.create_withdrawal(uuid, uuid, bigint, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_withdrawal(uuid, uuid, bigint, text, text)
  TO service_role;

-- Admin RPCs are only callable by the service-role-backed admin Edge Function.
CREATE OR REPLACE FUNCTION public.mark_withdrawal_paid(
  p_withdrawal_id uuid, p_admin_user_id uuid, p_payment_reference text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid;
BEGIN
  IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     OR NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = p_admin_user_id) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_payment_reference IS NULL OR length(btrim(p_payment_reference)) = 0
     OR length(p_payment_reference) > 200 THEN
    RAISE EXCEPTION 'Payment reference is required' USING ERRCODE = '22023';
  END IF;
  UPDATE public.withdrawals
  SET status = 'paid', admin_reference = btrim(p_payment_reference),
      paid_at = now(), updated_at = now()
  WHERE id = p_withdrawal_id AND status = 'pending'
  RETURNING user_id INTO v_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Withdrawal not found or already processed' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.audit_logs (admin_user_id, action, target_user_id, details)
  VALUES (p_admin_user_id, 'withdrawal_marked_paid', v_user_id,
          jsonb_build_object('withdrawal_id', p_withdrawal_id,
                             'payment_reference', btrim(p_payment_reference)));
  RETURN jsonb_build_object('success', true, 'status', 'paid');
END;
$function$;

CREATE OR REPLACE FUNCTION public.reject_withdrawal(
  p_withdrawal_id uuid, p_admin_user_id uuid, p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid;
  v_coins bigint;
  v_reason text;
BEGIN
  IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     OR NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = p_admin_user_id) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  v_reason := btrim(COALESCE(p_reason, ''));
  IF v_reason = '' OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Rejection reason is required' USING ERRCODE = '22023';
  END IF;
  UPDATE public.withdrawals
  SET status = 'rejected', rejection_reason = v_reason, updated_at = now()
  WHERE id = p_withdrawal_id AND status = 'pending'
  RETURNING user_id, coins INTO v_user_id, v_coins;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Withdrawal not found or already processed' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.ledger (user_id, coins, entry_type, reference_id, description)
  VALUES (v_user_id, v_coins, 'withdrawal_refund',
          p_withdrawal_id::text, 'Refund for rejected withdrawal');
  INSERT INTO public.audit_logs (admin_user_id, action, target_user_id, details)
  VALUES (p_admin_user_id, 'withdrawal_rejected', v_user_id,
          jsonb_build_object('withdrawal_id', p_withdrawal_id,
                             'coins_refunded', v_coins, 'reason', v_reason));
  RETURN jsonb_build_object('success', true, 'refunded_coins', v_coins);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.mark_withdrawal_paid(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reject_withdrawal(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_withdrawal_paid(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.reject_withdrawal(uuid, uuid, text) TO service_role;

