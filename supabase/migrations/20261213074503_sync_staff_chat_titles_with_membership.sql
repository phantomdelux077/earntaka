-- Keep public community-chat staff badges synchronized with current verified admin membership.
create or replace function private.sync_chat_staff_title()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_title text;
begin
  if tg_op = 'DELETE' then
    update public.chat_messages set sender_is_admin = false, sender_title = null
    where user_id = old.user_id;
    return old;
  end if;
  v_title := case new.role
    when 'owner' then 'OWNER'
    when 'finance_manager' then 'FINANCE MANAGER'
    when 'support_agent' then 'SUPPORT AGENT'
    when 'moderator' then 'MODERATOR'
    else 'ADMIN'
  end;
  update public.chat_messages set sender_is_admin = true, sender_title = v_title
  where user_id = new.user_id;
  return new;
end;
$function$;
drop trigger if exists sync_chat_staff_title_after_membership_change on public.admin_users;
create trigger sync_chat_staff_title_after_membership_change
after insert or update of role or delete on public.admin_users
for each row execute function private.sync_chat_staff_title();
