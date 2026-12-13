-- Enforce unique member identities and reserve EarnTaka staff titles for verified staff accounts.
alter table public.profiles
  add column if not exists username text;

-- Give existing accounts stable, collision-free usernames before making the field required.
update public.profiles
set username = 'member_' || pg_catalog.substr(pg_catalog.replace(id::text, '-', ''), 1, 10)
where username is null or pg_catalog.btrim(username) = '';

alter table public.profiles
  alter column username set not null;

create unique index if not exists profiles_username_unique_ci
  on public.profiles (pg_catalog.lower(pg_catalog.btrim(username)));

create unique index if not exists profiles_display_name_unique_ci
  on public.profiles (pg_catalog.lower(pg_catalog.btrim(display_name)))
  where display_name is not null and pg_catalog.btrim(display_name) <> '';

create or replace function private.is_reserved_identity_name(p_value text)
returns boolean
language sql
immutable
set search_path = ''
as $function$
  select coalesce(
    pg_catalog.lower(pg_catalog.btrim(p_value)) ~
      '(^|[^a-z0-9])(admin|administrator|owner|moderator|mod|manager|staff|support|team|official|employee|operator|helpdesk|earntaka)([0-9]|[^a-z0-9]|$)',
    false
  );
$function$;

create or replace function private.enforce_profile_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_is_staff boolean := false;
begin
  new.username := pg_catalog.lower(pg_catalog.btrim(coalesce(new.username, '')));
  new.display_name := pg_catalog.btrim(coalesce(new.display_name, ''));

  if new.username !~ '^[a-z0-9][a-z0-9_]{2,19}$' then
    raise exception 'Username must be 3–20 characters and use only letters, numbers, or underscores.'
      using errcode = '22023';
  end if;

  if pg_catalog.length(new.display_name) < 2 or
     pg_catalog.length(new.display_name) > 30 or
     new.display_name !~ '^[[:alnum:] ._-]+$' then
    raise exception 'Display name must be 2–30 characters and use letters, numbers, spaces, dots, dashes, or underscores.'
      using errcode = '22023';
  end if;

  select exists (
    select 1 from public.admin_users as a where a.user_id = new.id
  ) into v_is_staff;

  if not v_is_staff and (
    private.is_reserved_identity_name(new.username) or
    private.is_reserved_identity_name(new.display_name)
  ) then
    raise exception 'This username or display name uses a protected EarnTaka staff title.'
      using errcode = '22023';
  end if;

  return new;
end;
$function$;

drop trigger if exists enforce_profile_identity on public.profiles;
create trigger enforce_profile_identity
before insert or update of username, display_name
on public.profiles
for each row execute function private.enforce_profile_identity();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  signup_country text;
  signup_username text;
  signup_name text;
begin
  signup_country := upper(coalesce(new.raw_user_meta_data ->> 'signup_country', ''));
  if signup_country !~ '^[A-Z]{2}$' then
    signup_country := null;
  end if;

  signup_username := pg_catalog.lower(pg_catalog.btrim(coalesce(new.raw_user_meta_data ->> 'username', '')));
  if signup_username = '' then
    signup_username := 'member_' || pg_catalog.substr(pg_catalog.replace(new.id::text, '-', ''), 1, 10);
  end if;

  signup_name := pg_catalog.btrim(coalesce(new.raw_user_meta_data ->> 'name', ''));
  if signup_name = '' then
    signup_name := signup_username;
  end if;

  insert into public.profiles (id, username, display_name, country_code)
  values (new.id, signup_username, signup_name, signup_country);

  return new;
end;
$function$;

create or replace function public.check_profile_identity(
  p_username text,
  p_display_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_is_staff boolean := false;
  v_username text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_username, '')));
  v_display_name text := pg_catalog.btrim(coalesce(p_display_name, ''));
begin
  if v_username !~ '^[a-z0-9][a-z0-9_]{2,19}$' then
    return jsonb_build_object('valid', false, 'reason', 'Username must be 3–20 characters and use only letters, numbers, or underscores.');
  end if;

  if pg_catalog.length(v_display_name) < 2 or
     pg_catalog.length(v_display_name) > 30 or
     v_display_name !~ '^[[:alnum:] ._-]+$' then
    return jsonb_build_object('valid', false, 'reason', 'Display name must be 2–30 characters and use letters, numbers, spaces, dots, dashes, or underscores.');
  end if;

  select exists (
    select 1 from public.admin_users as a where a.user_id = v_user_id
  ) into v_is_staff;

  if not v_is_staff and (
    private.is_reserved_identity_name(v_username) or
    private.is_reserved_identity_name(v_display_name)
  ) then
    return jsonb_build_object('valid', false, 'reason', 'Staff titles such as Admin, Owner, Moderator, Manager, and Support are reserved for EarnTaka staff.');
  end if;

  return jsonb_build_object(
    'valid', true,
    'username_available', not exists (
      select 1 from public.profiles as p
      where pg_catalog.lower(p.username) = v_username
        and p.id is distinct from v_user_id
    ),
    'display_name_available', not exists (
      select 1 from public.profiles as p
      where pg_catalog.lower(pg_catalog.btrim(p.display_name)) = pg_catalog.lower(v_display_name)
        and p.id is distinct from v_user_id
    )
  );
end;
$function$;

revoke all on function public.check_profile_identity(text, text) from public;
grant execute on function public.check_profile_identity(text, text) to anon, authenticated;

alter table public.chat_messages
  add column if not exists sender_title text;

create or replace function private.prepare_chat_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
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

  select nullif(pg_catalog.btrim(p.display_name), ''), p.country_code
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
$function$;
