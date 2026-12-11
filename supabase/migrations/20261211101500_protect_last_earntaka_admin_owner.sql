create or replace function public.prevent_last_admin_owner_removal()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare v_owner_count bigint;
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    perform pg_advisory_xact_lock(hashtext('earntaka_owner_membership_guard'));
    select count(*) into v_owner_count from public.admin_users where role = 'owner';
    if v_owner_count <= 1 then
      raise exception 'The last Owner cannot be removed or demoted' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

revoke all on function public.prevent_last_admin_owner_removal() from public, anon, authenticated, service_role;
drop trigger if exists prevent_last_admin_owner_removal on public.admin_users;
create trigger prevent_last_admin_owner_removal
before update of role or delete on public.admin_users
for each row execute function public.prevent_last_admin_owner_removal();
