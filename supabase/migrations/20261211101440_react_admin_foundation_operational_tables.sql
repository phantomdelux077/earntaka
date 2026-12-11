-- EarnTaka React admin foundation: operational records remain server-written.
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  provider text not null,
  provider_transaction_id text not null,
  transaction_type text not null check (transaction_type in ('reward','reversal','adjustment','provider_payment','user_payout')),
  amount_cents bigint not null check (amount_cents >= 0),
  currency text not null default 'USD' check (currency = 'USD'),
  status text not null default 'pending' check (status in ('pending','succeeded','failed','refunded','disputed')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(provider, provider_transaction_id)
);
create index if not exists transactions_user_created_idx on public.transactions(user_id, created_at desc);
create index if not exists transactions_status_created_idx on public.transactions(status, created_at desc);

create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_offer_id text not null,
  title text not null,
  description text,
  reward_coins bigint not null default 0 check (reward_coins >= 0),
  country_codes text[] not null default '{}',
  device_targets text[] not null default '{}',
  is_active boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(provider, provider_offer_id)
);
create index if not exists offers_provider_active_idx on public.offers(provider, is_active);

create table if not exists public.offerwall_postbacks (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_transaction_id text not null,
  user_id uuid references auth.users(id) on delete set null,
  offer_id uuid references public.offers(id) on delete set null,
  reward_coins bigint not null default 0 check (reward_coins >= 0),
  payout_cents bigint check (payout_cents is null or payout_cents >= 0),
  status text not null default 'received' check (status in ('received','verified','processed','rejected','duplicate','error')),
  signature_verified boolean not null default false,
  is_duplicate boolean not null default false,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  unique(provider, provider_transaction_id)
);
create index if not exists offerwall_postbacks_received_idx on public.offerwall_postbacks(received_at desc);
create index if not exists offerwall_postbacks_status_idx on public.offerwall_postbacks(status, received_at desc);

alter table public.audit_logs
  add column if not exists before_state jsonb,
  add column if not exists after_state jsonb;

alter table public.transactions enable row level security;
alter table public.offers enable row level security;
alter table public.offerwall_postbacks enable row level security;

revoke all on table public.transactions from anon, authenticated;
revoke all on table public.offers from anon, authenticated;
revoke all on table public.offerwall_postbacks from anon, authenticated;
grant all on table public.transactions to service_role;
grant all on table public.offers to service_role;
grant all on table public.offerwall_postbacks to service_role;

comment on table public.transactions is 'Server-written transaction index; never stores payment card data.';
comment on table public.offers is 'Offerwall offer catalog synchronized and managed by trusted server actions.';
comment on table public.offerwall_postbacks is 'Offerwall callbacks accepted only after server-side provider signature verification.';
