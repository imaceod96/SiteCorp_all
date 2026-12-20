-- =============================================================================
-- Migración: Dominio público configurable en la aplicación para enlaces y QR
--            de autoregistro de candidatos
--
-- Permite guardar el dominio propio de la aplicación (ej. https://app.sitecorp.cu)
-- desde la interfaz sin depender de editar variables de entorno, sincronizándolo
-- para todas las entidades del mismo cliente si el usuario lo desea.
-- =============================================================================

ALTER TABLE public.entity_self_registration_links
  ADD COLUMN IF NOT EXISTS public_base_url text;

CREATE TABLE IF NOT EXISTS public.self_registration_domain_settings (
  client_id uuid PRIMARY KEY,
  public_base_url text,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.self_registration_domain_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.self_registration_domain_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.self_registration_domain_settings TO service_role;

CREATE OR REPLACE FUNCTION public.resolve_entity_client_id(p_entity_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb;
  v_raw text;
BEGIN
  IF p_entity_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT to_jsonb(oe) INTO v_row
  FROM public.organization_entities oe
  WHERE oe.id = p_entity_id;

  IF v_row IS NULL THEN
    RETURN NULL;
  END IF;

  v_raw := COALESCE(
    NULLIF(btrim(v_row->>'company_client_id'), ''),
    NULLIF(btrim(v_row->>'tenant_id'), '')
  );

  IF v_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN v_raw::uuid;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_entity_client_id(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.resolve_entity_self_reg_base_url(
  p_entity_id uuid,
  p_link_base_url text
)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    NULLIF(btrim(p_link_base_url), ''),
    (
      SELECT d.public_base_url
      FROM public.self_registration_domain_settings d
      WHERE d.client_id = public.resolve_entity_client_id(p_entity_id)
    )
  );
$$;

REVOKE ALL ON FUNCTION public.resolve_entity_self_reg_base_url(uuid, text) FROM PUBLIC;

DROP FUNCTION IF EXISTS public.get_or_create_entity_self_registration_link(uuid);
CREATE FUNCTION public.get_or_create_entity_self_registration_link(
  p_entity_id uuid
)
RETURNS TABLE (
  id uuid,
  organization_entity_id uuid,
  token text,
  is_active boolean,
  public_base_url text,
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
  v_default_base_url text;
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

    v_default_base_url := public.resolve_entity_self_reg_base_url(p_entity_id, NULL);

    INSERT INTO public.entity_self_registration_links (
      organization_entity_id,
      token,
      is_active,
      public_base_url,
      created_by,
      updated_by
    )
    VALUES (
      p_entity_id,
      public.generate_self_registration_token(),
      true,
      v_default_base_url,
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
    public.resolve_entity_self_reg_base_url(l.organization_entity_id, l.public_base_url) AS public_base_url,
    l.regenerated_at,
    l.created_at,
    l.updated_at
  FROM public.entity_self_registration_links l
  WHERE l.organization_entity_id = p_entity_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_entity_self_registration_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_or_create_entity_self_registration_link(uuid) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.set_entity_self_registration_active(uuid, boolean);
CREATE FUNCTION public.set_entity_self_registration_active(
  p_entity_id uuid,
  p_is_active boolean
)
RETURNS TABLE (
  id uuid,
  organization_entity_id uuid,
  token text,
  is_active boolean,
  public_base_url text,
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
  v_default_base_url text;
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

  v_default_base_url := public.resolve_entity_self_reg_base_url(p_entity_id, NULL);

  INSERT INTO public.entity_self_registration_links (
    organization_entity_id,
    token,
    is_active,
    public_base_url,
    created_by,
    updated_by
  )
  VALUES (
    p_entity_id,
    public.generate_self_registration_token(),
    COALESCE(p_is_active, true),
    v_default_base_url,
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
    public.resolve_entity_self_reg_base_url(l.organization_entity_id, l.public_base_url) AS public_base_url,
    l.regenerated_at,
    l.created_at,
    l.updated_at
  FROM public.entity_self_registration_links l
  WHERE l.organization_entity_id = p_entity_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_entity_self_registration_active(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_entity_self_registration_active(uuid, boolean) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.regenerate_entity_self_registration_token(uuid);
CREATE FUNCTION public.regenerate_entity_self_registration_token(
  p_entity_id uuid
)
RETURNS TABLE (
  id uuid,
  organization_entity_id uuid,
  token text,
  is_active boolean,
  public_base_url text,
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
  v_default_base_url text;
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

  v_default_base_url := public.resolve_entity_self_reg_base_url(p_entity_id, NULL);

  INSERT INTO public.entity_self_registration_links (
    organization_entity_id,
    token,
    is_active,
    public_base_url,
    regenerated_at,
    created_by,
    updated_by
  )
  VALUES (
    p_entity_id,
    public.generate_self_registration_token(),
    true,
    v_default_base_url,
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
    public.resolve_entity_self_reg_base_url(l.organization_entity_id, l.public_base_url) AS public_base_url,
    l.regenerated_at,
    l.created_at,
    l.updated_at
  FROM public.entity_self_registration_links l
  WHERE l.organization_entity_id = p_entity_id;
END;
$$;

REVOKE ALL ON FUNCTION public.regenerate_entity_self_registration_token(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.regenerate_entity_self_registration_token(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_entity_self_registration_base_url(
  p_entity_id uuid,
  p_public_base_url text DEFAULT NULL,
  p_apply_to_client boolean DEFAULT true
)
RETURNS TABLE (
  id uuid,
  organization_entity_id uuid,
  token text,
  is_active boolean,
  public_base_url text,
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
  v_clean_url text;
  v_client_id uuid;
BEGIN
  IF p_entity_id IS NULL THEN
    RAISE EXCEPTION 'La entidad es obligatoria.';
  END IF;

  IF NOT (
    public.is_platform_superadmin()
    OR public.can_access_entity(p_entity_id, 'candidates.manage')
    OR public.can_access_entity(p_entity_id, 'organization.manage')
  ) THEN
    RAISE EXCEPTION 'No tiene permiso para configurar el dominio del enlace de autoregistro.';
  END IF;

  v_clean_url := NULLIF(regexp_replace(btrim(COALESCE(p_public_base_url, '')), '/+$', ''), '');

  IF v_clean_url IS NOT NULL AND v_clean_url !~* '^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?$' THEN
    RAISE EXCEPTION 'El dominio público debe tener formato https://tudominio.com (sin rutas adicionales).';
  END IF;

  INSERT INTO public.entity_self_registration_links (
    organization_entity_id,
    token,
    is_active,
    public_base_url,
    created_by,
    updated_by
  )
  VALUES (
    p_entity_id,
    public.generate_self_registration_token(),
    true,
    v_clean_url,
    auth.uid(),
    auth.uid()
  )
  ON CONFLICT ON CONSTRAINT entity_self_registration_links_organization_entity_id_key DO UPDATE
  SET
    public_base_url = v_clean_url,
    updated_by = auth.uid(),
    updated_at = now();

  IF COALESCE(p_apply_to_client, true) THEN
    v_client_id := public.resolve_entity_client_id(p_entity_id);
    IF v_client_id IS NOT NULL THEN
      INSERT INTO public.self_registration_domain_settings (
        client_id,
        public_base_url,
        updated_by,
        updated_at
      )
      VALUES (
        v_client_id,
        v_clean_url,
        auth.uid(),
        now()
      )
      ON CONFLICT (client_id) DO UPDATE
      SET
        public_base_url = EXCLUDED.public_base_url,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

      UPDATE public.entity_self_registration_links l2
      SET
        public_base_url = v_clean_url,
        updated_by = auth.uid(),
        updated_at = now()
      WHERE public.resolve_entity_client_id(l2.organization_entity_id) = v_client_id
        AND l2.organization_entity_id <> p_entity_id;
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    l.id,
    l.organization_entity_id,
    l.token,
    l.is_active,
    public.resolve_entity_self_reg_base_url(l.organization_entity_id, l.public_base_url) AS public_base_url,
    l.regenerated_at,
    l.created_at,
    l.updated_at
  FROM public.entity_self_registration_links l
  WHERE l.organization_entity_id = p_entity_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_entity_self_registration_base_url(uuid, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_entity_self_registration_base_url(uuid, text, boolean) TO authenticated, service_role;
