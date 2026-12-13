-- Keep create_withdrawal compatible with Supabase's current JWT claim format.
-- The RPC remains executable only by service_role; anon/authenticated are denied.

DO $migration$
DECLARE
  v_definition text;
  v_old_guard text := $old$IF COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;$old$;
  v_new_guard text := $new$v_jwt_role := COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
  IF v_jwt_role <> 'service_role' THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;$new$;
BEGIN
  SELECT pg_get_functiondef('public.create_withdrawal(uuid,uuid,bigint,text,text)'::regprocedure)
    INTO v_definition;

  IF position(v_old_guard in v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected create_withdrawal authorization guard was not found; migration aborted';
  END IF;

  v_definition := replace(
    v_definition,
    '  v_existing public.withdrawals%ROWTYPE;',
    '  v_existing public.withdrawals%ROWTYPE;' || E'\n  v_jwt_role text;'
  );
  v_definition := replace(v_definition, v_old_guard, v_new_guard);
  EXECUTE v_definition;
END
$migration$;
