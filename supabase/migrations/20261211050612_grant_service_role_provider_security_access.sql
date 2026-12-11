-- Explicit service-role grants for the private admin/security tables.
grant select, update on public.provider_settings to service_role;
grant select, insert on public.security_events to service_role;
