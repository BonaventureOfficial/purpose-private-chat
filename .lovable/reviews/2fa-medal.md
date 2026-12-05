# 2FA medal: pending database authorization

The migration tool refused execution because the external Supabase authorization expired. No database change was applied. Reconnect Supabase, then submit the SQL below through the migration tool (never execute it from a shell or hand-author a managed migration file).

The prepared UI deliberately hides medals until the database confirms a verified TOTP factor. The lookup is read-only, authenticated, limited to 100 IDs, and enforces the existing required-MFA check. No badge field, email, factor secret or factor identifier is exposed. Existing tables and data remain untouched.

The requested absolute “Purpose can never read them” assertion was not used: the current receiver accepts legacy plaintext messages and an independent cryptographic audit has not been established. The dialog instead states: “This account is protected by two-factor authentication. New messages on Purpose are end-to-end encrypted.”

## Pending SQL

```sql
CREATE FUNCTION public.get_verified_2fa_profiles(ids uuid[])
RETURNS TABLE (user_id uuid, verified boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT purpose_private.has_required_mfa() THEN
    RAISE EXCEPTION 'Authentication and required second factor verification required' USING ERRCODE = '42501';
  END IF;
  IF coalesce(cardinality(ids), 0) > 100 THEN
    RAISE EXCEPTION 'At most 100 profiles per request' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT p.id, EXISTS (
    SELECT 1 FROM auth.mfa_factors f
    WHERE f.user_id = p.id AND f.factor_type = 'totp' AND f.status = 'verified'
  )
  FROM public.profiles p WHERE p.id = ANY(ids);
END;
$$;
REVOKE ALL ON FUNCTION public.get_verified_2fa_profiles(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_verified_2fa_profiles(uuid[]) TO authenticated, service_role;
COMMENT ON FUNCTION public.get_verified_2fa_profiles(uuid[]) IS 'Read-only verified TOTP badge projection. Never exposes factor identifiers, secrets or email; never reads writable profile metadata.';
```

After applying: replace the temporary narrow RPC contract with generated types, verify real enrollment/verification/removal and anonymous/aal1 denial, then publish. A locally altered UI is not a database forgery; the authoritative lookup must always derive eligibility from Auth factors.