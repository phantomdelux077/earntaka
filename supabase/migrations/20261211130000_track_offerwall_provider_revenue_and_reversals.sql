-- Track signed offerwall conversions and chargebacks in the USD finance ledger.
alter table public.finance_transactions
  drop constraint if exists finance_transactions_transaction_type_check;
alter table public.finance_transactions
  add constraint finance_transactions_transaction_type_check
  check (transaction_type = any (array[
    'provider_accrual'::text,
    'provider_reversal'::text,
    'provider_payment'::text,
    'user_payout'::text
  ]));

alter table public.finance_transactions
  drop constraint if exists finance_provider_required;
alter table public.finance_transactions
  add constraint finance_provider_required
  check (
    (
      transaction_type = any (array['provider_accrual'::text,'provider_reversal'::text,'provider_payment'::text])
      and provider is not null
      and length(btrim(provider)) between 2 and 40
      and provider_reference is not null
      and length(btrim(provider_reference)) between 2 and 200
    )
    or (transaction_type = 'user_payout'::text and provider is null)
  );

create or replace function public.process_provider_postback(
  p_provider text,
  p_transaction_id text,
  p_user_id uuid,
  p_coins bigint,
  p_event_type text,
  p_payout_cents bigint default null,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.provider_events%rowtype;
  v_postback public.offerwall_postbacks%rowtype;
begin
  if p_provider is null or p_provider !~ '^[a-z0-9][a-z0-9_-]{1,39}$'
     or p_transaction_id is null or length(trim(p_transaction_id)) = 0
     or length(p_transaction_id) > 200
     or p_event_type not in ('credit', 'reversal')
     or (p_payout_cents is not null and p_payout_cents < 0)
     or jsonb_typeof(coalesce(p_metadata, '{}'::jsonb)) <> 'object' then
    raise exception 'Invalid postback details';
  end if;
  if not exists (
    select 1 from public.provider_settings ps
    where ps.provider = p_provider and ps.enabled = true
      and ps.integration_type = 'postback'
      and ps.currency = 'USD'
      and ps.integration_config->>'adapter_ready' = 'true'
  ) then
    raise exception 'Provider is not enabled for verified USD postbacks';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_provider || ':' || p_transaction_id, 0)
  );

  select * into v_event
  from public.provider_events
  where provider = p_provider and provider_transaction_id = p_transaction_id
  for update;

  if p_event_type = 'credit' then
    if p_user_id is null or p_coins is null or p_coins <= 0 or p_coins > 1000000000
       or p_payout_cents is null or p_payout_cents <= 0 then
      raise exception 'Invalid reward or USD payout details';
    end if;
    if found then
      return pg_catalog.jsonb_build_object('success', false, 'reason', 'duplicate_transaction');
    end if;

    insert into public.provider_events (
      provider, provider_transaction_id, user_id, coins, status, payload
    ) values (
      p_provider, p_transaction_id, p_user_id, p_coins, 'credited',
      pg_catalog.jsonb_build_object('source', 'verified_postback')
    );

    insert into public.ledger (
      user_id, coins, entry_type, reference_id, description
    ) values (
      p_user_id, p_coins, 'provider_reward',
      p_provider || ':' || p_transaction_id,
      'Verified offerwall reward'
    );

    insert into public.finance_transactions (
      provider, transaction_type, amount_cents, currency,
      provider_reference, reference_id, notes
    ) values (
      p_provider, 'provider_accrual', p_payout_cents, 'USD',
      p_transaction_id, p_provider || ':' || p_transaction_id,
      'Automatically recorded from a verified offerwall postback'
    );

    insert into public.offerwall_postbacks (
      provider, provider_transaction_id, user_id, reward_coins,
      payout_cents, status, signature_verified, is_duplicate,
      processed_at, metadata
    ) values (
      p_provider, p_transaction_id, p_user_id, p_coins,
      p_payout_cents, 'processed', true, false,
      pg_catalog.now(), coalesce(p_metadata, '{}'::jsonb) || '{"event_type":"credit"}'::jsonb
    ) on conflict (provider, provider_transaction_id) do update
      set user_id = excluded.user_id,
          reward_coins = excluded.reward_coins,
          payout_cents = excluded.payout_cents,
          status = 'processed',
          signature_verified = true,
          processed_at = pg_catalog.now(),
          metadata = offerwall_postbacks.metadata || excluded.metadata;

    return pg_catalog.jsonb_build_object(
      'success', true, 'event', 'credited', 'coins_credited', p_coins
    );
  end if;

  if not found then
    return pg_catalog.jsonb_build_object('success', false, 'reason', 'original_transaction_not_found');
  end if;
  if v_event.status = 'reversed' then
    return pg_catalog.jsonb_build_object('success', false, 'reason', 'duplicate_reversal');
  end if;
  if v_event.status <> 'credited' or v_event.user_id is null or coalesce(v_event.coins, 0) <= 0 then
    return pg_catalog.jsonb_build_object('success', false, 'reason', 'transaction_not_reversible');
  end if;

  select * into v_postback
  from public.offerwall_postbacks
  where provider = p_provider and provider_transaction_id = p_transaction_id
  for update;

  insert into public.ledger (
    user_id, coins, entry_type, reference_id, description
  ) values (
    v_event.user_id, -v_event.coins, 'provider_reversal',
    p_provider || ':' || p_transaction_id || ':reversal',
    'Offerwall reward reversed by provider'
  );

  if v_postback.payout_cents is not null and v_postback.payout_cents > 0 then
    insert into public.finance_transactions (
      provider, transaction_type, amount_cents, currency,
      provider_reference, reference_id, notes
    ) values (
      p_provider, 'provider_reversal', v_postback.payout_cents, 'USD',
      p_transaction_id, p_provider || ':' || p_transaction_id || ':reversal',
      'Provider revenue reversed with an offerwall chargeback'
    );
  end if;

  update public.provider_events
  set status = 'reversed',
      payload = coalesce(payload, '{}'::jsonb) || '{"reversal_received":true}'::jsonb
  where id = v_event.id;

  update public.offerwall_postbacks
  set status = 'processed',
      processed_at = pg_catalog.now(),
      signature_verified = true,
      metadata = metadata || coalesce(p_metadata, '{}'::jsonb) || '{"event_type":"reversal"}'::jsonb
  where provider = p_provider and provider_transaction_id = p_transaction_id;

  return pg_catalog.jsonb_build_object(
    'success', true, 'event', 'reversed', 'coins_reversed', v_event.coins
  );
