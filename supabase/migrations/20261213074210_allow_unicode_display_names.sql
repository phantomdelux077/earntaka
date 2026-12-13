-- Preserve Unicode display names (including Bangla) while blocking control and unsafe ASCII punctuation.
create or replace function private.enforce_profile_identity()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_is_staff boolean := false;
begin
  new.username := pg_catalog.lower(pg_catalog.btrim(coalesce(new.username, '')));
  new.display_name := pg_catalog.btrim(coalesce(new.display_name, ''));
  if new.username !~ '^[a-z0-9][a-z0-9_]{2,19}$' then
    raise exception 'Username must be 3–20 characters and use only letters, numbers, or underscores.' using errcode = '22023';
  end if;
  if pg_catalog.length(new.display_name) < 2 or pg_catalog.length(new.display_name) > 30 or
     new.display_name ~ '[[:cntrl:]]' or
     pg_catalog.regexp_replace(new.display_name, '[._-]', '', 'g') ~ '[[:punct:]]' then
    raise exception 'Display name must be 2–30 characters and use letters, numbers, spaces, dots, dashes, or underscores.' using errcode = '22023';
  end if;
  select exists(select 1 from public.admin_users as a where a.user_id = new.id) into v_is_staff;
  if not v_is_staff and (private.is_reserved_identity_name(new.username) or private.is_reserved_identity_name(new.display_name)) then
    raise exception 'This username or display name uses a protected EarnTaka staff title.' using errcode = '22023';
  end if;
  return new;
end;
$function$;

create or replace function public.check_profile_identity(p_username text, p_display_name text)
returns jsonb language plpgsql security definer set search_path = ''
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
  if pg_catalog.length(v_display_name) < 2 or pg_catalog.length(v_display_name) > 30 or
     v_display_name ~ '[[:cntrl:]]' or
     pg_catalog.regexp_replace(v_display_name, '[._-]', '', 'g') ~ '[[:punct:]]' then
    return jsonb_build_object('valid', false, 'reason', 'Display name must be 2–30 characters and use letters, numbers, spaces, dots, dashes, or underscores.');
  end if;
  select exists(select 1 from public.admin_users as a where a.user_id = v_user_id) into v_is_staff;
  if not v_is_staff and (private.is_reserved_identity_name(v_username) or private.is_reserved_identity_name(v_display_name)) then
    return jsonb_build_object('valid', false, 'reason', 'Staff titles such as Admin, Owner, Moderator, Manager, and Support are reserved for EarnTaka staff.');
  end if;
  return jsonb_build_object(
    'valid', true,
    'username_available', not exists(select 1 from public.profiles as p where pg_catalog.lower(p.username) = v_username and p.id is distinct from v_user_id),
    'display_name_available', not exists(select 1 from public.profiles as p where pg_catalog.lower(pg_catalog.btrim(p.display_name)) = pg_catalog.lower(v_display_name) and p.id is distinct from v_user_id)
  );
end;
$function$;
