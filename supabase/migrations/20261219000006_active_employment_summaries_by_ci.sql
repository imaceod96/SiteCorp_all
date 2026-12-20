-- =============================================================================
-- Migración: Resumen seguro de contratación activa por carnet de identidad
--
-- Permite mostrar en los listados de candidatos (Bolsa Global y Candidatos de
-- una entidad) si una persona ya se encuentra contratada actualmente en otra
-- empresa/entidad, devolviendo únicamente el nombre y UUID de la entidad donde
-- tiene relación laboral activa (sin exponer salarios ni datos confidenciales).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_active_employment_summaries_by_ci(
  p_entity_id uuid,
  p_identifications text[]
)
RETURNS TABLE (
  identification text,
  organization_entity_id uuid,
  entity_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_clean_ids text[];
BEGIN
  IF p_entity_id IS NULL THEN
    RETURN;
  END IF;

  IF NOT (
    public.is_platform_superadmin()
    OR public.can_access_entity(p_entity_id, 'candidates.view')
    OR public.can_access_entity(p_entity_id, 'candidates.manage')
  ) THEN
    RAISE EXCEPTION 'No tiene permiso para consultar el estado de contratación de candidatos.';
  END IF;

  SELECT ARRAY(
    SELECT DISTINCT btrim(x)
    FROM unnest(COALESCE(p_identifications, ARRAY[]::text[])) AS x
    WHERE btrim(x) <> ''
  )
  INTO v_clean_ids;

  IF array_length(v_clean_ids, 1) IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    btrim(w.identification) AS identification,
    w.organization_entity_id,
    oe.name AS entity_name
  FROM public.workers w
  JOIN public.organization_entities oe
    ON oe.id = w.organization_entity_id
  WHERE w.employment_status = 'active'
    AND btrim(w.identification) = ANY(v_clean_ids)
  ORDER BY oe.name;
END;
$$;

REVOKE ALL ON FUNCTION public.get_active_employment_summaries_by_ci(uuid, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_employment_summaries_by_ci(uuid, text[]) TO authenticated, service_role;
