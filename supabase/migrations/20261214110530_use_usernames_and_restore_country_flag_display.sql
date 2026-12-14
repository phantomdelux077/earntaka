-- Use usernames as the only public identity; retain display_name only as a legacy compatibility column.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  signup_country text;
  signup_username text;
begin
  signup_country := upper(coalesce(new.raw_user_meta_data ->> 'signup_country', ''));
  if signup_country !~ '^[A-Z]{2}$' then
    signup_country := null;
  end if;

  signup_username := pg_catalog.lower(pg_catalog.btrim(coalesce(new.raw_user_meta_data ->> 'username', '')));
  if signup_username = '' then
    signup_username := 'member_' || pg_catalog.substr(pg_catalog.replace(new.id::text, '-', ''), 1, 10);
  end if;

  insert into public.profiles (id, username, display_name, country_code)
  values (new.id, signup_username, signup_username, signup_country);

  return new;
end;
$$;

create or replace function private.prepare_chat_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  last_message_at timestamptz;
  current_user_id uuid;
  admin_role text;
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

  select nullif(pg_catalog.btrim(p.username), ''), p.country_code
    into new.sender_name, new.sender_country_code
  from public.profiles as p
  where p.id = current_user_id;

  if new.sender_name is null then
    new.sender_name := 'EarnTaka member';
  end if;

  select a.role into admin_role
  from public.admin_users as a
  where a.user_id = current_user_id;

  new.sender_is_admin := admin_role is not null;
  new.sender_title := case admin_role
    when 'owner' then 'OWNER'
    when 'finance_manager' then 'FINANCE MANAGER'
    when 'support_agent' then 'SUPPORT AGENT'
    when 'moderator' then 'MODERATOR'
    else case when admin_role is not null then 'ADMIN' else null end
  end;
  new.created_at := pg_catalog.clock_timestamp();
  new.message := pg_catalog.btrim(new.message);
  return new;
end;
$$;

update public.chat_messages as m
set sender_name = coalesce(nullif(pg_catalog.btrim(p.username), ''), 'EarnTaka member'),
    sender_country_code = coalesce(m.sender_country_code, p.country_code)
from public.profiles as p
where p.id = m.user_id;