end;
$$;

revoke all on function public.process_provider_postback(text,text,uuid,bigint,text,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.process_provider_postback(text,text,uuid,bigint,text,bigint,jsonb) to service_role;


create or replace function public.get_finance_summary(p_admin_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_received bigint;
  v_paid bigint;
  v_accrued bigint;
  v_payable bigint;
  v_available bigint;
  v_business bigint;
  v_shortfall bigint;
  v_providers jsonb;
  v_history jsonb;
begin
  if not exists (
    select 1 from public.admin_users
    where user_id = p_admin_user_id and role in ('owner','finance_manager')
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select
    coalesce(sum(amount_cents) filter (where transaction_type = 'provider_payment'),0),
    coalesce(sum(amount_cents) filter (where transaction_type = 'user_payout'),0),
    coalesce(sum(amount_cents) filter (where transaction_type = 'provider_accrual'),0)
      - coalesce(sum(amount_cents) filter (where transaction_type = 'provider_reversal'),0)
  into v_received, v_paid, v_accrued
  from public.finance_transactions;

  select coalesce(sum(coins),0) into v_payable
  from public.ledger where user_id is not null;
  v_payable := v_payable + coalesce(
    (select sum(net_coins) from public.withdrawals where status = 'pending'),0
  );
  v_available := v_received - v_paid;
  v_business := greatest(v_available - v_payable, 0);
  v_shortfall := greatest(v_payable - v_available, 0);

  select coalesce(jsonb_agg(jsonb_build_object(
    'provider', p.provider,
    'accrued_cents', p.accrued_cents,
    'received_cents', p.received_cents,
    'pending_cents', greatest(p.accrued_cents - p.received_cents, 0)
  ) order by p.provider), '[]'::jsonb)
  into v_providers
  from (
    select provider,
      coalesce(sum(amount_cents) filter (where transaction_type='provider_accrual'),0)
        - coalesce(sum(amount_cents) filter (where transaction_type='provider_reversal'),0) accrued_cents,
      coalesce(sum(amount_cents) filter (where transaction_type='provider_payment'),0) received_cents
    from public.finance_transactions
    where transaction_type in ('provider_accrual','provider_reversal','provider_payment')
    group by provider
  ) p;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_history
  from (
    select id, provider, transaction_type, amount_cents, currency,
      provider_reference, reference_id, notes, created_at
    from public.finance_transactions
    order by created_at desc limit 100
  ) t;

  return jsonb_build_object(
    'provider_accrued_cents', v_accrued,
    'provider_received_cents', v_received,
    'pending_revenue_cents', greatest(v_accrued - v_received, 0),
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
$$;

revoke all on function public.get_finance_summary(uuid) from public, anon, authenticated;
grant execute on function public.get_finance_summary(uuid) to service_role;

