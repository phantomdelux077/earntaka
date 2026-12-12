
create table if not exists public.reward_budget_settings (
  id smallint primary key default 1 check (id = 1),
  budget_percent numeric(5,2) not null default 15 check (budget_percent >= 0 and budget_percent <= 50),
  monthly_cap_cents bigint null check (monthly_cap_cents is null or monthly_cap_cents >= 0),
  updated_at timestamptz not null default now()
);
insert into public.reward_budget_settings (id,budget_percent,monthly_cap_cents)
values (1,15,null) on conflict (id) do nothing;

create table if not exists public.reward_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 3 and 100),
  campaign_type text not null default 'offer_threshold' check (campaign_type in ('offer_threshold')),
  min_offer_value_cents bigint not null check (min_offer_value_cents >= 1),
  reward_coins bigint not null check (reward_coins between 1 and 1000000),
  max_budget_cents bigint null check (max_budget_cents is null or max_budget_cents >= 0),
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists reward_campaigns_active_threshold_idx on public.reward_campaigns(min_offer_value_cents) where enabled=true;

create table if not exists public.reward_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid not null references public.reward_campaigns(id) on delete restrict,
  postback_id uuid not null references public.offerwall_postbacks(id) on delete restrict,
  provider text not null,
  provider_transaction_id text not null,
  offer_value_cents bigint not null check (offer_value_cents > 0),
  reward_coins bigint not null check (reward_coins > 0),
  status text not null default 'eligible' check (status in ('eligible','claimed','rejected','reversed')),
  created_at timestamptz not null default now(),
  claimed_at timestamptz null,
  reversed_at timestamptz null,
  unique(user_id,campaign_id,postback_id)
);
create index if not exists reward_claims_user_created_idx on public.reward_claims(user_id,created_at desc);
create index if not exists reward_claims_campaign_created_idx on public.reward_claims(campaign_id,created_at desc);

alter table public.reward_budget_settings enable row level security;
alter table public.reward_campaigns enable row level security;
alter table public.reward_claims enable row level security;
drop policy if exists "Public can read active reward campaigns" on public.reward_campaigns;
create policy "Public can read active reward campaigns" on public.reward_campaigns for select to anon,authenticated using(enabled=true);
drop policy if exists "Users can read own reward claims" on public.reward_claims;
create policy "Users can read own reward claims" on public.reward_claims for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.reward_budget_settings,public.reward_campaigns,public.reward_claims from anon,authenticated;
grant select on public.reward_campaigns to anon,authenticated;
grant select on public.reward_claims to authenticated;
grant all on public.reward_budget_settings,public.reward_campaigns,public.reward_claims to service_role;

create schema if not exists private;
revoke all on schema private from public,anon,authenticated;
create or replace function private.sync_reward_claims()
returns trigger language plpgsql security definer set search_path=''
as $function$
begin
  if new.status<>'processed' or new.signature_verified is not true or new.is_duplicate is true then return new; end if;
  if new.metadata->>'event_type'='reversal' then
    update public.reward_claims
    set status=case when status='claimed' then 'reversed' else 'rejected' end,reversed_at=pg_catalog.now()
    where postback_id=new.id and status in ('eligible','claimed');
    insert into public.ledger(user_id,coins,entry_type,reference_id,description)
    select rc.user_id,-rc.reward_coins,'bonus_reversal','bonus-reversal:'||rc.id::text,'Bonus reward reversed after provider reversal'
    from public.reward_claims rc
    where rc.postback_id=new.id and rc.status='reversed'
      and not exists(select 1 from public.ledger l where l.reference_id='bonus-reversal:'||rc.id::text);
    return new;
  end if;
  if new.metadata->>'event_type'='credit' and new.user_id is not null and new.payout_cents is not null and new.payout_cents>0 then
    insert into public.reward_claims(user_id,campaign_id,postback_id,provider,provider_transaction_id,offer_value_cents,reward_coins,status)
    select new.user_id,c.id,new.id,new.provider,new.provider_transaction_id,new.payout_cents,c.reward_coins,'eligible'
    from public.reward_campaigns c where c.enabled=true and c.campaign_type='offer_threshold'
      and new.payout_cents>=c.min_offer_value_cents
    on conflict(user_id,campaign_id,postback_id) do nothing;
  end if;
  return new;
end;
$function$;
drop trigger if exists trg_sync_reward_claims on public.offerwall_postbacks;
create trigger trg_sync_reward_claims after insert or update of status,metadata on public.offerwall_postbacks
for each row execute function private.sync_reward_claims();
revoke all on function private.sync_reward_claims() from public,anon,authenticated;

insert into public.reward_campaigns(name,campaign_type,min_offer_value_cents,reward_coins,enabled)
select 'Starter bonus · $1+ offer','offer_threshold',100,2,false
where not exists(select 1 from public.reward_campaigns where min_offer_value_cents=100 and name='Starter bonus · $1+ offer');
insert into public.reward_campaigns(name,campaign_type,min_offer_value_cents,reward_coins,enabled)
select 'Higher-value bonus · $5+ offer','offer_threshold',500,8,false
where not exists(select 1 from public.reward_campaigns where min_offer_value_cents=500 and name='Higher-value bonus · $5+ offer');
insert into public.reward_campaigns(name,campaign_type,min_offer_value_cents,reward_coins,enabled)
select 'Premium bonus · $10+ offer','offer_threshold',1000,20,false
where not exists(select 1 from public.reward_campaigns where min_offer_value_cents=1000 and name='Premium bonus · $10+ offer');
