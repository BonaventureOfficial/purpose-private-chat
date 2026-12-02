REVOKE EXECUTE ON FUNCTION public.get_login_identifier(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_login_identifier(text) TO service_role;