-- Register the dedicated TimeWall offerwall adapter. It remains disabled until
-- the publisher adds an approved placement ID and the private Postback Hash secret.
insert into public.provider_settings (
  provider, display_name, website_url, enabled, integration_type, currency,
  coins_per_unit, user_id_param, transaction_id_param, amount_param,
  signature_param, status_param, currency_param, public_note, integration_config
) values (
  'timewall', 'TimeWall', 'https://timewall.io', false, 'postback', 'USD',
  80, 'user', 'txid', 'amount', 'hash', 'type', '',
  'Pending TimeWall site approval and placement credentials. Rewards are credited only after a verified TimeWall redeem postback.',
  jsonb_build_object(
    'publisher_id', '',
    'offerwall_url_template', 'https://timewall.io/users/login?oid={publisher_id}&uid={user_id}',
    'signature_algorithm', 'sha256_concat',
    'signature_header', '',
    'success_value', 'credit',
    'reversal_value', 'chargeback',
    'revenue_param', 'revenue',
    'original_txid_param', 'original_txid',
    'approval_status', 'pending_approval',
    'allowed_ips', '[]'::jsonb,
    'adapter_ready', false
  )
)
on conflict (provider) do nothing;
