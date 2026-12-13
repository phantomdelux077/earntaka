-- Block staff-title prefixes as well as exact title words to reduce impersonation variants.
create or replace function private.is_reserved_identity_name(p_value text)
returns boolean language sql immutable set search_path = ''
as $function$
  select coalesce(
    pg_catalog.lower(pg_catalog.btrim(p_value)) ~
      '(^|[^a-z0-9])(admin|administrator|owner|moderator|manager|staff|support|team|official|employee|operator|helpdesk|earntaka|developer|founder|ceo|cto|security|service|agent)([a-z0-9_]*|$)',
    false
  );
$function$;
