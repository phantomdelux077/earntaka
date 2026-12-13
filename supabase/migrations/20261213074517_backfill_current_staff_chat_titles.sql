-- Backfill historical chat badges from the current administrator membership table.
update public.chat_messages as m
set sender_is_admin = true,
    sender_title = case a.role
      when 'owner' then 'OWNER'
      when 'finance_manager' then 'FINANCE MANAGER'
      when 'support_agent' then 'SUPPORT AGENT'
      when 'moderator' then 'MODERATOR'
      else 'ADMIN'
    end
from public.admin_users as a
where a.user_id = m.user_id;

update public.chat_messages as m
set sender_is_admin = false, sender_title = null
where m.sender_is_admin is distinct from false
  and not exists (select 1 from public.admin_users as a where a.user_id = m.user_id);
