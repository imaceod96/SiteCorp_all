-- ============================================================================
-- Migración: Eliminación de períodos de prenómina exclusiva para SuperAdmin
-- Permite exclusivamente al superadministrador de plataforma eliminar un
-- período completo de prenómina (tanto en estado BORRADOR como CERRADA) en
-- caso de errores, eliminando en cascada sus registros de trabajadores y
-- nocturnidad asociados.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.prenomina_delete_period(p_period_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_period public.prenomina_periods%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadministrador puede eliminar períodos de prenómina.'
      USING ERRCODE = '42501';
  END IF;

  IF p_period_id IS NULL THEN
    RAISE EXCEPTION 'Debe indicar el período de prenómina a eliminar.';
  END IF;

  SELECT * INTO v_period
  FROM public.prenomina_periods
  WHERE id = p_period_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Período de prenómina no encontrado.';
  END IF;

  DELETE FROM public.prenomina_periods
  WHERE id = p_period_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_delete_period(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_delete_period(uuid) TO authenticated, service_role;
