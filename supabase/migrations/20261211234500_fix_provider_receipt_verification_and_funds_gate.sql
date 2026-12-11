-- Complete provider receipt verification and make only verified receipts fund withdrawals.
create or replace function public.verify_provider_payment(
  p_transaction_id uuid, p_admin_user_id uuid, p_decision text, p_reason text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_row public.finance_transactions%rowtype;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_user_id and role = 'owner') then
    raise exception 'Only an Owner can verify provider receipts' using errcode = '42501';
  end if;
  if p_decision not in ('verified', 'rejected') then raise exception 'Invalid receipt decision' using errcode = '22023'; end if;
  if p_decision = 'rejected' and (v_reason = '' or length(v_reason) > 500) then
    raise exception 'A rejection reason is required' using errcode = '22023';
  end if;
  select * into v_row from public.finance_transactions
  where id = p_transaction_id and transaction_type = 'provider_payment' and verification_status = 'pending'
  for update;
  if not found then raise exception 'Pending provider receipt not found or already reviewed' using errcode = 'P0002'; end if;
  update public.finance_transactions
  set verification_status = p_decision, verified_by = p_admin_user_id, verified_at = pg_catalog.now(),
      notes = case when p_decision = 'rejected' then pg_catalog.concat_ws(E'\n', nullif(notes, ''), 'Rejected: ' || v_reason) else notes end
  where id = p_transaction_id;
  insert into public.audit_logs(admin_user_id, action, details)
  values (p_admin_user_id, case when p_decision = 'verified' then 'provider_payment_verified' else 'provider_payment_rejected' end,
    pg_catalog.jsonb_build_object('finance_transaction_id', p_transaction_id, 'provider', v_row.provider,
      'amount_cents', v_row.amount_cents, 'provider_reference', v_row.provider_reference,
      'reason', case when p_decision = 'rejected' then v_reason else null end));
  return pg_catalog.jsonb_build_object('success', true, 'verification_status', p_decision);
end; $$;
revoke all on function public.verify_provider_payment(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.verify_provider_payment(uuid, uuid, text, text) to service_role;

create or replace function public.approve_withdrawal(p_withdrawal_id uuid, p_admin_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user_id uuid; v_net_coins bigint; v_cleared bigint; v_reserved bigint; v_available bigint;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_user_id and role in ('owner','finance_manager')) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('earntaka_finance_cash_gate'));
  select user_id, net_coins into v_user_id, v_net_coins from public.withdrawals
  where id = p_withdrawal_id and status = 'pending' for update;
  if not found then raise exception 'Withdrawal not found or is not awaiting approval' using errcode = 'P0002'; end if;
  select coalesce(sum(amount_cents) filter (where transaction_type = 'provider_payment' and verification_status = 'verified'),0)
    - coalesce(sum(amount_cents) filter (where transaction_type = 'user_payout'),0)
  into v_cleared from public.finance_transactions;
  select coalesce(sum(net_coins),0) into v_reserved from public.withdrawals where status = 'approved';
  v_available := v_cleared - v_reserved;
  if v_available < v_net_coins then
    raise exception 'Insufficient available cleared funds: approval requires % cents but only % cents are unreserved', v_net_coins, v_available using errcode = '23514';
  end if;
  update public.withdrawals set status = 'approved', updated_at = pg_catalog.now() where id = p_withdrawal_id;
  insert into public.audit_logs(admin_user_id, action, target_user_id, details)
  values (p_admin_user_id, 'withdrawal_approved', v_user_id,
    pg_catalog.jsonb_build_object('withdrawal_id',p_withdrawal_id,'reserved_cents',v_net_coins,'funds_gate','verified_cleared_provider_payments'));
  return pg_catalog.jsonb_build_object('success',true,'status','approved','reserved_cents',v_net_coins,'remaining_available_cents',v_available-v_net_coins);
