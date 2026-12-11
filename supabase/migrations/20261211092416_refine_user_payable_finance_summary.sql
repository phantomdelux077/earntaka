-- Count only actual user coin balances and net pending withdrawal amounts as user liabilities.
create or replace function public.get_finance_summary(p_admin_user_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_received bigint; v_paid bigint; v_accrued bigint; v_payable bigint;
  v_available bigint; v_business bigint; v_shortfall bigint; v_providers jsonb; v_history jsonb;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     or not exists (select 1 from public.admin_users where user_id = p_admin_user_id) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select
    coalesce(sum(amount_cents) filter (where transaction_type = 'provider_payment'),0),
    coalesce(sum(amount_cents) filter (where transaction_type = 'user_payout'),0),
    coalesce(sum(amount_cents) filter (where transaction_type = 'provider_accrual'),0)
  into v_received, v_paid, v_accrued from public.finance_transactions;
  select coalesce(sum(coins),0) into v_payable from public.ledger where user_id is not null;
  v_payable := v_payable + coalesce((select sum(net_coins) from public.withdrawals where status = 'pending'),0);
  v_available := v_received - v_paid;
  v_business := greatest(v_available - v_payable, 0);
  v_shortfall := greatest(v_payable - v_available, 0);
  select coalesce(jsonb_agg(jsonb_build_object(
    'provider', p.provider, 'accrued_cents', p.accrued_cents,
    'received_cents', p.received_cents,
    'pending_cents', greatest(p.accrued_cents - p.received_cents, 0)
  ) order by p.provider), '[]'::jsonb) into v_providers
  from (
    select provider,
      coalesce(sum(amount_cents) filter (where transaction_type='provider_accrual'),0) accrued_cents,
      coalesce(sum(amount_cents) filter (where transaction_type='provider_payment'),0) received_cents
    from public.finance_transactions
    where transaction_type in ('provider_accrual','provider_payment') group by provider
  ) p;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) into v_history
  from (
    select id, provider, transaction_type, amount_cents, currency, provider_reference,
      reference_id, notes, created_at from public.finance_transactions
    order by created_at desc limit 100
  ) t;
  return jsonb_build_object(
    'provider_accrued_cents', v_accrued, 'provider_received_cents', v_received,
    'pending_revenue_cents', greatest(v_accrued - v_received, 0),
    'available_funds_cents', v_available, 'user_payable_cents', v_payable,
    'business_revenue_cents', v_business, 'funding_shortfall_cents', v_shortfall,
    'total_user_payouts_cents', v_paid, 'provider_balances', v_providers,
    'history', v_history, 'coins_per_usd', 100
  );
end;
$function$;
revoke all on function public.get_finance_summary(uuid) from public, anon, authenticated;
grant execute on function public.get_finance_summary(uuid) to service_role;
create index if not exists finance_transactions_recorded_by_idx on public.finance_transactions(recorded_by);
