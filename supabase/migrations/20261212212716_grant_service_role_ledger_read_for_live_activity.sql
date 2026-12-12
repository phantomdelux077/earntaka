-- The public live-activity Edge Function uses the server-only service_role key.
-- Allow that role to read ledger rows for verified public activity items.
-- RLS remains enabled and ordinary users retain their own-row policy only.
grant select on table public.ledger to service_role;
