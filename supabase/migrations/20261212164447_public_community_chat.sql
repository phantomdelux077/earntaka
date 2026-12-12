create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  sender_name text not null default 'EarnTaka member',
  sender_is_admin boolean not null default false,
  message text not null check (char_length(btrim(message)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index chat_messages_created_at_idx on public.chat_messages (created_at desc);
create index chat_messages_user_created_at_idx on public.chat_messages (user_id, created_at desc);

alter table public.chat_messages enable row level security;
revoke all on public.chat_messages from anon, public;
grant select, insert on public.chat_messages to authenticated;

create policy "Authenticated members can read community chat"
on public.chat_messages for select to authenticated
using (true);

create policy "Members can send chat messages as themselves"
on public.chat_messages for insert to authenticated
with check (user_id = (select auth.uid()));

create or replace function private.prepare_chat_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  last_message_at timestamptz;
  current_user_id uuid;
begin
  current_user_id := auth.uid();
  if current_user_id is null or new.user_id is distinct from current_user_id then
    raise exception 'You can only send messages as your signed-in account.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(current_user_id::text, 0));

  select m.created_at into last_message_at
  from public.chat_messages as m
  where m.user_id = current_user_id
  order by m.created_at desc
  limit 1;

  if last_message_at is not null and last_message_at > pg_catalog.clock_timestamp() - interval '2 seconds' then
    raise exception 'Please wait a moment before sending another message.';
  end if;

  select nullif(pg_catalog.btrim(p.display_name), '')
    into new.sender_name
  from public.profiles as p
  where p.id = current_user_id;

  if new.sender_name is null then
    new.sender_name := 'EarnTaka member';
  end if;

  new.sender_is_admin := exists (
    select 1 from public.admin_users as a where a.user_id = current_user_id
  );
  new.created_at := pg_catalog.clock_timestamp();
  new.message := pg_catalog.btrim(new.message);
  return new;
end;
$$;

revoke all on function private.prepare_chat_message() from public, anon, authenticated;

create trigger prepare_chat_message_before_insert
before insert on public.chat_messages
for each row execute function private.prepare_chat_message();

do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'chat_messages'
     ) then
    alter publication supabase_realtime add table public.chat_messages;
  end if;
end;
$$;
