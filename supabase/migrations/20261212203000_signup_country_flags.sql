alter table public.profiles
  add column if not exists country_code text
  check (country_code is null or country_code ~ '^[A-Z]{2}$');

comment on column public.profiles.country_code is
  'Two-letter country code detected by Cloudflare at signup; display-only location hint, not proof of residence.';

alter table public.chat_messages
  add column if not exists sender_country_code text
  check (sender_country_code is null or sender_country_code ~ '^[A-Z]{2}$');

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  signup_country text;
begin
  signup_country := upper(coalesce(new.raw_user_meta_data ->> 'signup_country', ''));
  if signup_country !~ '^[A-Z]{2}$' then
    signup_country := null;
  end if;

  insert into public.profiles (id, display_name, country_code)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', ''),
    signup_country
  );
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

  select nullif(pg_catalog.btrim(p.display_name), ''), p.country_code
    into new.sender_name, new.sender_country_code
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

update public.chat_messages as m
set sender_country_code = p.country_code
from public.profiles as p
where p.id = m.user_id
  and m.sender_country_code is null
  and p.country_code is not null;

create or replace function private.keep_profile_signup_country()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null and new.country_code is distinct from old.country_code then
    new.country_code := old.country_code;
  end if;
  return new;
end;
$$;

revoke all on function private.keep_profile_signup_country() from public, anon, authenticated;

drop trigger if exists keep_profile_signup_country on public.profiles;
create trigger keep_profile_signup_country
before update of country_code on public.profiles
for each row execute function private.keep_profile_signup_country();
