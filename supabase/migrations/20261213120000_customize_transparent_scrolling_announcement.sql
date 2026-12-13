-- Configurable transparent, horizontally scrolling public announcement.
alter table public.site_presentation_settings
  add column if not exists announcement_background_color text not null default 'transparent',
  add column if not exists announcement_text_color text not null default '#f0fdf4',
  add column if not exists announcement_font_size_px integer not null default 14,
  add column if not exists announcement_font_weight integer not null default 700,
  add column if not exists announcement_font_family text not null default 'inherit',
  add column if not exists announcement_height_px integer not null default 42,
  add column if not exists announcement_speed_ms integer not null default 28000,
  add column if not exists announcement_border_color text not null default 'transparent',
  add column if not exists announcement_border_radius_px integer not null default 0;

alter table public.site_presentation_settings
  drop constraint if exists site_presentation_settings_announcement_background_color_check,
  drop constraint if exists site_presentation_settings_announcement_text_color_check,
  drop constraint if exists site_presentation_settings_announcement_border_color_check,
  drop constraint if exists site_presentation_settings_announcement_font_size_px_check,
  drop constraint if exists site_presentation_settings_announcement_font_weight_check,
  drop constraint if exists site_presentation_settings_announcement_font_family_check,
  drop constraint if exists site_presentation_settings_announcement_height_px_check,
  drop constraint if exists site_presentation_settings_announcement_speed_ms_check,
  drop constraint if exists site_presentation_settings_announcement_border_radius_px_check;

alter table public.site_presentation_settings
  add constraint site_presentation_settings_announcement_background_color_check
    check (announcement_background_color = 'transparent' or announcement_background_color ~ '^#[0-9A-Fa-f]{6}$'),
  add constraint site_presentation_settings_announcement_text_color_check
    check (announcement_text_color = 'transparent' or announcement_text_color ~ '^#[0-9A-Fa-f]{6}$'),
  add constraint site_presentation_settings_announcement_border_color_check
    check (announcement_border_color = 'transparent' or announcement_border_color ~ '^#[0-9A-Fa-f]{6}$'),
  add constraint site_presentation_settings_announcement_font_size_px_check
    check (announcement_font_size_px between 10 and 32),
  add constraint site_presentation_settings_announcement_font_weight_check
    check (announcement_font_weight between 400 and 900),
  add constraint site_presentation_settings_announcement_font_family_check
    check (announcement_font_family in ('inherit','Arial','Georgia','Inter','Outfit','system-ui')),
  add constraint site_presentation_settings_announcement_height_px_check
    check (announcement_height_px between 24 and 100),
  add constraint site_presentation_settings_announcement_speed_ms_check
    check (announcement_speed_ms between 8000 and 90000),
  add constraint site_presentation_settings_announcement_border_radius_px_check
    check (announcement_border_radius_px between 0 and 40);
