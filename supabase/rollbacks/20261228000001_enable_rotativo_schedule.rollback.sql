BEGIN;
CREATE OR REPLACE FUNCTION public.is_rotativo_schedule_enabled()
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT false;
$function$;
REVOKE ALL ON FUNCTION public.is_rotativo_schedule_enabled() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_rotativo_schedule_enabled() TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
