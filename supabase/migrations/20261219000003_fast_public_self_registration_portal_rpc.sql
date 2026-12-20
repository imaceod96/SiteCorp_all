-- =============================================================================
-- Migración: RPC pública de carga ultrarrápida para el portal /registro/:token
--            (evita arranque en frío de Edge Function al abrir el QR/enlace)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_public_self_registration_portal(
  p_token text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_token text;
  v_link record;
  v_entity record;
BEGIN
  v_clean_token := btrim(coalesce(p_token, ''));

  IF v_clean_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INVALID_TOKEN',
      'error', 'El enlace de registro no es válido.'
    );
  END IF;

  SELECT l.id, l.organization_entity_id, l.is_active
    INTO v_link
  FROM public.entity_self_registration_links l
  WHERE l.token = v_clean_token
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INVALID_TOKEN',
      'error', 'El enlace de registro no existe o fue reemplazado por la entidad.'
    );
  END IF;

  IF COALESCE(v_link.is_active, false) = false THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'PAUSED',
      'error', 'La convocatoria de registro para esta entidad está pausada actualmente.'
    );
  END IF;

  SELECT
    e.id,
    e.name,
    e.logo_storage_path,
    e.is_active,
    e.is_sitecorp_account,
    e.account_is_active
    INTO v_entity
  FROM public.organization_entities e
  WHERE e.id = v_link.organization_entity_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INACTIVE_ENTITY',
      'error', 'La entidad asociada a este enlace no se encuentra disponible.'
    );
  END IF;

  IF COALESCE(v_entity.is_active, true) = false
     OR (COALESCE(v_entity.is_sitecorp_account, false) = true AND COALESCE(v_entity.account_is_active, true) = false) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INACTIVE_ENTITY',
      'error', 'La entidad asociada a este enlace no se encuentra activa actualmente.'
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'entity', jsonb_build_object(
      'name', coalesce(v_entity.name, 'Entidad'),
      'logo_storage_path', v_entity.logo_storage_path
    ),
    'catalogs', jsonb_build_object(
      'genders', coalesce(
        (SELECT jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name) ORDER BY g.name)
         FROM public.genders g),
        '[]'::jsonb
      ),
      'maritalStatuses', coalesce(
        (SELECT jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name) ORDER BY m.name)
         FROM public.marital_statuses m),
        '[]'::jsonb
      ),
      'educationLevels', coalesce(
        (SELECT jsonb_agg(jsonb_build_object('id', el.id, 'name', el.name) ORDER BY el.name)
         FROM public.education_levels el),
        '[]'::jsonb
      ),
      'skinColors', coalesce(
        (SELECT jsonb_agg(jsonb_build_object('id', sc.id, 'name', sc.name) ORDER BY sc.name)
         FROM public.skin_colors sc),
        '[]'::jsonb
      ),
      'licenseCategories', coalesce(
        (SELECT jsonb_agg(jsonb_build_object('id', dl.id, 'name', dl.name) ORDER BY dl.display_order ASC)
         FROM public.driving_license_categories dl),
        '[]'::jsonb
      ),
      'areas', coalesce(
        (SELECT jsonb_agg(jsonb_build_object('id', oa.id, 'name', oa.name) ORDER BY oa.name)
         FROM public.organization_areas oa
         WHERE oa.organization_entity_id = v_entity.id
           AND oa.is_active = true),
        '[]'::jsonb
      )
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_self_registration_portal(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_self_registration_portal(text) TO anon, authenticated, service_role;
