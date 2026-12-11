-- Isolated PostgreSQL regression test for the provider launch hardening migration.
-- Runs only inside the disposable PostgreSQL service used by GitHub Actions.
\set ON_ERROR_STOP on

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;

create table public.provider_settings (
  provider text primary key,
  coins_per_unit numeric not null default 100,
  constraint provider_settings_coins_per_unit_check check (coins_per_unit > 0),
  constraint provider_settings_coins_per_unit_margin_check check (coins_per_unit > 0 and coins_per_unit < 100)
);
create table public.ledger (
  id uuid primary key default gen_random_uuid(), user_id uuid, coins bigint not null,
  entry_type text not null, reference_id text, description text, created_at timestamptz not null default now()
);
create table public.provider_events (id uuid primary key default gen_random_uuid(), provider text, provider_transaction_id text, user_id uuid, coins bigint, status text, payload jsonb, created_at timestamptz not null default now());
create table public.offerwall_postbacks (id uuid primary key default gen_random_uuid(), provider text, provider_transaction_id text, user_id uuid, reward_coins bigint, payout_cents bigint, status text, signature_verified boolean, is_duplicate boolean, received_at timestamptz not null default now(), processed_at timestamptz, metadata jsonb not null default '{}'::jsonb);
create table public.withdrawals (id uuid primary key default gen_random_uuid(), user_id uuid, coins bigint not null, method text not null, destination_encrypted text not null, fee_coins bigint not null default 0, net_coins bigint not null, status text not null default 'pending', admin_reference text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), paid_at timestamptz, rejection_reason text, request_key uuid);
create table public.security_events (id uuid primary key default gen_random_uuid(), user_id uuid, event_type text not null, observed_ip inet, ip_source text not null default 'unavailable', country_code text, user_agent text, vpn_proxy_status text not null default 'not_checked', created_at timestamptz not null default now());
create table public.withdrawal_fee_config (method text primary key, fee_coins bigint not null, enabled boolean not null default false, updated_at timestamptz not null default now());
create table public.admin_users (user_id uuid primary key, created_at timestamptz not null default now(), role text not null default 'moderator');
create table public.audit_logs (id uuid primary key default gen_random_uuid(), admin_user_id uuid, action text not null, target_user_id uuid, details jsonb, created_at timestamptz not null default now(), before_state jsonb, after_state jsonb);
create table public.finance_transactions (id uuid primary key default gen_random_uuid(), provider text, transaction_type text not null, amount_cents bigint not null, currency text not null default 'USD', provider_reference text, reference_id text, notes text, recorded_by uuid, created_at timestamptz not null default now(), payment_method text, verification_status text not null default 'not_required', received_at timestamptz, verified_by uuid, verified_at timestamptz);

grant all on all tables in schema public to service_role;
insert into public.provider_settings(provider, coins_per_unit) values ('sample', 80);
insert into public.admin_users(user_id, role) values ('00000000-0000-4000-8000-000000000001', 'owner');

-- User A has a positive spendable balance after a withdrawal reservation.
insert into public.ledger(user_id, coins, entry_type) values
  ('00000000-0000-4000-8000-000000000010', 1000, 'manual_adjustment'),
  ('00000000-0000-4000-8000-000000000010', -500, 'withdrawal_reservation');
-- User C has one reward and a partial reversal; user D has chargeback debt.
insert into public.ledger(user_id, coins, entry_type) values
  ('00000000-0000-4000-8000-000000000020', 800, 'provider_reward'),
  ('00000000-0000-4000-8000-000000000020', -200, 'provider_reversal'),
  ('00000000-0000-4000-8000-000000000030', -150, 'provider_reversal');

insert into public.finance_transactions(provider, transaction_type, amount_cents, verification_status) values
  ('sample', 'provider_accrual', 10000, 'not_required'),
  ('sample', 'provider_reversal', 1000, 'not_required'),
  ('sample', 'provider_payment', 6000, 'verified'),
  ('sample', 'provider_payment', 500, 'pending'),
  (null, 'user_payout', 1000, 'not_required');

insert into public.withdrawals(user_id, coins, method, destination_encrypted, fee_coins, net_coins, status) values
  ('00000000-0000-4000-8000-000000000010', 60, 'LTC', 'v1:test', 10, 50, 'pending'),
  ('00000000-0000-4000-8000-000000000010', 50, 'LTC', 'v1:test', 10, 40, 'approved');

\ir ../../supabase/migrations/20261212100000_provider_launch_hardening.sql

do $$
declare
  summary jsonb;
begin
  if (select coins_per_unit from public.provider_settings where provider = 'sample') <> 80 then
    raise exception 'Existing provider conversion value changed unexpectedly';
  end if;
  if (select column_default from information_schema.columns where table_schema='public' and table_name='provider_settings' and column_name='coins_per_unit') not like '%80%' then
    raise exception 'Provider conversion default is not 80';
  end if;
  if has_table_privilege('anon', 'public.ledger', 'INSERT')
     or has_table_privilege('authenticated', 'public.ledger', 'INSERT') then
    raise exception 'Client roles still have direct ledger insert privileges';
  end if;
  if not has_table_privilege('service_role', 'public.ledger', 'INSERT') then
    raise exception 'Service role lost ledger insert privileges';
  end if;
  if has_function_privilege('anon', 'public.get_finance_summary(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.get_finance_summary(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.get_finance_summary(uuid)', 'EXECUTE') then
    raise exception 'Finance summary execution grants are incorrect';
  end if;

  begin
    insert into public.provider_settings(provider, coins_per_unit) values ('invalid-rate', 100);
    raise exception 'Conversion rate of 100 was accepted';
  exception when check_violation then
    null;
  end;

  summary := public.get_finance_summary('00000000-0000-4000-8000-000000000001');
  if (summary->>'provider_accrued_cents')::bigint <> 9000
     or (summary->>'provider_received_cents')::bigint <> 6000
     or (summary->>'unverified_provider_payments_cents')::bigint <> 500
     or (summary->>'pending_revenue_cents')::bigint <> 3000
     or (summary->>'cleared_funds_cents')::bigint <> 5000
     or (summary->>'reserved_withdrawal_funds_cents')::bigint <> 40
     or (summary->>'available_funds_cents')::bigint <> 4960
     or (summary->>'user_payable_cents')::bigint <> 1190
     or (summary->>'negative_user_balance_coins')::bigint <> 150
     or (summary->>'users_with_negative_balance')::bigint <> 1
     or (summary->>'reward_issued_cents')::bigint <> 450
     or (summary->>'gross_margin_cents')::bigint <> 8550
     or (summary->>'funding_shortfall_cents')::bigint <> 0 then
    raise exception 'Finance summary regression: %', summary;
  end if;
end $$;

\echo 'Provider launch hardening migration regression tests passed.'
