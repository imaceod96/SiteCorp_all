-- =============================================================================
-- Migración: Corrige ambigüedad PL/pgSQL (SQLSTATE 42702) en las RPCs de
--            enlaces de autoregistro (`ON CONFLICT` vs columna OUT de RETURNS TABLE)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_or_create_entity_self_registration_link(
  p_entity_id uuid
)
RETURNS TABLE (
  id uuid,
  organization_entity_id uuid,
  token text,
  is_active boolean,
  regenerated_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
#variable_conflict use_column
DECLARE
  v_can_view boolean;
  v_can_manage boolean;
BEGIN
  IF p_entity_id IS NULL THEN
    RAISE EXCEPTION 'La entidad es obligatoria.';
  END IF;

  v_can_manage := (
    public.is_platform_superadmin()
    OR public.can_access_entity(p_entity_id, 'candidates.manage')
    OR public.can_access_entity(p_entity_id, 'organization.manage')
  );
  v_can_view := v_can_manage OR public.can_access_entity(p_entity_id, 'candidates.view');

  IF NOT v_can_view THEN
    RAISE EXCEPTION 'No tiene permiso para acceder al enlace de autoregistro de esta entidad.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.entity_self_registration_links l
    WHERE l.organization_entity_id = p_entity_id
  ) THEN
    IF NOT v_can_manage THEN
      RAISE EXCEPTION 'No tiene permiso para generar el enlace de autoregistro de esta entidad.';
    END IF;

    INSERT INTO public.entity_self_registration_links (
      organization_entity_id,
      token,
      is_active,
      created_by,
      updated_by
    )
    VALUES (
      p_entity_id,
      public.generate_self_registration_token(),
      true,
      auth.uid(),
      auth.uid()
    )
    ON CONFLICT ON CONSTRAINT entity_self_registration_links_organization_entity_id_key DO NOTHING;
  END IF;

  RETURN QUERY
  SELECT
    l.id,
    l.organization_entity_id,
    l.token,
    l.is_active,
    l.regenerated_at,
    l.created_at,
    l.updated_at
  FROM public.entity_self_registration_links l
  WHERE l.organization_entity_id = p_entity_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_entity_self_registration_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_or_create_entity_self_registration_link(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_entity_self_registration_active(
  p_entity_id uuid,
  p_is_active boolean
)
RETURNS TABLE (
  id uuid,
  organization_entity_id uuid,
  token text,
  is_active boolean,
  regenerated_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
#variable_conflict use_column
BEGIN
  IF p_entity_id IS NULL THEN
    RAISE EXCEPTION 'La entidad es obligatoria.';
  END IF;

  IF NOT (
    public.is_platform_superadmin()
    OR public.can_access_entity(p_entity_id, 'candidates.manage')
    OR public.can_access_entity(p_entity_id, 'organization.manage')
  ) THEN
    RAISE EXCEPTION 'No tiene permiso para modificar el enlace de autoregistro de esta entidad.';
  END IF;

  INSERT INTO public.entity_self_registration_links (
    organization_entity_id,
    token,
    is_active,
    created_by,
    updated_by
  )
  VALUES (
    p_entity_id,
    public.generate_self_registration_token(),
    COALESCE(p_is_active, true),
    auth.uid(),
    auth.uid()
  )
  ON CONFLICT ON CONSTRAINT entity_self_registration_links_organization_entity_id_key DO UPDATE
  SET
    is_active = COALESCE(p_is_active, true),
    updated_by = auth.uid(),
    updated_at = now();

  RETURN QUERY
  SELECT
    l.id,
    l.organization_entity_id,
    l.token,
    l.is_active,
    l.regenerated_at,
    l.created_at,
    l.updated_at
  FROM public.entity_self_registration_links l
  WHERE l.organization_entity_id = p_entity_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_entity_self_registration_active(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_entity_self_registration_active(uuid, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.regenerate_entity_self_registration_token(
  p_entity_id uuid
)
RETURNS TABLE (
  id uuid,
  organization_entity_id uuid,
  token text,
  is_active boolean,
  regenerated_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
#variable_conflict use_column
BEGIN
  IF p_entity_id IS NULL THEN
    RAISE EXCEPTION 'La entidad es obligatoria.';
  END IF;

  IF NOT (
    public.is_platform_superadmin()
    OR public.can_access_entity(p_entity_id, 'candidates.manage')
    OR public.can_access_entity(p_entity_id, 'organization.manage')
  ) THEN
    RAISE EXCEPTION 'No tiene permiso para regenerar el enlace de autoregistro de esta entidad.';
  END IF;

  INSERT INTO public.entity_self_registration_links (
    organization_entity_id,
    token,
    is_active,
    regenerated_at,
    created_by,
    updated_by
  )
  VALUES (
    p_entity_id,
    public.generate_self_registration_token(),
    true,
    now(),
    auth.uid(),
    auth.uid()
  )
  ON CONFLICT ON CONSTRAINT entity_self_registration_links_organization_entity_id_key DO UPDATE
  SET
    token = public.generate_self_registration_token(),
    regenerated_at = now(),
    updated_by = auth.uid(),
    updated_at = now();

  RETURN QUERY
  SELECT
    l.id,
    l.organization_entity_id,
    l.token,
    l.is_active,
    l.regenerated_at,
    l.created_at,
    l.updated_at
  FROM public.entity_self_registration_links l
  WHERE l.organization_entity_id = p_entity_id;
END;
$$;

REVOKE ALL ON FUNCTION public.regenerate_entity_self_registration_token(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.regenerate_entity_self_registration_token(uuid) TO authenticated, service_role;
