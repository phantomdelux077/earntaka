-- Public presentation settings: announcement banner and activity ticker controls.
create table if not exists public.site_presentation_settings (
  id smallint primary key default 1 check (id = 1),
  announcement_text text not null default '',
  announcement_color text not null default '#16a34a'
    check (announcement_color ~ '^#[0-9A-Fa-f]{6}$'),
  announcement_active boolean not null default false,
  ticker_speed_ms integer not null default 28000
    check (ticker_speed_ms between 12000 and 90000),
  live_activity_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.site_presentation_settings (id) values (1) on conflict (id) do nothing;
alter table public.site_presentation_settings enable row level security;
drop policy if exists "Public can read presentation settings" on public.site_presentation_settings;
create policy "Public can read presentation settings"
  on public.site_presentation_settings for select to anon, authenticated using (true);
revoke all on table public.site_presentation_settings from anon, authenticated;
grant select on table public.site_presentation_settings to anon, authenticated;
grant all on table public.site_presentation_settings to service_role;
