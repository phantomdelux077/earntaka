-- Generic, idempotent offerwall postback processing.
-- Only the server-side service role may execute these functions.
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

-- Keep the existing server API compatible, but remove its obsolete hard-coded provider allowlist.
create or replace function public.credit_provider_reward(
  p_provider text,
  p_transaction_id text,
  p_user_id uuid,
  p_coins bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.process_provider_postback(
    p_provider, p_transaction_id, p_user_id, p_coins, 'credit', null, '{}'::jsonb
  );
end;
$$;

revoke all on function public.credit_provider_reward(text,text,uuid,bigint) from public, anon, authenticated;
grant execute on function public.credit_provider_reward(text,text,uuid,bigint) to service_role;
