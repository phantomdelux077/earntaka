-- Allow the trusted admin Edge Function to manage provider settings.
-- Browser roles must never access provider credentials or configuration directly.
revoke all on table public.provider_settings from anon, authenticated;
grant select, insert, update, delete on table public.provider_settings to service_role;
