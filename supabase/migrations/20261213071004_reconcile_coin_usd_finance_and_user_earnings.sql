-- 80 coins = USD 1.00. Convert all coin liabilities and reward costs to cents before finance gates.

CREATE OR REPLACE FUNCTION public.get_finance_summary(p_admin_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_coin_rate constant numeric := 80;
  v_received bigint;
  v_unverified bigint;
  v_paid bigint;
  v_accrued bigint;
  v_reward_issued_coins bigint;
  v_reward_issued bigint;
  v_gross_margin bigint;
  v_margin_percent numeric;
  v_payable_coins bigint;
  v_payable bigint;
  v_cleared bigint;
  v_reserved_coins bigint;
  v_reserved bigint;
  v_available bigint;
  v_business bigint;
  v_shortfall bigint;
  v_providers jsonb;
  v_history jsonb;
begin
  if not exists (
    select 1 from public.admin_users
    where user_id = p_admin_user_id and role in ('owner', 'finance_manager')
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select
    coalesce(sum(amount_cents) filter (where transaction_type = 'provider_payment' and verification_status = 'verified'), 0),
    coalesce(sum(amount_cents) filter (where transaction_type = 'provider_payment' and verification_status = 'pending'), 0),
    coalesce(sum(amount_cents) filter (where transaction_type = 'user_payout'), 0),
    coalesce(sum(amount_cents) filter (where transaction_type = 'provider_accrual'), 0)
      - coalesce(sum(amount_cents) filter (where transaction_type = 'provider_reversal'), 0)
  into v_received, v_unverified, v_paid, v_accrued
  from public.finance_transactions;

  select coalesce(sum(coins), 0)
  into v_reward_issued_coins
  from public.ledger
  where entry_type in ('provider_reward', 'provider_reversal', 'bonus_reward', 'bonus_reversal');
  v_reward_issued := ceil(v_reward_issued_coins * 100.0 / v_coin_rate)::bigint;

  select coalesce(sum(greatest(user_balance, 0)), 0)
  into v_payable_coins
  from (
    select user_id, sum(coins) as user_balance
    from public.ledger where user_id is not null group by user_id
  ) user_balances;

  v_payable_coins := v_payable_coins + coalesce(
    (select sum(net_coins) from public.withdrawals where status in ('pending', 'approved')), 0
  );
  v_payable := ceil(v_payable_coins * 100.0 / v_coin_rate)::bigint;

  v_cleared := v_received - v_paid;
  select coalesce(sum(net_coins), 0) into v_reserved_coins
  from public.withdrawals where status = 'approved';
  v_reserved := ceil(v_reserved_coins * 100.0 / v_coin_rate)::bigint;
  v_available := v_cleared - v_reserved;
  v_business := greatest(v_cleared - v_payable, 0);
  v_shortfall := greatest(v_payable - v_cleared, 0);

  v_gross_margin := v_accrued - v_reward_issued;
  v_margin_percent := case when v_accrued > 0
    then round((v_gross_margin::numeric / v_accrued::numeric) * 100, 2)
    else null end;

  select coalesce(jsonb_agg(jsonb_build_object(
    'provider', p.provider,
    'accrued_cents', p.accrued_cents,
    'received_cents', p.received_cents,
    'pending_cents', greatest(p.accrued_cents - p.received_cents, 0)
  ) order by p.provider), '[]'::jsonb)
  into v_providers
  from (
    select provider,
      coalesce(sum(amount_cents) filter (where transaction_type = 'provider_accrual'), 0)
        - coalesce(sum(amount_cents) filter (where transaction_type = 'provider_reversal'), 0) accrued_cents,
      coalesce(sum(amount_cents) filter (where transaction_type = 'provider_payment' and verification_status = 'verified'), 0) received_cents
    from public.finance_transactions
    where transaction_type in ('provider_accrual', 'provider_reversal', 'provider_payment')
    group by provider
  ) p;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_history
  from (
    select id, provider, transaction_type, amount_cents, currency,
      provider_reference, reference_id, payment_method, notes, created_at,
      verification_status, received_at, verified_at
    from public.finance_transactions order by created_at desc limit 250
  ) t;

  return pg_catalog.jsonb_build_object(
    'provider_accrued_cents', v_accrued,
    'provider_received_cents', v_received,
    'unverified_provider_payments_cents', v_unverified,
    'pending_revenue_cents', greatest(v_accrued - v_received, 0),
    'cleared_funds_cents', v_cleared,
    'reserved_withdrawal_funds_cents', v_reserved,
    'available_funds_cents', v_available,
    'user_payable_cents', v_payable,
    'business_revenue_cents', v_business,
    'gross_margin_cents', v_gross_margin,
    'gross_margin_percent', v_margin_percent,
    'reward_issued_cents', v_reward_issued,
    'funding_shortfall_cents', v_shortfall,
    'total_user_payouts_cents', v_paid,
    'provider_balances', v_providers,
    'history', v_history,
    'coins_per_usd', v_coin_rate
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.approve_withdrawal(p_withdrawal_id uuid, p_admin_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_coin_rate constant numeric := 80;
  v_user_id uuid;
  v_net_coins bigint;
  v_net_cents bigint;
  v_cleared bigint;
  v_reserved_coins bigint;
  v_reserved_cents bigint;
  v_available bigint;
begin
  if not exists (
    select 1 from public.admin_users
    where user_id = p_admin_user_id and role in ('owner', 'finance_manager')
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('earntaka_finance_cash_gate'));

  select user_id, net_coins into v_user_id, v_net_coins
  from public.withdrawals
  where id = p_withdrawal_id and status = 'pending'
  for update;
  if not found then
    raise exception 'Withdrawal not found or is not awaiting approval' using errcode = 'P0002';
  end if;

  v_net_cents := ceil(v_net_coins * 100.0 / v_coin_rate)::bigint;

  select
    coalesce(sum(amount_cents) filter (
      where transaction_type = 'provider_payment' and verification_status = 'verified'
    ), 0)
    - coalesce(sum(amount_cents) filter (where transaction_type = 'user_payout'), 0)
  into v_cleared
  from public.finance_transactions;

  select coalesce(sum(net_coins), 0) into v_reserved_coins
  from public.withdrawals where status = 'approved';
  v_reserved_cents := ceil(v_reserved_coins * 100.0 / v_coin_rate)::bigint;

  v_available := v_cleared - v_reserved_cents;
  if v_available < v_net_cents then
    raise exception 'Insufficient available cleared funds: approval requires % cents but only % cents are unreserved',
      v_net_cents, v_available using errcode = '23514';
  end if;

  update public.withdrawals set status = 'approved', updated_at = pg_catalog.now()
  where id = p_withdrawal_id;

  insert into public.audit_logs(admin_user_id, action, target_user_id, details)
  values (
    p_admin_user_id, 'withdrawal_approved', v_user_id,
    pg_catalog.jsonb_build_object(
      'withdrawal_id', p_withdrawal_id,
      'reserved_cents', v_net_cents,
      'reserved_coins', v_net_coins,
      'coins_per_usd', v_coin_rate,
      'funds_gate', 'verified_cleared_provider_payments'
    )
  );

  return pg_catalog.jsonb_build_object(
    'success', true, 'status', 'approved',
    'reserved_cents', v_net_cents,
    'remaining_available_cents', v_available - v_net_cents
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mark_withdrawal_paid(p_withdrawal_id uuid, p_admin_user_id uuid, p_payment_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_coin_rate constant numeric := 80;
  v_user_id uuid;
  v_net_coins bigint;
  v_net_cents bigint;
begin
  if not exists (
    select 1 from public.admin_users
    where user_id = p_admin_user_id and role in ('owner', 'finance_manager')
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if p_payment_reference is null
     or length(btrim(p_payment_reference)) < 3
     or length(btrim(p_payment_reference)) > 200 then
    raise exception 'Payment reference is required' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('earntaka_finance_cash_gate'));

  select user_id, net_coins
  into v_user_id, v_net_coins
  from public.withdrawals
  where id = p_withdrawal_id and status = 'approved'
  for update;

  if not found then
    raise exception 'Withdrawal must be approved and have cleared funds reserved before payment' using errcode = 'P0002';
  end if;

  v_net_cents := ceil(v_net_coins * 100.0 / v_coin_rate)::bigint;

  insert into public.finance_transactions (
    transaction_type, amount_cents, reference_id, provider_reference, notes, recorded_by
  )
  values (
    'user_payout', v_net_cents, p_withdrawal_id::text, btrim(p_payment_reference),
    'LTC user withdrawal payout', p_admin_user_id
  );

  update public.withdrawals
  set status = 'paid',
      admin_reference = btrim(p_payment_reference),
      paid_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where id = p_withdrawal_id;

  insert into public.audit_logs (admin_user_id, action, target_user_id, details)
  values (
    p_admin_user_id, 'withdrawal_marked_paid', v_user_id,
    pg_catalog.jsonb_build_object(
      'withdrawal_id', p_withdrawal_id,
      'payment_reference', btrim(p_payment_reference),
      'amount_cents', v_net_cents,
      'net_coins', v_net_coins,
      'coins_per_usd', v_coin_rate,
      'funds_gate', 'previously_reserved_cleared_provider_payments'
    )
  );

  return pg_catalog.jsonb_build_object(
    'success', true,
    'status', 'paid',
    'paid_cents', v_net_cents,
    'paid_coins', v_net_coins
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.claim_reward(p_claim_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_coin_rate constant numeric := 80;
  v_user uuid := auth.uid();
  v_claim public.reward_claims%rowtype;
  v_campaign public.reward_campaigns%rowtype;
  v_postback public.offerwall_postbacks%rowtype;
  v_provider_reward_coins bigint;
  v_gross_margin bigint;
  v_budget bigint;
  v_budget_percent numeric(5,2);
  v_monthly_cap bigint;
  v_spent_coins bigint;
  v_spent_cents bigint;
  v_campaign_spent_coins bigint;
  v_campaign_spent_cents bigint;
  v_claim_cost_cents bigint;
  v_positive_payable_coins bigint;
  v_pending_withdrawal_coins bigint;
  v_approved_withdrawal_coins bigint;
  v_cleared bigint;
  v_available_cash bigint;
begin
  if v_user is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_claim_id is null then raise exception 'Invalid reward claim' using errcode = '22023'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('earntaka_reward_claim_budget'));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('earntaka_finance_cash_gate'));

  select * into v_claim from public.reward_claims
  where id = p_claim_id and user_id = v_user;
  if not found then raise exception 'Reward claim not found' using errcode = 'P0002'; end if;

  select * into v_postback from public.offerwall_postbacks
  where id = v_claim.postback_id and user_id = v_user for update;
  if not found or v_postback.status <> 'processed' or v_postback.signature_verified is not true
     or v_postback.is_duplicate is true or v_postback.metadata->>'event_type' <> 'credit' then
    update public.reward_claims set status = 'rejected'
    where id = p_claim_id and user_id = v_user and status = 'eligible';
    return pg_catalog.jsonb_build_object('success', false, 'reason', 'offer_invalid_or_reversed');
  end if;

  select * into v_claim from public.reward_claims
  where id = p_claim_id and user_id = v_user for update;
  if not found then raise exception 'Reward claim not found' using errcode = 'P0002'; end if;
  if v_claim.status = 'claimed' then return pg_catalog.jsonb_build_object('success', true, 'already_claimed', true); end if;
  if v_claim.status <> 'eligible' then return pg_catalog.jsonb_build_object('success', false, 'reason', 'not_eligible'); end if;

  select * into v_campaign from public.reward_campaigns where id = v_claim.campaign_id for share;
  if not found or v_campaign.enabled is not true then
    return pg_catalog.jsonb_build_object('success', false, 'reason', 'campaign_disabled');
  end if;

  select coalesce(sum(coins), 0)
  into v_provider_reward_coins
  from public.ledger
  where entry_type in ('provider_reward', 'provider_reversal');

  select coalesce(sum(case when transaction_type = 'provider_accrual' then amount_cents
                           when transaction_type = 'provider_reversal' then -amount_cents else 0 end), 0)
    - ceil(v_provider_reward_coins * 100.0 / v_coin_rate)::bigint
  into v_gross_margin
  from public.finance_transactions;

  select budget_percent, monthly_cap_cents into strict v_budget_percent, v_monthly_cap
  from public.reward_budget_settings where id = 1;

  v_budget := greatest(floor(greatest(v_gross_margin, 0) * v_budget_percent / 100)::bigint, 0);
  if v_monthly_cap is not null then v_budget := least(v_budget, v_monthly_cap); end if;

  select coalesce(sum(reward_coins),0) into v_spent_coins
  from public.reward_claims
  where created_at >= date_trunc('month', now()) and status = 'claimed';
  v_spent_cents := ceil(v_spent_coins * 100.0 / v_coin_rate)::bigint;

  v_claim_cost_cents := ceil(v_claim.reward_coins * 100.0 / v_coin_rate)::bigint;
  if v_spent_cents + v_claim_cost_cents > v_budget then
    return pg_catalog.jsonb_build_object('success', false, 'reason', 'reward_budget_exhausted');
  end if;

  if v_campaign.max_budget_cents is not null then
    select coalesce(sum(reward_coins),0) into v_campaign_spent_coins
    from public.reward_claims
    where campaign_id = v_campaign.id and created_at >= date_trunc('month', now()) and status = 'claimed';
    v_campaign_spent_cents := ceil(v_campaign_spent_coins * 100.0 / v_coin_rate)::bigint;
    if v_campaign_spent_cents + v_claim_cost_cents > v_campaign.max_budget_cents then
      return pg_catalog.jsonb_build_object('success', false, 'reason', 'campaign_budget_exhausted');
    end if;
  end if;

  select coalesce(sum(amount_cents) filter (
      where transaction_type = 'provider_payment' and verification_status = 'verified'
    ),0) - coalesce(sum(amount_cents) filter (where transaction_type = 'user_payout'),0)
  into v_cleared from public.finance_transactions;

  select coalesce(sum(greatest(balance,0)),0) into v_positive_payable_coins
  from (select user_id, sum(coins) as balance from public.ledger where user_id is not null group by user_id) balances;

  select coalesce(sum(net_coins),0) into v_pending_withdrawal_coins
  from public.withdrawals where status = 'pending';
  select coalesce(sum(net_coins),0) into v_approved_withdrawal_coins
  from public.withdrawals where status = 'approved';

  v_available_cash := v_cleared
    - ceil((v_positive_payable_coins + v_pending_withdrawal_coins + v_approved_withdrawal_coins) * 100.0 / v_coin_rate)::bigint;

  if v_available_cash < v_claim_cost_cents then
    return pg_catalog.jsonb_build_object('success', false, 'reason', 'insufficient_cleared_funds');
  end if;

  update public.reward_claims set status = 'claimed', claimed_at = pg_catalog.now()
  where id = v_claim.id and status = 'eligible';
  if not found then return pg_catalog.jsonb_build_object('success', false, 'reason', 'already_processed'); end if;

  insert into public.ledger (user_id, coins, entry_type, reference_id, description)
  values (v_user, v_claim.reward_coins, 'bonus_reward', 'bonus:' || v_claim.id::text, 'EarnTaka campaign bonus reward');

  return pg_catalog.jsonb_build_object('success', true, 'coins_credited', v_claim.reward_coins);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_my_earnings_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_user uuid := auth.uid();
  v_provider_coins bigint;
  v_bonus_coins bigint;
  v_balance bigint;
  v_last_30_days bigint;
  v_paid_gross bigint;
  v_paid_net bigint;
  v_paid_fees bigint;
  v_pending_coins bigint;
  v_paid_count bigint;
  v_pending_count bigint;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select
    coalesce(sum(coins) filter (where entry_type in ('provider_reward', 'provider_reversal')), 0),
    coalesce(sum(coins) filter (where entry_type in ('bonus_reward', 'bonus_reversal')), 0),
    coalesce(sum(coins), 0),
    coalesce(sum(coins) filter (
      where entry_type in ('provider_reward', 'provider_reversal', 'bonus_reward', 'bonus_reversal')
        and created_at >= pg_catalog.now() - interval '30 days'
    ), 0)
  into v_provider_coins, v_bonus_coins, v_balance, v_last_30_days
  from public.ledger
  where user_id = v_user;

  select
    coalesce(sum(coins) filter (where status = 'paid'), 0),
    coalesce(sum(net_coins) filter (where status = 'paid'), 0),
    coalesce(sum(fee_coins) filter (where status = 'paid'), 0),
    coalesce(sum(coins) filter (where status in ('pending', 'approved')), 0),
    count(*) filter (where status = 'paid'),
    count(*) filter (where status in ('pending', 'approved'))
  into v_paid_gross, v_paid_net, v_paid_fees, v_pending_coins, v_paid_count, v_pending_count
  from public.withdrawals
  where user_id = v_user;

  return pg_catalog.jsonb_build_object(
    'coins_per_usd', 80,
    'provider_rewards_coins', v_provider_coins,
    'bonus_rewards_coins', v_bonus_coins,
    'total_rewards_coins', v_provider_coins + v_bonus_coins,
    'last_30_days_rewards_coins', v_last_30_days,
    'current_balance_coins', v_balance,
    'paid_withdrawal_coins', v_paid_gross,
    'paid_ltc_net_coins', v_paid_net,
    'paid_withdrawal_fees_coins', v_paid_fees,
    'pending_withdrawal_coins', v_pending_coins,
    'paid_withdrawal_count', v_paid_count,
    'pending_withdrawal_count', v_pending_count
  );
end;
$function$
;

revoke all on function public.get_my_earnings_summary() from public;
revoke all on function public.get_my_earnings_summary() from anon;
grant execute on function public.get_my_earnings_summary() to authenticated;
