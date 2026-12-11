-- Add a separate approval step that reserves cleared provider funds before LTC is sent.
-- Pending requests do not reserve cash; approved requests do. The finance gate is
-- serialized so concurrent approvals cannot promise the same cleared funds twice.

-- Permit the new approval notification type used by the withdrawal status trigger.
alter table public.user_notifications
  drop constraint if exists user_notifications_notification_type_check;
alter table public.user_notifications
  add constraint user_notifications_notification_type_check
  check (notification_type = any (array[
    'reward_credited'::text,
    'withdrawal_submitted'::text,
    'withdrawal_approved'::text,
    'withdrawal_paid'::text,
    'withdrawal_rejected'::text,
    'support_reply'::text
  ]));

-- A Litecoin transaction ID must not be reused to mark two different withdrawals as paid.
create unique index if not exists finance_user_payout_txid_unique
  on public.finance_transactions(provider_reference)
  where transaction_type = 'user_payout' and provider_reference is not null;

-- Notify members when an admin approves a withdrawal; approval reserves funds but does not mean LTC was sent.
create or replace function private.notify_withdrawal_status()
returns trigger
language plpgsql
security definer
set search_path = 'pg_catalog'
as $notify$
begin
  if tg_op = 'INSERT' then
    insert into public.user_notifications(user_id, notification_type, title, body, metadata)
    values (
      new.user_id, 'withdrawal_submitted', 'Withdrawal submitted',
      format('Your %s withdrawal request for %s coins was submitted for review.', new.method, new.coins),
      jsonb_build_object('withdrawal_id', new.id, 'method', new.method, 'coins', new.coins)
    );
  elsif new.status is distinct from old.status and new.status = 'approved' then
    insert into public.user_notifications(user_id, notification_type, title, body, metadata)
    values (
      new.user_id, 'withdrawal_approved', 'Withdrawal approved — LTC payment pending',
      format('Your %s withdrawal for %s coins has been approved. Cleared funds are reserved and LTC payment is being processed manually.', new.method, new.net_coins),
      jsonb_build_object('withdrawal_id', new.id, 'method', new.method, 'net_coins', new.net_coins)
    );
  elsif new.status is distinct from old.status and new.status = 'paid' then
    insert into public.user_notifications(user_id, notification_type, title, body, metadata)
    values (
      new.user_id, 'withdrawal_paid', 'Withdrawal sent',
      format('Your %s withdrawal has been marked as paid. Net payout: %s coins.', new.method, new.net_coins),
      jsonb_build_object('withdrawal_id', new.id, 'method', new.method, 'net_coins', new.net_coins)
    );
  elsif new.status is distinct from old.status and new.status = 'rejected' then
    insert into public.user_notifications(user_id, notification_type, title, body, metadata)
    values (
      new.user_id, 'withdrawal_rejected', 'Withdrawal rejected — coins refunded',
      format('Your %s withdrawal was rejected. %s coins have been refunded. Reason: %s',
        new.method, new.coins, coalesce(new.rejection_reason, 'No reason provided')),
      jsonb_build_object('withdrawal_id', new.id, 'method', new.method,
        'coins_refunded', new.coins, 'reason', new.rejection_reason)
    );
  end if;
  return new;
end;
$notify$;

