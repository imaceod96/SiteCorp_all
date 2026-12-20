-- =============================================================================
-- Migración: Logotipo institucional de entidad + Autoregistro público por enlace
--            y código QR propio por entidad
--
-- Alcance:
--   1. Columna `logo_storage_path` en `public.organization_entities` y bucket
--      público de solo lectura `entity-logos` (escritura restringida a usuarios
--      con permiso `contract_data.manage` o `organization.manage`).
--   2. RPC `public.save_entity_logo` para registrar o limpiar el logotipo de
--      forma segura desde Datos contractuales y Ficha de entidad.
--   3. Tabla `public.entity_self_registration_links` (1 por entidad) con token
--      opaco criptográfico, bandera `is_active` (pausar/activar sin perder el
--      enlace) y `regenerated_at`. Sin acceso anónimo directo por RLS.
--   4. RPCs `SECURITY DEFINER` para consultar/crear, activar/pausar y regenerar
--      el enlace reutilizable desde Candidatos de la entidad.
--   5. Garantía de aislamiento: los candidatos autoinscritos pertenecen solo a
--      la entidad del enlace (`organization_entity_id = X`) y a la Bolsa Global,
--      sin propagarse a entidades superiores.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Logotipo de entidad en `public.organization_entities` + bucket `entity-logos`
-- -----------------------------------------------------------------------------
ALTER TABLE public.organization_entities
  ADD COLUMN IF NOT EXISTS logo_storage_path text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'entity-logos',
  'entity-logos',
  true,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.entity_logo_storage_entity(object_name text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_first_segment text;
BEGIN
  IF object_name IS NULL OR btrim(object_name) = '' THEN
    RETURN NULL;
  END IF;

  v_first_segment := split_part(ltrim(object_name, '/'), '/', 1);
  IF v_first_segment ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN v_first_segment::uuid;
  END IF;

  RETURN NULL;
END;
$$;

DROP POLICY IF EXISTS entity_logos_public_select ON storage.objects;
CREATE POLICY entity_logos_public_select
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id = 'entity-logos');

DROP POLICY IF EXISTS entity_logos_auth_insert ON storage.objects;
CREATE POLICY entity_logos_auth_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'entity-logos'
    AND public.entity_logo_storage_entity(name) IS NOT NULL
    AND (
      public.is_platform_superadmin()
      OR public.can_access_entity(public.entity_logo_storage_entity(name), 'contract_data.manage')
      OR public.can_access_entity(public.entity_logo_storage_entity(name), 'organization.manage')
    )
  );

DROP POLICY IF EXISTS entity_logos_auth_update ON storage.objects;
CREATE POLICY entity_logos_auth_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'entity-logos'
    AND public.entity_logo_storage_entity(name) IS NOT NULL
    AND (
      public.is_platform_superadmin()
      OR public.can_access_entity(public.entity_logo_storage_entity(name), 'contract_data.manage')
      OR public.can_access_entity(public.entity_logo_storage_entity(name), 'organization.manage')
    )
  );

DROP POLICY IF EXISTS entity_logos_auth_delete ON storage.objects;
CREATE POLICY entity_logos_auth_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'entity-logos'
    AND public.entity_logo_storage_entity(name) IS NOT NULL
    AND (
      public.is_platform_superadmin()
      OR public.can_access_entity(public.entity_logo_storage_entity(name), 'contract_data.manage')
      OR public.can_access_entity(public.entity_logo_storage_entity(name), 'organization.manage')
    )
  );

CREATE OR REPLACE FUNCTION public.save_entity_logo(
  p_entity_id uuid,
  p_logo_storage_path text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_clean_path text;
BEGIN
  IF p_entity_id IS NULL THEN
    RAISE EXCEPTION 'La entidad es obligatoria.';
  END IF;

  IF NOT (
    public.is_platform_superadmin()
    OR public.can_access_entity(p_entity_id, 'contract_data.manage')
    OR public.can_access_entity(p_entity_id, 'organization.manage')
  ) THEN
    RAISE EXCEPTION 'No tiene permiso para actualizar el logotipo de esta entidad.';
  END IF;

  v_clean_path := nullif(btrim(coalesce(p_logo_storage_path, '')), '');

  IF v_clean_path IS NOT NULL AND public.entity_logo_storage_entity(v_clean_path) IS DISTINCT FROM p_entity_id THEN
    RAISE EXCEPTION 'La ruta del logotipo no corresponde a esta entidad.';
  END IF;

  UPDATE public.organization_entities
  SET
    logo_storage_path = v_clean_path,
    updated_at = now()
  WHERE id = p_entity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entidad no encontrada.';
  END IF;

  RETURN v_clean_path;
END;
$$;

REVOKE ALL ON FUNCTION public.save_entity_logo(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_entity_logo(uuid, text) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Enlaces reutilizables de autoregistro por entidad
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_self_registration_token()
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path = public
AS $$
  SELECT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

CREATE TABLE IF NOT EXISTS public.entity_self_registration_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_entity_id uuid NOT NULL UNIQUE
    REFERENCES public.organization_entities(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE CHECK (char_length(btrim(token)) >= 32),
  is_active boolean NOT NULL DEFAULT true,
  regenerated_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_entity_self_registration_links_token
  ON public.entity_self_registration_links (token)
  WHERE is_active = true;

DROP TRIGGER IF EXISTS entity_self_registration_links_updated_at ON public.entity_self_registration_links;
CREATE TRIGGER entity_self_registration_links_updated_at
  BEFORE UPDATE ON public.entity_self_registration_links
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.entity_self_registration_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS entity_self_reg_links_select ON public.entity_self_registration_links;
CREATE POLICY entity_self_reg_links_select
  ON public.entity_self_registration_links
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.can_access_entity(organization_entity_id, 'candidates.view')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'organization.manage')
  );

REVOKE ALL ON public.entity_self_registration_links FROM PUBLIC, anon;
GRANT SELECT ON public.entity_self_registration_links TO authenticated;
GRANT ALL ON public.entity_self_registration_links TO service_role;

-- -----------------------------------------------------------------------------
-- 3. RPCs de gestión de enlace y QR para usuarios autorizados de la entidad
-- -----------------------------------------------------------------------------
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
    ON CONFLICT (organization_entity_id) DO NOTHING;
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
  ON CONFLICT (organization_entity_id) DO UPDATE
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
  ON CONFLICT (organization_entity_id) DO UPDATE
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
