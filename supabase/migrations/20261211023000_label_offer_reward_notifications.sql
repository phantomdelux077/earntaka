create or replace function private.notify_ledger_credit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_title text;
  v_body text;
begin
  if new.user_id is not null and new.coins > 0
     and lower(coalesce(new.entry_type, '')) not like '%refund%' then
    if lower(coalesce(new.entry_type, '')) ~ '(offer|survey|reward)' then
      v_title := 'Offer completed — coins credited';
    else
      v_title := 'Coins credited';
    end if;
    v_body := format('%s coins have been added to your EarnTaka wallet. %s',
      new.coins, coalesce(nullif(btrim(new.description), ''), ''));
    insert into public.user_notifications(user_id, notification_type, title, body, metadata)
    values (
      new.user_id, 'reward_credited', v_title, v_body,
      jsonb_build_object('ledger_id', new.id, 'coins', new.coins,
        'entry_type', new.entry_type, 'description', new.description)
    );
  end if;
  return new;
end;
$$;