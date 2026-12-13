-- Owner-only, audited coin adjustments for controlled EarnTaka testing.
-- These entries are part of the live wallet ledger and user-payable liability.
CREATE UNIQUE INDEX IF NOT EXISTS ledger_admin_adjustment_request_unique
  ON public.ledger (reference_id)
  WHERE entry_type = 'admin_adjustment' AND reference_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.admin_adjust_user_coins(
  p_admin_user_id uuid, p_target_user_id uuid, p_delta bigint,
  p_reason text, p_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_existing public.ledger%ROWTYPE;
  v_ledger_id uuid;
  v_reason text;
  v_balance bigint;
BEGIN
  IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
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

  -- Serialize wallet adjustments and withdrawals for this account.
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

  INSERT INTO public.ledger(user_id, coins, entry_type, reference_id, description)
  VALUES (p_target_user_id, p_delta, 'admin_adjustment', p_request_id::text, v_reason)
  RETURNING id INTO v_ledger_id;
  SELECT COALESCE(sum(coins), 0)::bigint INTO v_balance
  FROM public.ledger WHERE user_id = p_target_user_id;

  INSERT INTO public.audit_logs(admin_user_id, action, target_user_id, details, before_state, after_state)
  VALUES (p_admin_user_id, 'admin_coin_adjustment', p_target_user_id,
    jsonb_build_object('ledger_id', v_ledger_id, 'delta_coins', p_delta, 'reason', v_reason),
    jsonb_build_object('balance_coins', v_balance - p_delta),
    jsonb_build_object('balance_coins', v_balance));
  RETURN jsonb_build_object('success', true, 'ledger_id', v_ledger_id,
    'balance_coins', v_balance, 'idempotent_replay', false);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_adjust_user_coins(uuid, uuid, bigint, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_adjust_user_coins(uuid, uuid, bigint, text, uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.admin_get_user_coin_balance(
  p_admin_user_id uuid, p_target_user_id uuid
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_balance bigint;
BEGIN
  IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     OR p_admin_user_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = p_admin_user_id AND role = 'owner') THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_target_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_target_user_id) THEN
    RAISE EXCEPTION 'Target user account not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT COALESCE(sum(coins), 0)::bigint INTO v_balance
  FROM public.ledger WHERE user_id = p_target_user_id;
  RETURN v_balance;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_get_user_coin_balance(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_user_coin_balance(uuid, uuid)
  TO service_role;
