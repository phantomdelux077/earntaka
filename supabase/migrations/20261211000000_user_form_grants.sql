-- EarnTaka authenticated form permissions.
-- RLS policies continue to restrict rows to auth.uid().
-- Keep grants column-scoped so users cannot set status/admin fields.
GRANT UPDATE (display_name)
ON TABLE public.profiles
TO authenticated;

GRANT INSERT (user_id, subject, message)
ON TABLE public.support_tickets
TO authenticated;

GRANT INSERT (user_id, reason)
ON TABLE public.account_deletion_requests
TO authenticated;
