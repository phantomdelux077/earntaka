-- EarnTaka: durable notifications, provider controls, and privacy-conscious security review metadata.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  notification_type text not null check (notification_type in ('reward_credited','withdrawal_submitted','withdrawal_paid','withdrawal_rejected','support_reply')),
  title text not null,
  body text not null,
  metadata jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists user_notifications_user_created_idx
  on public.user_notifications(user_id, created_at desc);
alter table public.user_notifications enable row level security;
drop policy if exists "Read own notifications" on public.user_notifications;
create policy "Read own notifications" on public.user_notifications
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Mark own notifications read" on public.user_notifications;
create policy "Mark own notifications read" on public.user_notifications
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
grant select on public.user_notifications to authenticated;
grant update (read_at) on public.user_notifications to authenticated;

create table if not exists public.provider_settings (
  provider text primary key check (provider in ('CPX Research','Revenue Universe')),
  display_name text not null,
  enabled boolean not null default false,
  public_note text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.provider_settings enable row level security;
insert into public.provider_settings(provider, display_name, enabled, public_note)
values
 ('CPX Research','CPX Research',false,'Provider setup required before offers can be displayed.'),
 ('Revenue Universe','Revenue Universe',false,'Provider setup required before offers can be displayed.')
on conflict (provider) do nothing;

create table if not exists public.security_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in ('session_seen','withdrawal_requested')),
  observed_ip inet,
  ip_source text not null default 'unavailable',
  country_code text,
  user_agent text,
  vpn_proxy_status text not null default 'not_checked'
    check (vpn_proxy_status in ('not_checked','low_risk','review','high_risk')),
  created_at timestamptz not null default now()
);
create index if not exists security_events_user_created_idx
  on public.security_events(user_id, created_at desc);
alter table public.security_events enable row level security;
-- No client policies or grants: only trusted service-role code may write/read this table.

-- Preserve financial and partner audit history when an account is deleted by nulling its user link.
alter table public.ledger alter column user_id drop not null;
alter table public.ledger drop constraint if exists ledger_user_id_fkey;
alter table public.ledger add constraint ledger_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;
alter table public.withdrawals alter column user_id drop not null;
alter table public.withdrawals drop constraint if exists withdrawals_user_id_fkey;
alter table public.withdrawals add constraint withdrawals_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;
alter table public.provider_events drop constraint if exists provider_events_user_id_fkey;
alter table public.provider_events add constraint provider_events_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;

create or replace function private.notify_ledger_credit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if new.user_id is not null and new.coins > 0 then
    insert into public.user_notifications(user_id, notification_type, title, body, metadata)
    values (
      new.user_id, 'reward_credited', 'Coins credited',
      format('%s coins have been added to your EarnTaka wallet.', new.coins),
      jsonb_build_object('ledger_id', new.id, 'coins', new.coins,
        'entry_type', new.entry_type, 'description', new.description)
    );
  end if;
  return new;
end;
$$;
revoke all on function private.notify_ledger_credit() from public, anon, authenticated;
drop trigger if exists notify_ledger_credit on public.ledger;
create trigger notify_ledger_credit after insert on public.ledger
for each row execute function private.notify_ledger_credit();

create or replace function private.notify_withdrawal_status()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.user_notifications(user_id, notification_type, title, body, metadata)
    values (new.user_id, 'withdrawal_submitted', 'Withdrawal submitted',
      format('Your %s withdrawal request for %s coins was submitted for review.', new.method, new.coins),
      jsonb_build_object('withdrawal_id', new.id, 'method', new.method, 'coins', new.coins));
  elsif new.status is distinct from old.status and new.status = 'paid' then
    insert into public.user_notifications(user_id, notification_type, title, body, metadata)
    values (new.user_id, 'withdrawal_paid', 'Withdrawal sent',
      format('Your %s withdrawal has been marked as paid. Net payout: %s coins.', new.method, new.net_coins),
      jsonb_build_object('withdrawal_id', new.id, 'method', new.method, 'net_coins', new.net_coins));
  elsif new.status is distinct from old.status and new.status = 'rejected' then
    insert into public.user_notifications(user_id, notification_type, title, body, metadata)
    values (new.user_id, 'withdrawal_rejected', 'Withdrawal rejected — coins refunded',
      format('Your %s withdrawal was rejected. %s coins have been refunded. Reason: %s',
        new.method, new.coins, coalesce(new.rejection_reason, 'No reason provided')),
      jsonb_build_object('withdrawal_id', new.id, 'method', new.method,
        'coins_refunded', new.coins, 'reason', new.rejection_reason));
  end if;
  return new;
end;
$$;
revoke all on function private.notify_withdrawal_status() from public, anon, authenticated;
drop trigger if exists notify_withdrawal_insert on public.withdrawals;
create trigger notify_withdrawal_insert after insert on public.withdrawals
for each row execute function private.notify_withdrawal_status();
drop trigger if exists notify_withdrawal_update on public.withdrawals;
create trigger notify_withdrawal_update after update of status on public.withdrawals
for each row execute function private.notify_withdrawal_status();

create or replace function private.notify_support_reply()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if new.admin_reply is not null and btrim(new.admin_reply) <> ''
     and new.admin_reply is distinct from old.admin_reply then
    insert into public.user_notifications(user_id, notification_type, title, body, metadata)
    values (new.user_id, 'support_reply', 'Support replied to your ticket',
      left(new.admin_reply, 1000),
      jsonb_build_object('ticket_id', new.id, 'subject', new.subject, 'status', new.status));
  end if;
  return new;
end;
$$;
revoke all on function private.notify_support_reply() from public, anon, authenticated;
drop trigger if exists notify_support_reply on public.support_tickets;
create trigger notify_support_reply after update of admin_reply on public.support_tickets
for each row execute function private.notify_support_reply();
