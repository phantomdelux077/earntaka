revoke select on table public.offerwall_postbacks from authenticated;
grant select (id, provider, reward_coins, status, received_at, metadata) on table public.offerwall_postbacks to authenticated;
