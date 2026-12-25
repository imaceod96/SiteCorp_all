BEGIN;

-- =============================================================================
-- Migración: Restringir get_active_employment_summaries_by_ci solo a la Bolsa Global
--
-- Los usuarios de un cliente no deben conocer en qué otra empresa está contratado
-- activamente un candidato. Esa información solo corresponde a la Bolsa Global
-- de Candidatos (superadmin de plataforma).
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

  IF NOT public.is_platform_superadmin() THEN
    RAISE EXCEPTION 'Solo la bolsa global de candidatos puede consultar contrataciones activas en otras entidades.';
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

REVOKE ALL ON FUNCTION public.get_active_employment_summaries_by_ci(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_employment_summaries_by_ci(uuid, text[]) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
