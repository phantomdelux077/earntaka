-- Keep internal administrative and provider/security tables server-only.
REVOKE ALL PRIVILEGES ON TABLE
  public.admin_users,
  public.audit_logs,
  public.provider_events,
  public.provider_settings,
  public.security_events
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.admin_users TO service_role;
GRANT SELECT, INSERT ON TABLE public.audit_logs TO service_role;
GRANT SELECT, INSERT ON TABLE public.provider_events TO service_role;
GRANT SELECT, UPDATE ON TABLE public.provider_settings TO service_role;
GRANT SELECT, INSERT ON TABLE public.security_events TO service_role;
