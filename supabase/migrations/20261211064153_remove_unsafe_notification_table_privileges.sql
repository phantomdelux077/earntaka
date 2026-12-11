-- Preserve the authenticated user's notification read/update flow while
-- removing table-wide privileges that bypass row-level security.
REVOKE TRUNCATE, REFERENCES, TRIGGER
ON TABLE public.user_notifications
FROM PUBLIC, anon, authenticated;
