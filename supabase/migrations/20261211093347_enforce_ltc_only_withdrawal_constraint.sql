alter table public.withdrawals drop constraint if exists withdrawals_method_check;

alter table public.withdrawals
  add constraint withdrawals_method_check
  check (method = 'LTC');
