-- EarnTaka user withdrawals are Litecoin-only.
UPDATE public.withdrawal_fee_config
SET enabled = (method = 'LTC'),
    updated_at = now();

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
SET search_path TO ''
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

  IF p_user_id IS NULL OR p_request_key IS NULL OR p_coins IS NULL
     OR p_coins < 50 OR p_coins > 1000000000
     OR p_method IS DISTINCT FROM 'LTC'
     OR p_destination_encrypted IS NULL
     OR length(btrim(p_destination_encrypted)) = 0
     OR length(p_destination_encrypted) > 1200
     OR left(p_destination_encrypted, 3) <> 'v1:' THEN
    RAISE EXCEPTION 'Invalid withdrawal details' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing FROM public.withdrawals
  WHERE user_id = p_user_id AND request_key = p_request_key;
  IF FOUND THEN
    RETURN jsonb_build_object('success', true, 'withdrawal_id', v_existing.id,
      'reserved_coins', v_existing.coins, 'fee_coins', v_existing.fee_coins,
      'net_coins', v_existing.net_coins, 'status', v_existing.status,
      'idempotent_replay', true);
  END IF;

  PERFORM 1 FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'User profile not found' USING ERRCODE = 'P0002'; END IF;

  SELECT * INTO v_existing FROM public.withdrawals
  WHERE user_id = p_user_id AND request_key = p_request_key;
  IF FOUND THEN
    RETURN jsonb_build_object('success', true, 'withdrawal_id', v_existing.id,
      'reserved_coins', v_existing.coins, 'fee_coins', v_existing.fee_coins,
      'net_coins', v_existing.net_coins, 'status', v_existing.status,
      'idempotent_replay', true);
  END IF;

  SELECT fee_coins INTO v_fee FROM public.withdrawal_fee_config
  WHERE method = 'LTC' AND enabled = true FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LTC withdrawals are not currently available' USING ERRCODE = '22023'; END IF;
  IF v_fee IS NULL OR v_fee < 0 OR p_coins <= v_fee THEN
    RAISE EXCEPTION 'Withdrawal amount must exceed the fee' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(SUM(coins), 0)::bigint INTO v_balance
  FROM public.ledger WHERE user_id = p_user_id;
  IF v_balance < p_coins THEN RAISE EXCEPTION 'Insufficient coin balance' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.withdrawals (user_id, coins, method, destination_encrypted,
    fee_coins, net_coins, request_key, status)
  VALUES (p_user_id, p_coins, 'LTC', p_destination_encrypted,
    v_fee, p_coins - v_fee, p_request_key, 'pending')
  ON CONFLICT (request_key) DO NOTHING RETURNING id INTO v_withdrawal_id;
  IF v_withdrawal_id IS NULL THEN
    RAISE EXCEPTION 'Request key conflict; generate a new request key' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.ledger (user_id, coins, entry_type, reference_id, description)
  VALUES (p_user_id, -p_coins, 'withdrawal_reservation',
    v_withdrawal_id::text, 'Coins reserved for LTC withdrawal');

  INSERT INTO public.audit_logs (admin_user_id, action, target_user_id, details)
  VALUES (NULL, 'withdrawal_created', p_user_id,
    jsonb_build_object('withdrawal_id', v_withdrawal_id, 'coins', p_coins,
      'fee_coins', v_fee, 'net_coins', p_coins - v_fee, 'method', 'LTC'));

  RETURN jsonb_build_object('success', true, 'withdrawal_id', v_withdrawal_id,
    'reserved_coins', p_coins, 'fee_coins', v_fee, 'net_coins', p_coins - v_fee,
    'status', 'pending', 'idempotent_replay', false);
END;
$function$;