end; $$;
revoke all on function public.approve_withdrawal(uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_withdrawal(uuid, uuid) to service_role;

create or replace function public.get_finance_summary(p_admin_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_received bigint; v_unverified bigint; v_paid bigint; v_accrued bigint;
  v_reward_issued bigint; v_gross_margin bigint; v_margin_percent numeric;
  v_payable bigint; v_cleared bigint; v_reserved bigint; v_available bigint;
  v_business bigint; v_shortfall bigint; v_providers jsonb; v_history jsonb;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_user_id and role in ('owner','finance_manager')) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select coalesce(sum(amount_cents) filter (where transaction_type='provider_payment' and verification_status='verified'),0),
    coalesce(sum(amount_cents) filter (where transaction_type='provider_payment' and verification_status='pending'),0),
    coalesce(sum(amount_cents) filter (where transaction_type='user_payout'),0),
    coalesce(sum(amount_cents) filter (where transaction_type='provider_accrual'),0)
      - coalesce(sum(amount_cents) filter (where transaction_type='provider_reversal'),0)
  into v_received,v_unverified,v_paid,v_accrued from public.finance_transactions;
  select coalesce(sum(coins),0) into v_reward_issued from public.ledger
  where entry_type in ('provider_reward','provider_reversal');
  v_gross_margin := v_accrued - v_reward_issued;
  v_margin_percent := case when v_accrued > 0 then round(v_gross_margin::numeric/v_accrued::numeric*100,2) else null end;
  select coalesce(sum(greatest(user_balance,0)),0) into v_payable from
    (select user_id,sum(coins) user_balance from public.ledger where user_id is not null group by user_id) balances;
  v_payable := v_payable + coalesce((select sum(net_coins) from public.withdrawals where status in ('pending','approved')),0);
  v_cleared := v_received-v_paid;
  select coalesce(sum(net_coins),0) into v_reserved from public.withdrawals where status='approved';
  v_available := v_cleared-v_reserved; v_business := greatest(v_cleared-v_payable,0); v_shortfall := greatest(v_payable-v_cleared,0);
  select coalesce(jsonb_agg(jsonb_build_object('provider',p.provider,'accrued_cents',p.accrued_cents,
    'received_cents',p.received_cents,'pending_cents',greatest(p.accrued_cents-p.received_cents,0)) order by p.provider),'[]'::jsonb)
  into v_providers from (
    select provider, coalesce(sum(amount_cents) filter(where transaction_type='provider_accrual'),0)
      - coalesce(sum(amount_cents) filter(where transaction_type='provider_reversal'),0) accrued_cents,
      coalesce(sum(amount_cents) filter(where transaction_type='provider_payment' and verification_status='verified'),0) received_cents
    from public.finance_transactions where transaction_type in ('provider_accrual','provider_reversal','provider_payment') group by provider
  ) p;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc),'[]'::jsonb) into v_history from (
    select id,provider,transaction_type,amount_cents,currency,provider_reference,reference_id,payment_method,notes,created_at,
      verification_status,received_at,verified_at from public.finance_transactions order by created_at desc limit 250
  ) t;
  return pg_catalog.jsonb_build_object('provider_accrued_cents',v_accrued,'provider_received_cents',v_received,
    'unverified_provider_payments_cents',v_unverified,'pending_revenue_cents',greatest(v_accrued-v_received,0),
    'cleared_funds_cents',v_cleared,'reserved_withdrawal_funds_cents',v_reserved,'available_funds_cents',v_available,
    'user_payable_cents',v_payable,'business_revenue_cents',v_business,'gross_margin_cents',v_gross_margin,
    'gross_margin_percent',v_margin_percent,'reward_issued_cents',v_reward_issued,'funding_shortfall_cents',v_shortfall,
    'total_user_payouts_cents',v_paid,'provider_balances',v_providers,'history',v_history,'coins_per_usd',100);
end; $$;
revoke all on function public.get_finance_summary(uuid) from public, anon, authenticated;
grant execute on function public.get_finance_summary(uuid) to service_role;
