-- Add indexes for foreign keys used by provider postback history and cleanup joins.
-- This avoids full scans when related users or offers are deleted or queried.
create index if not exists offerwall_postbacks_user_id_idx
  on public.offerwall_postbacks (user_id);

create index if not exists offerwall_postbacks_offer_id_idx
  on public.offerwall_postbacks (offer_id);
