-- Finance receipt verification and provider-independent manual entries.
alter table public.finance_transactions
  add column if not exists verification_status text,
  add column if not exists received_at timestamptz,
  add column if not exists verified_by uuid references auth.users(id) on delete set null,
  add column if not exists verified_at timestamptz;

update public.finance_transactions
set verification_status = case when transaction_type = 'provider_payment' then 'pending' else 'not_required' end
where verification_status is null;

alter table public.finance_transactions
  alter column verification_status set default 'not_required',
  alter column verification_status set not null;

alter table public.finance_transactions drop constraint if exists finance_transactions_verification_status_check;
alter table public.finance_transactions add constraint finance_transactions_verification_status_check
  check (verification_status in ('not_required','pending','verified','rejected'));

alter table public.finance_transactions drop constraint if exists finance_provider_payment_verification_check;
alter table public.finance_transactions add constraint finance_provider_payment_verification_check
  check (
    (transaction_type = 'provider_payment' and verification_status in ('pending','verified','rejected'))
    or (transaction_type <> 'provider_payment' and verification_status = 'not_required')
  );

update public.finance_transactions set received_at = created_at
where transaction_type = 'provider_payment' and received_at is null;

create index if not exists finance_payment_verification_idx
  on public.finance_transactions (verification_status, created_at desc)
  where transaction_type = 'provider_payment';

create or replace function public.get_finance_summary(p_admin_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_received bigint;
  v_unverified bigint;
  v_paid bigint;
  v_accrued bigint;
  v_payable bigint;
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

  select coalesce(sum(greatest(user_balance, 0)), 0)
  into v_payable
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
