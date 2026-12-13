-- Admin-only aggregate analytics; service-role invocation from the authenticated admin Edge Function.

CREATE OR REPLACE FUNCTION public.get_admin_analytics(p_admin_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role text;
  v_total_users bigint;
  v_total_completions bigint;
  v_total_credited_coins bigint;
  v_last_30_days_completions bigint;
  v_last_30_days_credited_coins bigint;
  v_pending_withdrawals bigint;
  v_approved_withdrawals bigint;
  v_paid_withdrawals bigint;
  v_daily_activity jsonb;
begin
  select role into v_role from public.admin_users where user_id = p_admin_user_id;
  if not found then raise exception 'Not authorized' using errcode = '42501'; end if;

  select count(*) into v_total_users from public.profiles;

  select
    count(*) filter (where status = 'credited'),
    coalesce(sum(coins) filter (where status = 'credited'), 0),
    count(*) filter (where status = 'credited' and created_at >= pg_catalog.now() - interval '30 days'),
    coalesce(sum(coins) filter (where status = 'credited' and created_at >= pg_catalog.now() - interval '30 days'), 0)
  into v_total_completions, v_total_credited_coins, v_last_30_days_completions, v_last_30_days_credited_coins
  from public.provider_events;

  if v_role in ('owner', 'finance_manager') then
    select
      count(*) filter (where status = 'pending'),
      count(*) filter (where status = 'approved'),
      count(*) filter (where status = 'paid')
    into v_pending_withdrawals, v_approved_withdrawals, v_paid_withdrawals
    from public.withdrawals;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'date', to_char(days.day_bucket, 'YYYY-MM-DD'),
    'completions', coalesce(d.completions, 0),
    'credited_coins', coalesce(d.credited_coins, 0)
  ) order by days.day_bucket), '[]'::jsonb)
  into v_daily_activity
  from generate_series(
    (current_date - 29)::timestamp,
    current_date::timestamp,
    interval '1 day'
  ) as days(day_bucket)
  left join (
    select date_trunc('day', created_at)::date as day_bucket,
      count(*) filter (where status = 'credited') as completions,
      coalesce(sum(coins) filter (where status = 'credited'), 0) as credited_coins
    from public.provider_events
    where created_at >= current_date - 29
    group by date_trunc('day', created_at)::date
  ) d on d.day_bucket = days.day_bucket::date;

  return pg_catalog.jsonb_build_object(
    'total_users', v_total_users,
    'total_completions', v_total_completions,
    'total_credited_coins', v_total_credited_coins,
    'last_30_days_completions', v_last_30_days_completions,
    'last_30_days_credited_coins', v_last_30_days_credited_coins,
    'pending_withdrawals', v_pending_withdrawals,
    'approved_withdrawals', v_approved_withdrawals,
    'paid_withdrawals', v_paid_withdrawals,
    'daily_activity', v_daily_activity
  );
end;
$function$
;

revoke all on function public.get_admin_analytics(uuid) from public;
revoke all on function public.get_admin_analytics(uuid) from anon;
revoke all on function public.get_admin_analytics(uuid) from authenticated;
grant execute on function public.get_admin_analytics(uuid) to service_role;
