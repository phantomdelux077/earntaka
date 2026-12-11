-- Service role is already enforced by EXECUTE grants; do not depend on legacy JWT role GUCs.
create or replace function public.get_finance_summary(p_admin_user_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_received bigint; v_paid bigint; v_accrued bigint; v_payable bigint; v_available bigint; v_business bigint; v_shortfall bigint; v_providers jsonb; v_history jsonb;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_user_id) then raise exception 'Not authorized' using errcode = '42501'; end if;
  select coalesce(sum(amount_cents) filter (where transaction_type='provider_payment'),0), coalesce(sum(amount_cents) filter (where transaction_type='user_payout'),0), coalesce(sum(amount_cents) filter (where transaction_type='provider_accrual'),0) into v_received,v_paid,v_accrued from public.finance_transactions;
  select coalesce(sum(coins),0) into v_payable from public.ledger where user_id is not null;
  v_payable := v_payable + coalesce((select sum(net_coins) from public.withdrawals where status='pending'),0);
  v_available := v_received-v_paid; v_business := greatest(v_available-v_payable,0); v_shortfall := greatest(v_payable-v_available,0);
  select coalesce(jsonb_agg(jsonb_build_object('provider',p.provider,'accrued_cents',p.accrued_cents,'received_cents',p.received_cents,'pending_cents',greatest(p.accrued_cents-p.received_cents,0)) order by p.provider),'[]'::jsonb) into v_providers from (select provider,coalesce(sum(amount_cents) filter(where transaction_type='provider_accrual'),0) accrued_cents,coalesce(sum(amount_cents) filter(where transaction_type='provider_payment'),0) received_cents from public.finance_transactions where transaction_type in ('provider_accrual','provider_payment') group by provider) p;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc),'[]'::jsonb) into v_history from (select id,provider,transaction_type,amount_cents,currency,provider_reference,reference_id,notes,created_at from public.finance_transactions order by created_at desc limit 100) t;
  return jsonb_build_object('provider_accrued_cents',v_accrued,'provider_received_cents',v_received,'pending_revenue_cents',greatest(v_accrued-v_received,0),'available_funds_cents',v_available,'user_payable_cents',v_payable,'business_revenue_cents',v_business,'funding_shortfall_cents',v_shortfall,'total_user_payouts_cents',v_paid,'provider_balances',v_providers,'history',v_history,'coins_per_usd',100);
end;
$function$;
revoke all on function public.get_finance_summary(uuid) from public,anon,authenticated;
grant execute on function public.get_finance_summary(uuid) to service_role;
create or replace function public.mark_withdrawal_paid(p_withdrawal_id uuid,p_admin_user_id uuid,p_payment_reference text)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_user_id uuid; v_net_coins bigint; v_available bigint;
begin
  if not exists(select 1 from public.admin_users where user_id=p_admin_user_id) then raise exception 'Not authorized' using errcode='42501'; end if;
  if p_payment_reference is null or length(btrim(p_payment_reference))<3 or length(btrim(p_payment_reference))>200 then raise exception 'Payment reference is required' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtext('earntaka_finance_cash_gate'));
  select user_id,net_coins into v_user_id,v_net_coins from public.withdrawals where id=p_withdrawal_id and status='pending' for update;
  if not found then raise exception 'Withdrawal not found or already processed' using errcode='P0002'; end if;
  select coalesce(sum(amount_cents) filter(where transaction_type='provider_payment'),0)-coalesce(sum(amount_cents) filter(where transaction_type='user_payout'),0) into v_available from public.finance_transactions;
  if v_available<v_net_coins then raise exception 'Insufficient cleared funds: payout requires % cents but only % cents are available',v_net_coins,v_available using errcode='23514'; end if;
  insert into public.finance_transactions(transaction_type,amount_cents,reference_id,provider_reference,notes,recorded_by) values('user_payout',v_net_coins,p_withdrawal_id::text,btrim(p_payment_reference),'LTC user withdrawal payout',p_admin_user_id);
  update public.withdrawals set status='paid',admin_reference=btrim(p_payment_reference),paid_at=now(),updated_at=now() where id=p_withdrawal_id;
  insert into public.audit_logs(admin_user_id,action,target_user_id,details) values(p_admin_user_id,'withdrawal_marked_paid',v_user_id,jsonb_build_object('withdrawal_id',p_withdrawal_id,'payment_reference',btrim(p_payment_reference),'amount_cents',v_net_coins,'funds_gate','cleared_provider_payments'));
  return jsonb_build_object('success',true,'status','paid','paid_cents',v_net_coins,'remaining_available_cents',v_available-v_net_coins);
end;
$function$;
revoke all on function public.mark_withdrawal_paid(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.mark_withdrawal_paid(uuid,uuid,text) to service_role;
