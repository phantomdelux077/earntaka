alter table public.provider_settings
  add column if not exists status_param text not null default 'status',
  add column if not exists currency_param text not null default 'currency';