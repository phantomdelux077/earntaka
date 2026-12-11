-- Dynamic EarnTaka offerwall provider registry. Credentials are encrypted by the admin Edge Function.
alter table public.provider_settings
  drop constraint if exists provider_settings_provider_check;
alter table public.provider_settings
  add column if not exists website_url text,
  add column if not exists integration_type text not null default 'postback' check (integration_type in ('postback','manual','api')),
  add column if not exists currency text not null default 'USD',
  add column if not exists coins_per_unit numeric(18,4) not null default 100 check (coins_per_unit > 0),
  add column if not exists user_id_param text not null default 'user_id',
  add column if not exists transaction_id_param text not null default 'transaction_id',
  add column if not exists amount_param text not null default 'amount',
  add column if not exists signature_param text not null default 'signature',
  add column if not exists credentials_encrypted text;
-- The preloaded CPX/Revenue Universe rows were placeholders, not configured integrations.
delete from public.provider_settings where provider in ('CPX Research','Revenue Universe');
-- Finance history remains intact; allow new provider IDs for future receipts/accruals.
alter table public.finance_transactions drop constraint if exists finance_provider_required;
alter table public.finance_transactions add constraint finance_provider_required check (
  (transaction_type in ('provider_accrual','provider_payment') and provider is not null
    and length(btrim(provider)) between 2 and 40 and provider_reference is not null
    and length(btrim(provider_reference)) between 2 and 200)
  or (transaction_type = 'user_payout' and provider is null)
);
