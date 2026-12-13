CREATE OR REPLACE FUNCTION public.admin_adjust_user_coins(
  p_admin_user_id uuid,
  p_target_user_id uuid,
  p_delta bigint,
  p_reason text,
  p_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_existing public.ledger%ROWTYPE;
  v_ledger_id uuid;
  v_reason text;
  v_balance bigint;
  v_jwt_role text;
BEGIN
  v_jwt_role := COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
  IF v_jwt_role <> 'service_role'
     OR p_admin_user_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = p_admin_user_id AND role = 'owner') THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  v_reason := btrim(COALESCE(p_reason, ''));
  IF p_target_user_id IS NULL OR p_request_id IS NULL OR p_delta IS NULL
     OR p_delta = 0 OR abs(p_delta) > 1000000
     OR length(v_reason) < 5 OR length(v_reason) > 300 THEN
    RAISE EXCEPTION 'Enter a valid account, a non-zero adjustment up to 1,000,000 coins, and a reason of 5–300 characters.'
      USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.profiles WHERE id = p_target_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Target user account not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_existing FROM public.ledger
  WHERE entry_type = 'admin_adjustment' AND reference_id = p_request_id::text;
  IF FOUND THEN
    IF v_existing.user_id IS DISTINCT FROM p_target_user_id
       OR v_existing.coins IS DISTINCT FROM p_delta
       OR v_existing.description IS DISTINCT FROM v_reason THEN
      RAISE EXCEPTION 'Adjustment request ID has already been used' USING ERRCODE = '23505';
    END IF;
    SELECT COALESCE(sum(coins), 0)::bigint INTO v_balance
    FROM public.ledger WHERE user_id = p_target_user_id;
    RETURN jsonb_build_object('success', true, 'ledger_id', v_existing.id,
      'balance_coins', v_balance, 'idempotent_replay', true);
  END IF;
  SELECT COALESCE(sum(coins), 0)::bigint INTO v_balance
  FROM public.ledger WHERE user_id = p_target_user_id;
  IF v_balance + p_delta < 0 THEN
    RAISE EXCEPTION 'This deduction would make the wallet balance negative.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.ledger(user_id, coins, entry_type, reference_id, description)
  VALUES (p_target_user_id, p_delta, 'admin_adjustment', p_request_id::text, v_reason)
  RETURNING id INTO v_ledger_id;
  v_balance := v_balance + p_delta;
  INSERT INTO public.audit_logs(admin_user_id, action, target_user_id, details, before_state, after_state)
  VALUES (p_admin_user_id, 'admin_coin_adjustment', p_target_user_id,
    jsonb_build_object('ledger_id', v_ledger_id, 'delta_coins', p_delta, 'reason', v_reason),
    jsonb_build_object('balance_coins', v_balance - p_delta),
    jsonb_build_object('balance_coins', v_balance));
  RETURN jsonb_build_object('success', true, 'ledger_id', v_ledger_id,
    'balance_coins', v_balance, 'idempotent_replay', false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_user_coin_balance(
  p_admin_user_id uuid,
  p_target_user_id uuid
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_balance bigint;
  v_jwt_role text;
BEGIN
  v_jwt_role := COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
  IF v_jwt_role <> 'service_role'
     OR p_admin_user_id IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.admin_users
       WHERE user_id = p_admin_user_id AND role = 'owner'
     ) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_target_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_target_user_id
  ) THEN
    RAISE EXCEPTION 'Target user account not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT COALESCE(sum(coins), 0)::bigint INTO v_balance
  FROM public.ledger WHERE user_id = p_target_user_id;
  RETURN v_balance;
END;
$function$;
