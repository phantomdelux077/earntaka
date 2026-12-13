-- The UI now relies on database uniqueness constraints and trigger validation directly.
-- Remove the public SECURITY DEFINER availability checker to avoid exposing an account-name enumeration endpoint.
drop function if exists public.check_profile_identity(text, text);
