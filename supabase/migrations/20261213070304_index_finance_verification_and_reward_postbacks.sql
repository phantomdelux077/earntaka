-- Cover foreign keys used by finance verification and reward postback references.
-- These indexes improve joins and avoid scans during referenced-row maintenance.
create index if not exists finance_transactions_verified_by_idx
  on public.finance_transactions (verified_by);

create index if not exists reward_claims_postback_id_idx
  on public.reward_claims (postback_id);
