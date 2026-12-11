-- Provider reward rates must stay below the 100 coins/USD face-value rate.
-- Defaulting new providers to 80 coins/USD leaves a 20% gross spread before costs.
alter table public.provider_settings
  alter column coins_per_unit set default 80;

alter table public.provider_settings
  add constraint provider_settings_coins_per_unit_margin_check
  check (coins_per_unit > 0 and coins_per_unit < 100);
