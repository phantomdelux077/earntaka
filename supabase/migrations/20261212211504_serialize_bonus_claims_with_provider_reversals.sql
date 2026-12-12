
create or replace function public.claim_reward(p_claim_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $function$
declare
  v_user uuid:=auth.uid(); v_claim public.reward_claims%rowtype; v_campaign public.reward_campaigns%rowtype;
  v_postback public.offerwall_postbacks%rowtype; v_gross_margin bigint; v_budget bigint;
  v_budget_percent numeric(5,2); v_monthly_cap bigint; v_spent bigint; v_campaign_spent bigint;
  v_cleared bigint; v_positive_payable bigint; v_pending_withdrawals bigint;
  v_approved_withdrawals bigint; v_available_cash bigint;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_claim_id is null then raise exception 'Invalid reward claim' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('earntaka_reward_claim_budget'));
  -- Lock the source postback before the claim row; provider reversals use the same order.
  select * into v_claim from public.reward_claims where id=p_claim_id and user_id=v_user;
  if not found then raise exception 'Reward claim not found' using errcode='P0002'; end if;
  select * into v_postback from public.offerwall_postbacks where id=v_claim.postback_id and user_id=v_user for update;
  if not found or v_postback.status<>'processed' or v_postback.signature_verified is not true
     or v_postback.is_duplicate is true or v_postback.metadata->>'event_type'<>'credit' then
    update public.reward_claims set status='rejected' where id=p_claim_id and user_id=v_user and status='eligible';
    return pg_catalog.jsonb_build_object('success',false,'reason','offer_invalid_or_reversed');
  end if;
  select * into v_claim from public.reward_claims where id=p_claim_id and user_id=v_user for update;
  if not found then raise exception 'Reward claim not found' using errcode='P0002'; end if;
  if v_claim.status='claimed' then return pg_catalog.jsonb_build_object('success',true,'already_claimed',true); end if;
  if v_claim.status<>'eligible' then return pg_catalog.jsonb_build_object('success',false,'reason','not_eligible'); end if;
  select * into v_campaign from public.reward_campaigns where id=v_claim.campaign_id for share;
  if not found or v_campaign.enabled is not true then return pg_catalog.jsonb_build_object('success',false,'reason','campaign_disabled'); end if;
  if not found or v_postback.status<>'processed' or v_postback.signature_verified is not true
     or v_postback.is_duplicate is true or v_postback.metadata->>'event_type'<>'credit' then
    update public.reward_claims set status='rejected' where id=v_claim.id;
    return pg_catalog.jsonb_build_object('success',false,'reason','offer_invalid_or_reversed');
  end if;
  select coalesce(sum(case when transaction_type='provider_accrual' then amount_cents when transaction_type='provider_reversal' then -amount_cents else 0 end),0)
    - coalesce((select sum(coins) from public.ledger where entry_type in ('provider_reward','provider_reversal')),0)
  into v_gross_margin from public.finance_transactions;
  select budget_percent,monthly_cap_cents into strict v_budget_percent,v_monthly_cap from public.reward_budget_settings where id=1;
  v_budget:=greatest(floor(greatest(v_gross_margin,0)*v_budget_percent/100)::bigint,0);
  if v_monthly_cap is not null then v_budget:=least(v_budget,v_monthly_cap); end if;
  select coalesce(sum(reward_coins),0) into v_spent from public.reward_claims
  where created_at>=date_trunc('month',now()) and status='claimed';
  if v_spent+v_claim.reward_coins>v_budget then return pg_catalog.jsonb_build_object('success',false,'reason','reward_budget_exhausted'); end if;
  if v_campaign.max_budget_cents is not null then
    select coalesce(sum(reward_coins),0) into v_campaign_spent from public.reward_claims
    where campaign_id=v_campaign.id and created_at>=date_trunc('month',now()) and status='claimed';
    if v_campaign_spent+v_claim.reward_coins>v_campaign.max_budget_cents then
      return pg_catalog.jsonb_build_object('success',false,'reason','campaign_budget_exhausted');
    end if;
  end if;
  select coalesce(sum(amount_cents) filter(where transaction_type='provider_payment' and verification_status='verified'),0)
    - coalesce(sum(amount_cents) filter(where transaction_type='user_payout'),0)
  into v_cleared from public.finance_transactions;
  select coalesce(sum(greatest(balance,0)),0) into v_positive_payable
  from (select user_id,sum(coins) balance from public.ledger where user_id is not null group by user_id) b;
  select coalesce(sum(net_coins),0) into v_pending_withdrawals from public.withdrawals where status='pending';
  select coalesce(sum(net_coins),0) into v_approved_withdrawals from public.withdrawals where status='approved';
  v_available_cash:=v_cleared-v_approved_withdrawals-v_positive_payable-v_pending_withdrawals;
  if v_available_cash<v_claim.reward_coins then return pg_catalog.jsonb_build_object('success',false,'reason','insufficient_cleared_funds'); end if;
  update public.reward_claims set status='claimed',claimed_at=pg_catalog.now() where id=v_claim.id and status='eligible';
  if not found then return pg_catalog.jsonb_build_object('success',false,'reason','already_processed'); end if;
  insert into public.ledger(user_id,coins,entry_type,reference_id,description)
  values(v_user,v_claim.reward_coins,'bonus_reward','bonus:'||v_claim.id::text,'EarnTaka campaign bonus reward');
  return pg_catalog.jsonb_build_object('success',true,'coins_credited',v_claim.reward_coins);
end;
$function$;
revoke all on function public.claim_reward(uuid) from public,anon;
grant execute on function public.claim_reward(uuid) to authenticated;
