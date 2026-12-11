-- The admin Edge Function uses the server-only service_role key.
-- Allow it to read the notification feed without granting access to anon.
grant select on table public.user_notifications to service_role;
