-- Grant only the columns required by the authenticated website forms.
-- Existing RLS policies continue to restrict each row to auth.uid().
GRANT UPDATE (display_name) ON TABLE public.profiles TO authenticated;
GRANT INSERT (user_id, subject, message) ON TABLE public.support_tickets TO authenticated;
GRANT INSERT (user_id, reason) ON TABLE public.account_deletion_requests TO authenticated;
