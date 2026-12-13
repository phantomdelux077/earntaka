-- Do not let a former administrator keep a protected staff-style username or display name.
create or replace function private.prevent_staff_identity_removal()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_username text; v_display_name text;
begin
  select p.username, p.display_name into v_username, v_display_name
  from public.profiles as p where p.id = old.user_id;
  if private.is_reserved_identity_name(v_username) or private.is_reserved_identity_name(v_display_name) then
    raise exception 'Change this account to an ordinary username and display name before removing its EarnTaka staff access.' using errcode = '22023';
  end if;
  return old;
end;
$function$;
drop trigger if exists prevent_staff_identity_removal on public.admin_users;
create trigger prevent_staff_identity_removal
before delete on public.admin_users
for each row execute function private.prevent_staff_identity_removal();
