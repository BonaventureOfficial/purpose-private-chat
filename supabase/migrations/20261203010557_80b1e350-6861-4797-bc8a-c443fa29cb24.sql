DO $migration$ DECLARE signature text; definition text; BEGIN
FOREACH signature IN ARRAY ARRAY['public.acknowledge_relay(uuid)', 'public.join_group_by_invite(text)', 'public.get_group_preview_by_invite(text)'] LOOP
  definition := pg_get_functiondef(signature::regprocedure);
  definition := replace(definition, E'BEGIN\n', E'BEGIN\n  IF auth.uid() IS NOT NULL THEN\n    IF NOT purpose_private.has_required_mfa() THEN\n      RAISE EXCEPTION ''Second factor verification required'' USING ERRCODE = ''42501'';\n    END IF;\n  END IF;\n');
  EXECUTE definition;
END LOOP;
END $migration$;