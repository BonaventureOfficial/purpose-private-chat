CREATE SCHEMA IF NOT EXISTS purpose_private;
REVOKE ALL ON SCHEMA purpose_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA purpose_private TO authenticated, service_role;
ALTER FUNCTION public.has_required_mfa() SET SCHEMA purpose_private;