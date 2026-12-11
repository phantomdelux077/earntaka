-- Provider launch hardening: conversion margin, finance reconciliation, and write boundaries.
-- Drop both existing conversion constraints before normalizing values:
-- the stricter margin constraint would otherwise reject the update from >=100 to 80.
alter table public.provider_settings
  drop constraint if exists provider_settings_coins_per_unit_check,
  drop constraint if exists provider_settings_coins_per_unit_margin_check;
update public.provider_settings
set coins_per_unit = 80
where coins_per_unit >= 100;
alter table public.provider_settings
  alter column coins_per_unit set default 80,
  add constraint provider_settings_coins_per_unit_check
  check (coins_per_unit > 0 and coins_per_unit < 100);

-- Financial writes are exclusively server-side. Users may retain SELECT access governed by existing RLS.
revoke insert, update, delete, truncate, references, trigger on table public.ledger from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.provider_events from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.offerwall_postbacks from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.withdrawals from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.provider_settings from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.security_events from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.withdrawal_fee_config from anon, authenticated;
revoke all on table public.admin_users from anon, authenticated;
revoke all on table public.audit_logs from anon, authenticated;
revoke all on table public.finance_transactions from anon, authenticated;

create or replace function public.get_finance_summary(p_admin_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_received bigint;
  v_unverified bigint;
  v_paid bigint;
  v_accrued bigint;
  v_reward_issued bigint;
  v_gross_margin bigint;
  v_margin_percent numeric;
  v_payable bigint;
  v_negative_debt bigint;
  v_negative_users bigint;
  v_cleared bigint;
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

  select coalesce(sum(coins) filter (where coins > 0), 0)
       - coalesce(sum(-coins) filter (where coins < 0), 0)
  into v_reward_issued
  from public.ledger
  where entry_type in ('provider_reward', 'provider_reversal');

  v_gross_margin := v_accrued - v_reward_issued;
  v_margin_percent := case when v_accrued > 0
    then round((v_gross_margin::numeric / v_accrued::numeric) * 100, 2)
    else null end;

  select
    coalesce(sum(greatest(user_balance, 0)), 0),
    coalesce(sum(abs(least(user_balance, 0))), 0),
    count(*) filter (where user_balance < 0)
  into v_payable, v_negative_debt, v_negative_users
  from (
    select user_id, sum(coins) as user_balance
    from public.ledger where user_id is not null group by user_id
  ) user_balances;

  v_payable := v_payable + coalesce(
    (select sum(net_coins) from public.withdrawals where status in ('pending', 'approved')), 0
  );
  v_cleared := v_received - v_paid;
  select coalesce(sum(net_coins), 0) into v_reserved
  from public.withdrawals where status = 'approved';
  v_available := v_cleared - v_reserved;
  v_business := greatest(v_cleared - v_payable, 0);
  v_shortfall := greatest(v_payable - v_cleared, 0);

  select coalesce(jsonb_agg(jsonb_build_object(
    'provider', p.provider, 'accrued_cents', p.accrued_cents,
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
    select id, provider, transaction_type, amount_cents, currency, provider_reference,
      reference_id, payment_method, notes, created_at, verification_status, received_at, verified_at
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
    'gross_margin_cents', v_gross_margin,
    'gross_margin_percent', v_margin_percent,
    'reward_issued_cents', v_reward_issued,
    'negative_user_balance_coins', v_negative_debt,
    'users_with_negative_balance', v_negative_users,
    'business_revenue_cents', v_business,
    'funding_shortfall_cents', v_shortfall,
    'total_user_payouts_cents', v_paid,
    'provider_balances', v_providers,
    'history', v_history,
    'coins_per_usd', 100
  );
end;
$function$;

revoke all on function public.get_finance_summary(uuid) from public, anon, authenticated;
grant execute on function public.get_finance_summary(uuid) to service_role;
