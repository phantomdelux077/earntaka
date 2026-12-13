-- Allow the owner to slow the continuous live activity ticker down to five minutes per loop.
alter table public.site_presentation_settings
  alter column ticker_speed_ms set default 60000;

alter table public.site_presentation_settings
  drop constraint if exists site_presentation_settings_ticker_speed_ms_check;

alter table public.site_presentation_settings
  add constraint site_presentation_settings_ticker_speed_ms_check
  check (ticker_speed_ms between 12000 and 300000);

-- Move installations still using the original default to a slower starting speed.
update public.site_presentation_settings
set ticker_speed_ms = 60000
where ticker_speed_ms = 28000;