create or replace function public.approve_withdrawal(
  p_withdrawal_id uuid,
  p_admin_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_net_coins bigint;
  v_cleared bigint;
  v_reserved bigint;
  v_available bigint;
begin
  if not exists (
    select 1 from public.admin_users
    where user_id = p_admin_user_id and role in ('owner', 'finance_manager')
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('earntaka_finance_cash_gate'));

  select user_id, net_coins
  into v_user_id, v_net_coins
  from public.withdrawals
  where id = p_withdrawal_id and status = 'pending'
  for update;

  if not found then
    raise exception 'Withdrawal not found or is not awaiting approval' using errcode = 'P0002';
  end if;

  select
    coalesce(sum(amount_cents) filter (where transaction_type = 'provider_payment'), 0)
    - coalesce(sum(amount_cents) filter (where transaction_type = 'user_payout'), 0)
  into v_cleared
  from public.finance_transactions;

  select coalesce(sum(net_coins), 0)
  into v_reserved
  from public.withdrawals
  where status = 'approved';

  v_available := v_cleared - v_reserved;
  if v_available < v_net_coins then
    raise exception 'Insufficient available cleared funds: approval requires % cents but only % cents are unreserved',
      v_net_coins, v_available using errcode = '23514';
  end if;

  update public.withdrawals
  set status = 'approved', updated_at = pg_catalog.now()
  where id = p_withdrawal_id;

  insert into public.audit_logs (admin_user_id, action, target_user_id, details)
  values (
    p_admin_user_id, 'withdrawal_approved', v_user_id,
    pg_catalog.jsonb_build_object(
      'withdrawal_id', p_withdrawal_id,
      'reserved_cents', v_net_coins,
      'funds_gate', 'cleared_provider_payments'
    )
  );

  return pg_catalog.jsonb_build_object(
    'success', true,
    'status', 'approved',
    'reserved_cents', v_net_coins,
    'remaining_available_cents', v_available - v_net_coins
  );
end;
$$;

create or replace function public.mark_withdrawal_paid(
  p_withdrawal_id uuid,
  p_admin_user_id uuid,
  p_payment_reference text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_net_coins bigint;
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

  insert into public.finance_transactions (
    transaction_type, amount_cents, reference_id, provider_reference, notes, recorded_by
  )
  values (
    'user_payout', v_net_coins, p_withdrawal_id::text, btrim(p_payment_reference),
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
      'amount_cents', v_net_coins,
      'funds_gate', 'previously_reserved_cleared_provider_payments'
    )
  );

  return pg_catalog.jsonb_build_object(
    'success', true,
    'status', 'paid',
    'paid_cents', v_net_coins
  );
end;
$$;

create or replace function public.reject_withdrawal(
  p_withdrawal_id uuid,
  p_admin_user_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_coins bigint;
  v_reason text;
begin
  if not exists (
    select 1 from public.admin_users
    where user_id = p_admin_user_id and role in ('owner', 'finance_manager')
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  v_reason := btrim(coalesce(p_reason, ''));
  if v_reason = '' or length(v_reason) > 500 then
    raise exception 'Rejection reason is required' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('earntaka_finance_cash_gate'));

  update public.withdrawals
  set status = 'rejected', rejection_reason = v_reason, updated_at = pg_catalog.now()
  where id = p_withdrawal_id and status in ('pending', 'approved')
  returning user_id, coins into v_user_id, v_coins;

  if not found then
    raise exception 'Withdrawal not found or already processed' using errcode = 'P0002';
  end if;

  insert into public.ledger (user_id, coins, entry_type, reference_id, description)
  values (
    v_user_id, v_coins, 'withdrawal_refund', p_withdrawal_id::text,
    'Refund for rejected withdrawal'
  );

  insert into public.audit_logs (admin_user_id, action, target_user_id, details)
  values (
    p_admin_user_id, 'withdrawal_rejected', v_user_id,
    pg_catalog.jsonb_build_object(
      'withdrawal_id', p_withdrawal_id,
      'coins_refunded', v_coins,
      'reason', v_reason
    )
  );

  return pg_catalog.jsonb_build_object('success', true, 'refunded_coins', v_coins);
end;
$$;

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
    coalesce(sum(amount_cents) filter (where transaction_type = 'provider_payment'), 0),
    coalesce(sum(amount_cents) filter (where transaction_type = 'user_payout'), 0),
    coalesce(sum(amount_cents) filter (where transaction_type = 'provider_accrual'), 0)
      - coalesce(sum(amount_cents) filter (where transaction_type = 'provider_reversal'), 0)
  into v_received, v_paid, v_accrued
  from public.finance_transactions;

  select coalesce(sum(greatest(user_balance, 0)), 0)
  into v_payable
  from (
    select user_id, sum(coins) as user_balance
    from public.ledger
    where user_id is not null
    group by user_id
  ) user_balances;

  v_payable := v_payable + coalesce(
    (select sum(coins) from public.withdrawals where status in ('pending', 'approved')),
    0
  );

  v_cleared := v_received - v_paid;
  select coalesce(sum(net_coins), 0)
  into v_reserved
  from public.withdrawals
  where status = 'approved';

  v_available := v_cleared - v_reserved;
  v_business := greatest(v_cleared - v_payable, 0);
  v_shortfall := greatest(v_payable - v_cleared, 0);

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
      coalesce(sum(amount_cents) filter (where transaction_type = 'provider_payment'), 0) received_cents
    from public.finance_transactions
    where transaction_type in ('provider_accrual', 'provider_reversal', 'provider_payment')
    group by provider
  ) p;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
  into v_history
  from (
    select id, provider, transaction_type, amount_cents, currency,
      provider_reference, reference_id, notes, created_at
    from public.finance_transactions
    order by created_at desc
    limit 100
  ) t;

  return pg_catalog.jsonb_build_object(
    'provider_accrued_cents', v_accrued,
    'provider_received_cents', v_received,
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
$$;

revoke all on function public.approve_withdrawal(uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_withdrawal(uuid, uuid) to service_role;
revoke all on function public.mark_withdrawal_paid(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mark_withdrawal_paid(uuid, uuid, text) to service_role;
revoke all on function public.reject_withdrawal(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reject_withdrawal(uuid, uuid, text) to service_role;
revoke all on function public.get_finance_summary(uuid) from public, anon, authenticated;
grant execute on function public.get_finance_summary(uuid) to service_role;
