alter table public.provider_settings
  add column if not exists integration_config jsonb not null default '{}'::jsonb;
alter table public.provider_settings
  add constraint provider_settings_integration_config_object
  check (jsonb_typeof(integration_config) = 'object');
