-- =============================================================================
-- Migración: Cumplimiento efectivo de permisos de plataforma (RPC, RLS y Storage)
-- Fecha: 2026-11-30
--
-- Alinea las funciones RPC, políticas RLS y políticas de Storage de Supabase
-- con el catálogo oficial de permisos de plataforma (`public.platform_permissions`)
-- para que los roles personalizados con permisos concedidos puedan operar con
-- exactitud sobre cada módulo y las operaciones sin permiso queden bloqueadas
-- en base de datos.
-- =============================================================================

-- =============================================================================
-- 1. CLIENTES (`company_clients`) y RPC `create_company_client`
--    Permisos: tenants.view, tenants.create, tenants.edit, tenants.activate,
--              tenants.deactivate, tenants.delete, tenants.enter
-- =============================================================================

CREATE OR REPLACE FUNCTION public.create_company_client(
  p_name text,
  p_description text DEFAULT NULL::text,
  p_is_active boolean DEFAULT true,
  p_is_self_employed boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_alphabet CONSTANT text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_suffix_length CONSTANT integer := 6;
  v_max_attempts CONSTANT integer := 20;
  v_base_max_length CONSTANT integer := 48;
  v_name text;
  v_base text;
  v_code text;
  v_suffix text;
  v_attempt integer := 0;
  v_index integer;
  v_tenant public.company_clients%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  IF NOT (
    public.is_platform_superadmin()
    OR public.has_platform_permission('tenants.create')
  ) THEN
    RAISE EXCEPTION 'No tiene permiso para crear clientes';
  END IF;

  v_name := btrim(coalesce(p_name, ''));
  IF v_name = '' THEN
    RAISE EXCEPTION 'El nombre del cliente es obligatorio';
  END IF;

  v_base := upper(v_name);
  v_base := translate(
    v_base,
    'áéíóúüñÁÉÍÓÚÜÑàèìòùÀÈÌÒÙäëïöüÄËÏÖÜâêîôûÂÊÎÔÛçÇ',
    'aeiouunAEIOUUNaeiouAEIOUaeiouAEIOUaeiouAEIOUcC'
  );
  v_base := regexp_replace(v_base, '[^A-Z0-9]+', '-', 'g');
  v_base := btrim(regexp_replace(v_base, '-+', '-', 'g'), '-');

  IF v_base = '' THEN
    v_base := 'WORKSPACE';
  END IF;

  IF length(v_base) > v_base_max_length THEN
    v_base := btrim(substr(v_base, 1, v_base_max_length), '-');
  END IF;

  LOOP
    v_attempt := v_attempt + 1;
    v_suffix := '';

    FOR v_index IN 1..v_suffix_length LOOP
      v_suffix := v_suffix || substr(
        v_alphabet,
        1 + floor(random() * length(v_alphabet))::integer,
        1
      );
    END LOOP;

    v_code := v_base || '-' || v_suffix;

    BEGIN
      INSERT INTO public.company_clients (name, code, description, is_active, is_self_employed)
      VALUES (
        v_name,
        v_code,
        nullif(btrim(coalesce(p_description, '')), ''),
        coalesce(p_is_active, true),
        coalesce(p_is_self_employed, false)
      )
      RETURNING * INTO v_tenant;

      RETURN jsonb_build_object(
        'id', v_tenant.id,
        'name', v_tenant.name,
        'code', v_tenant.code,
        'description', v_tenant.description,
        'is_active', v_tenant.is_active,
        'is_self_employed', v_tenant.is_self_employed
      );
    EXCEPTION WHEN unique_violation THEN
      IF v_attempt >= v_max_attempts THEN
        RAISE EXCEPTION 'No se pudo generar un código único para el cliente tras % intentos', v_max_attempts;
      END IF;
    END;
  END LOOP;
END;
$function$;

DROP POLICY IF EXISTS company_clients_select_all_for_superadmin ON public.company_clients;
CREATE POLICY company_clients_select_all_for_superadmin
  ON public.company_clients
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('tenants.view')
    OR public.has_platform_permission('tenants.create')
    OR public.has_platform_permission('tenants.edit')
    OR public.has_platform_permission('tenants.activate')
    OR public.has_platform_permission('tenants.deactivate')
    OR public.has_platform_permission('tenants.delete')
    OR public.has_platform_permission('tenants.enter')
    OR public.has_platform_permission('organizations.view_all')
    OR public.has_platform_permission('organizations.manage_all')
    OR public.has_platform_permission('entity_plans.view')
    OR public.has_platform_permission('entity_plans.manage')
    OR public.has_platform_permission('reports.cross_tenant')
  );

DROP POLICY IF EXISTS company_clients_insert ON public.company_clients;
CREATE POLICY company_clients_insert
  ON public.company_clients
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('tenants.create')
  );

DROP POLICY IF EXISTS company_clients_update ON public.company_clients;
CREATE POLICY company_clients_update
  ON public.company_clients
  FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('tenants.edit')
    OR public.has_platform_permission('tenants.activate')
    OR public.has_platform_permission('tenants.deactivate')
  )
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('tenants.edit')
    OR public.has_platform_permission('tenants.activate')
    OR public.has_platform_permission('tenants.deactivate')
  );

-- Separación exacta entre tenants.edit, tenants.activate y tenants.deactivate al actualizar
CREATE OR REPLACE FUNCTION public.enforce_company_client_update_permissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR public.is_platform_superadmin() THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.is_active, true) IS TRUE AND COALESCE(OLD.is_active, false) IS FALSE THEN
    IF NOT public.has_platform_permission('tenants.activate') THEN
      RAISE EXCEPTION 'No tiene permiso para activar clientes' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF COALESCE(NEW.is_active, true) IS FALSE AND COALESCE(OLD.is_active, true) IS TRUE THEN
    IF NOT public.has_platform_permission('tenants.deactivate') THEN
      RAISE EXCEPTION 'No tiene permiso para desactivar clientes' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.name IS DISTINCT FROM OLD.name
     OR NEW.description IS DISTINCT FROM OLD.description
     OR NEW.is_self_employed IS DISTINCT FROM OLD.is_self_employed THEN
    IF NOT public.has_platform_permission('tenants.edit') THEN
      RAISE EXCEPTION 'No tiene permiso para editar los datos del cliente' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS company_clients_update_permissions ON public.company_clients;
CREATE TRIGGER company_clients_update_permissions
  BEFORE UPDATE ON public.company_clients
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_company_client_update_permissions();

-- =============================================================================
-- 2. ORGANIZACIONES (`organization_entities`)
-- =============================================================================

DROP POLICY IF EXISTS organization_entities_select_access ON public.organization_entities;
CREATE POLICY organization_entities_select_access
  ON public.organization_entities
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('organizations.view_all')
    OR public.has_platform_permission('organizations.manage_all')
    OR public.has_platform_permission('platform_candidates.view')
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.has_platform_permission('entity_plans.view')
    OR public.has_platform_permission('entity_plans.manage')
    OR public.has_platform_permission('platform_audit.view')
    OR public.has_platform_permission('reports.cross_tenant')
    OR public.can_view_entity(id)
  );

DROP POLICY IF EXISTS organization_entities_insert_access ON public.organization_entities;
CREATE POLICY organization_entities_insert_access
  ON public.organization_entities
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('organizations.manage_all')
    OR (
      entity_type IN ('business_group', 'tcp', 'mipyme', 'pyme')
      AND parent_id IS NULL
      AND public.can_use_company_client_permission(company_client_id, 'organization.manage')
    )
    OR (
      parent_id IS NOT NULL
      AND public.can_access_entity(parent_id, 'organization.manage')
    )
  );

-- =============================================================================
-- 3. DOCUMENTOS GLOBALES DE PLATAFORMA (`platform_documents`, `platform_document_folders`, Storage)
--    Permisos: platform_documents.view, platform_documents.manage
-- =============================================================================

DROP POLICY IF EXISTS platform_documents_superadmin ON public.platform_documents;
DROP POLICY IF EXISTS platform_documents_select ON public.platform_documents;
DROP POLICY IF EXISTS platform_documents_insert ON public.platform_documents;
DROP POLICY IF EXISTS platform_documents_update ON public.platform_documents;
DROP POLICY IF EXISTS platform_documents_delete ON public.platform_documents;

CREATE POLICY platform_documents_select
  ON public.platform_documents
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_documents.view')
    OR public.has_platform_permission('platform_documents.manage')
  );

CREATE POLICY platform_documents_insert
  ON public.platform_documents
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_documents.manage')
  );

CREATE POLICY platform_documents_update
  ON public.platform_documents
  FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_documents.manage')
  )
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_documents.manage')
  );

CREATE POLICY platform_documents_delete
  ON public.platform_documents
  FOR DELETE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_documents.manage')
  );

DROP POLICY IF EXISTS platform_document_folders_superadmin ON public.platform_document_folders;
DROP POLICY IF EXISTS platform_document_folders_select ON public.platform_document_folders;
DROP POLICY IF EXISTS platform_document_folders_insert ON public.platform_document_folders;
DROP POLICY IF EXISTS platform_document_folders_update ON public.platform_document_folders;
DROP POLICY IF EXISTS platform_document_folders_delete ON public.platform_document_folders;

CREATE POLICY platform_document_folders_select
  ON public.platform_document_folders
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_documents.view')
    OR public.has_platform_permission('platform_documents.manage')
  );

CREATE POLICY platform_document_folders_insert
  ON public.platform_document_folders
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_documents.manage')
  );

CREATE POLICY platform_document_folders_update
  ON public.platform_document_folders
  FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_documents.manage')
  )
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_documents.manage')
  );

CREATE POLICY platform_document_folders_delete
  ON public.platform_document_folders
  FOR DELETE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_documents.manage')
  );

DROP POLICY IF EXISTS platform_documents_objects_select ON storage.objects;
CREATE POLICY platform_documents_objects_select
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'platform_documents'
    AND (
      public.is_platform_superadmin()
      OR public.has_platform_permission('platform_documents.view')
      OR public.has_platform_permission('platform_documents.manage')
    )
  );

DROP POLICY IF EXISTS platform_documents_objects_insert ON storage.objects;
CREATE POLICY platform_documents_objects_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'platform_documents'
    AND (
      public.is_platform_superadmin()
      OR public.has_platform_permission('platform_documents.manage')
    )
  );

DROP POLICY IF EXISTS platform_documents_objects_update ON storage.objects;
CREATE POLICY platform_documents_objects_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'platform_documents'
    AND (
      public.is_platform_superadmin()
      OR public.has_platform_permission('platform_documents.manage')
    )
  )
  WITH CHECK (
    bucket_id = 'platform_documents'
    AND (
      public.is_platform_superadmin()
      OR public.has_platform_permission('platform_documents.manage')
    )
  );

DROP POLICY IF EXISTS platform_documents_objects_delete ON storage.objects;
CREATE POLICY platform_documents_objects_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'platform_documents'
    AND (
      public.is_platform_superadmin()
      OR public.has_platform_permission('platform_documents.manage')
    )
  );

-- =============================================================================
-- 4. BOLSA GENERAL DE CANDIDATOS (`candidates`, subtablas, metadatos y Storage)
--    Permisos: platform_candidates.view, platform_candidates.manage
-- =============================================================================

DROP POLICY IF EXISTS candidates_select_access ON public.candidates;
CREATE POLICY candidates_select_access
  ON public.candidates
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.view')
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.view')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidates_insert_access ON public.candidates;
CREATE POLICY candidates_insert_access
  ON public.candidates
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidates_update_access ON public.candidates;
CREATE POLICY candidates_update_access
  ON public.candidates
  FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  )
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

-- candidate_notes
DROP POLICY IF EXISTS candidate_notes_select ON public.candidate_notes;
CREATE POLICY candidate_notes_select
  ON public.candidate_notes
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.view')
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.view')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidate_notes_insert ON public.candidate_notes;
CREATE POLICY candidate_notes_insert
  ON public.candidate_notes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidate_notes_update ON public.candidate_notes;
CREATE POLICY candidate_notes_update
  ON public.candidate_notes
  FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidate_notes_delete ON public.candidate_notes;
CREATE POLICY candidate_notes_delete
  ON public.candidate_notes
  FOR DELETE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

-- candidate_academic_formations
DROP POLICY IF EXISTS candidate_academic_formations_select ON public.candidate_academic_formations;
CREATE POLICY candidate_academic_formations_select
  ON public.candidate_academic_formations
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.view')
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.view')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidate_academic_formations_insert ON public.candidate_academic_formations;
CREATE POLICY candidate_academic_formations_insert
  ON public.candidate_academic_formations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidate_academic_formations_delete ON public.candidate_academic_formations;
CREATE POLICY candidate_academic_formations_delete
  ON public.candidate_academic_formations
  FOR DELETE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

-- candidate_work_experiences
DROP POLICY IF EXISTS candidate_work_experiences_select ON public.candidate_work_experiences;
CREATE POLICY candidate_work_experiences_select
  ON public.candidate_work_experiences
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.view')
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.view')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidate_work_experiences_insert ON public.candidate_work_experiences;
CREATE POLICY candidate_work_experiences_insert
  ON public.candidate_work_experiences
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidate_work_experiences_update ON public.candidate_work_experiences;
CREATE POLICY candidate_work_experiences_update
  ON public.candidate_work_experiences
  FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidate_work_experiences_delete ON public.candidate_work_experiences;
CREATE POLICY candidate_work_experiences_delete
  ON public.candidate_work_experiences
  FOR DELETE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

-- candidate_additional_info
DROP POLICY IF EXISTS candidate_additional_info_select ON public.candidate_additional_info;
CREATE POLICY candidate_additional_info_select
  ON public.candidate_additional_info
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.view')
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.view')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidate_additional_info_insert ON public.candidate_additional_info;
CREATE POLICY candidate_additional_info_insert
  ON public.candidate_additional_info
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidate_additional_info_update ON public.candidate_additional_info;
CREATE POLICY candidate_additional_info_update
  ON public.candidate_additional_info
  FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

DROP POLICY IF EXISTS candidate_additional_info_delete ON public.candidate_additional_info;
CREATE POLICY candidate_additional_info_delete
  ON public.candidate_additional_info
  FOR DELETE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.can_access_entity(organization_entity_id, 'candidates.manage')
  );

-- candidate_documents
DROP POLICY IF EXISTS candidate_documents_select_policy ON public.candidate_documents;
CREATE POLICY candidate_documents_select_policy
  ON public.candidate_documents
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.candidates c
      WHERE c.id = candidate_documents.candidate_id
        AND (
          public.is_platform_superadmin()
          OR public.has_platform_permission('platform_candidates.view')
          OR public.has_platform_permission('platform_candidates.manage')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.view')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.manage')
        )
    )
  );

DROP POLICY IF EXISTS candidate_documents_insert_policy ON public.candidate_documents;
CREATE POLICY candidate_documents_insert_policy
  ON public.candidate_documents
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.candidates c
      WHERE c.id = candidate_documents.candidate_id
        AND (
          public.is_platform_superadmin()
          OR public.has_platform_permission('platform_candidates.manage')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.manage')
        )
    )
  );

DROP POLICY IF EXISTS candidate_documents_update_policy ON public.candidate_documents;
CREATE POLICY candidate_documents_update_policy
  ON public.candidate_documents
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.candidates c
      WHERE c.id = candidate_documents.candidate_id
        AND (
          public.is_platform_superadmin()
          OR public.has_platform_permission('platform_candidates.manage')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.manage')
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.candidates c
      WHERE c.id = candidate_documents.candidate_id
        AND (
          public.is_platform_superadmin()
          OR public.has_platform_permission('platform_candidates.manage')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.manage')
        )
    )
  );

DROP POLICY IF EXISTS candidate_documents_delete_policy ON public.candidate_documents;
CREATE POLICY candidate_documents_delete_policy
  ON public.candidate_documents
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.candidates c
      WHERE c.id = candidate_documents.candidate_id
        AND (
          public.is_platform_superadmin()
          OR public.has_platform_permission('platform_candidates.manage')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.manage')
        )
    )
  );

-- candidate_driving_license_categories
DROP POLICY IF EXISTS candidate_dlc_select_policy ON public.candidate_driving_license_categories;
CREATE POLICY candidate_dlc_select_policy
  ON public.candidate_driving_license_categories
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.candidates c
      WHERE c.id = candidate_driving_license_categories.candidate_id
        AND (
          public.is_platform_superadmin()
          OR public.has_platform_permission('platform_candidates.view')
          OR public.has_platform_permission('platform_candidates.manage')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.view')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.manage')
        )
    )
  );

DROP POLICY IF EXISTS candidate_dlc_insert_policy ON public.candidate_driving_license_categories;
CREATE POLICY candidate_dlc_insert_policy
  ON public.candidate_driving_license_categories
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.candidates c
      WHERE c.id = candidate_driving_license_categories.candidate_id
        AND (
          public.is_platform_superadmin()
          OR public.has_platform_permission('platform_candidates.manage')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.manage')
        )
    )
  );

DROP POLICY IF EXISTS candidate_dlc_delete_policy ON public.candidate_driving_license_categories;
CREATE POLICY candidate_dlc_delete_policy
  ON public.candidate_driving_license_categories
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.candidates c
      WHERE c.id = candidate_driving_license_categories.candidate_id
        AND (
          public.is_platform_superadmin()
          OR public.has_platform_permission('platform_candidates.manage')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.manage')
        )
    )
  );

-- candidate_pool_metadata: solo lectura con view, escritura solo con manage
DROP POLICY IF EXISTS candidate_pool_metadata_modify_policy ON public.candidate_pool_metadata;
DROP POLICY IF EXISTS candidate_pool_metadata_insert_policy ON public.candidate_pool_metadata;
DROP POLICY IF EXISTS candidate_pool_metadata_update_policy ON public.candidate_pool_metadata;
DROP POLICY IF EXISTS candidate_pool_metadata_delete_policy ON public.candidate_pool_metadata;

CREATE POLICY candidate_pool_metadata_insert_policy
  ON public.candidate_pool_metadata
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.candidates c
      WHERE c.id = candidate_pool_metadata.candidate_id
        AND (
          public.is_platform_superadmin()
          OR public.has_platform_permission('platform_candidates.manage')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.manage')
        )
    )
  );

CREATE POLICY candidate_pool_metadata_update_policy
  ON public.candidate_pool_metadata
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.candidates c
      WHERE c.id = candidate_pool_metadata.candidate_id
        AND (
          public.is_platform_superadmin()
          OR public.has_platform_permission('platform_candidates.manage')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.manage')
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.candidates c
      WHERE c.id = candidate_pool_metadata.candidate_id
        AND (
          public.is_platform_superadmin()
          OR public.has_platform_permission('platform_candidates.manage')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.manage')
        )
    )
  );

CREATE POLICY candidate_pool_metadata_delete_policy
  ON public.candidate_pool_metadata
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.candidates c
      WHERE c.id = candidate_pool_metadata.candidate_id
        AND (
          public.is_platform_superadmin()
          OR public.has_platform_permission('platform_candidates.manage')
          OR public.can_access_entity(c.organization_entity_id, 'candidates.manage')
        )
    )
  );

-- Storage para documentos de candidatos
DROP POLICY IF EXISTS candidate_docs_objects_select ON storage.objects;
CREATE POLICY candidate_docs_objects_select
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'documents'
    AND public.candidate_storage_object_entity(name) IS NOT NULL
    AND (
      public.is_platform_superadmin()
      OR public.has_platform_permission('platform_candidates.view')
      OR public.has_platform_permission('platform_candidates.manage')
      OR public.can_access_entity(public.candidate_storage_object_entity(name), 'candidates.view')
      OR public.can_access_entity(public.candidate_storage_object_entity(name), 'candidates.manage')
    )
  );

DROP POLICY IF EXISTS candidate_docs_objects_insert ON storage.objects;
CREATE POLICY candidate_docs_objects_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'documents'
    AND public.candidate_storage_object_entity(name) IS NOT NULL
    AND (
      public.is_platform_superadmin()
      OR public.has_platform_permission('platform_candidates.manage')
      OR public.can_access_entity(public.candidate_storage_object_entity(name), 'candidates.manage')
    )
  );

DROP POLICY IF EXISTS candidate_docs_objects_update ON storage.objects;
CREATE POLICY candidate_docs_objects_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'documents'
    AND public.candidate_storage_object_entity(name) IS NOT NULL
    AND (
      public.is_platform_superadmin()
      OR public.has_platform_permission('platform_candidates.manage')
      OR public.can_access_entity(public.candidate_storage_object_entity(name), 'candidates.manage')
    )
  );

DROP POLICY IF EXISTS candidate_docs_objects_delete ON storage.objects;
CREATE POLICY candidate_docs_objects_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'documents'
    AND public.candidate_storage_object_entity(name) IS NOT NULL
    AND (
      public.is_platform_superadmin()
      OR public.has_platform_permission('platform_candidates.manage')
      OR public.can_access_entity(public.candidate_storage_object_entity(name), 'candidates.manage')
    )
  );

-- Lectura auxiliar de áreas y trabajadores para Bolsa Global de Candidatos e Informes Globales
DROP POLICY IF EXISTS organization_areas_select ON public.organization_areas;
CREATE POLICY organization_areas_select
  ON public.organization_areas
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.view')
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.has_platform_permission('reports.cross_tenant')
    OR public.can_access_entity(organization_entity_id, 'staffing.view')
    OR public.can_access_entity(organization_entity_id, 'staffing.manage')
  );

DROP POLICY IF EXISTS workers_select_policy ON public.workers;
CREATE POLICY workers_select_policy
  ON public.workers
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_candidates.view')
    OR public.has_platform_permission('platform_candidates.manage')
    OR public.has_platform_permission('reports.cross_tenant')
    OR public.can_access_entity(organization_entity_id, 'workers.view')
    OR public.can_access_entity(organization_entity_id, 'workers.manage')
  );

-- =============================================================================
-- 5. PLANES DE ENTIDADES (`entity_plans`, `entity_plan_history`)
--    Permisos: entity_plans.view, entity_plans.manage
-- =============================================================================

DROP POLICY IF EXISTS entity_plans_write_policy ON public.entity_plans;
DROP POLICY IF EXISTS entity_plans_insert_policy ON public.entity_plans;
DROP POLICY IF EXISTS entity_plans_update_policy ON public.entity_plans;
DROP POLICY IF EXISTS entity_plans_delete_policy ON public.entity_plans;

CREATE POLICY entity_plans_insert_policy
  ON public.entity_plans
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('entity_plans.manage')
  );

CREATE POLICY entity_plans_update_policy
  ON public.entity_plans
  FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('entity_plans.manage')
  )
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('entity_plans.manage')
  );

CREATE POLICY entity_plans_delete_policy
  ON public.entity_plans
  FOR DELETE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('entity_plans.manage')
  );

DROP POLICY IF EXISTS entity_plan_history_write_policy ON public.entity_plan_history;
DROP POLICY IF EXISTS entity_plan_history_insert_policy ON public.entity_plan_history;

CREATE POLICY entity_plan_history_insert_policy
  ON public.entity_plan_history
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('entity_plans.manage')
  );

-- =============================================================================
-- 6. HISTORIAL DE AUDITORÍA (`audit_events`)
--    Permiso: platform_audit.view (global) o entity_audit.view (entidad)
-- =============================================================================

DROP POLICY IF EXISTS audit_events_select_superadmin ON public.audit_events;
CREATE POLICY audit_events_select_superadmin
  ON public.audit_events
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_audit.view')
    OR (
      organization_entity_id IS NOT NULL
      AND public.can_access_entity(organization_entity_id, 'entity_audit.view')
    )
  );

-- =============================================================================
-- 7. CONFIGURACIÓN DE PLATAFORMA (`provinces`, `municipalities`)
--    Permiso: platform_settings.manage
-- =============================================================================

DROP POLICY IF EXISTS provinces_insert_policy ON public.provinces;
CREATE POLICY provinces_insert_policy
  ON public.provinces
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_settings.manage')
  );

DROP POLICY IF EXISTS provinces_update_policy ON public.provinces;
CREATE POLICY provinces_update_policy
  ON public.provinces
  FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_settings.manage')
  )
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_settings.manage')
  );

DROP POLICY IF EXISTS provinces_delete_policy ON public.provinces;
CREATE POLICY provinces_delete_policy
  ON public.provinces
  FOR DELETE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_settings.manage')
  );

DROP POLICY IF EXISTS municipalities_insert_policy ON public.municipalities;
CREATE POLICY municipalities_insert_policy
  ON public.municipalities
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_settings.manage')
  );

DROP POLICY IF EXISTS municipalities_update_policy ON public.municipalities;
CREATE POLICY municipalities_update_policy
  ON public.municipalities
  FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_settings.manage')
  )
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_settings.manage')
  );

DROP POLICY IF EXISTS municipalities_delete_policy ON public.municipalities;
CREATE POLICY municipalities_delete_policy
  ON public.municipalities
  FOR DELETE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('platform_settings.manage')
  );

-- =============================================================================
-- 8. ROLES Y USUARIOS DE PLATAFORMA (`platform_roles`, `platform_user_roles`)
--    Permisos: platform_roles.view, platform_roles.manage, users.view_all, users.manage_all
-- =============================================================================

DROP POLICY IF EXISTS platform_roles_select_managers ON public.platform_roles;
CREATE POLICY platform_roles_select_managers
  ON public.platform_roles
  FOR SELECT
  TO authenticated
  USING (
    public.has_platform_permission('platform_roles.view')
    OR public.has_platform_permission('platform_roles.manage')
  );

DROP POLICY IF EXISTS platform_roles_delete_protected ON public.platform_roles;
CREATE POLICY platform_roles_delete_protected
  ON public.platform_roles
  FOR DELETE
  TO authenticated
  USING (
    (
      public.is_platform_superadmin()
      OR public.has_platform_permission('platform_roles.manage')
    )
    AND is_system_role = false
  );

DROP POLICY IF EXISTS platform_user_roles_select_superadmin ON public.platform_user_roles;
CREATE POLICY platform_user_roles_select_superadmin
  ON public.platform_user_roles
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('users.view_all')
    OR public.has_platform_permission('users.manage_all')
    OR public.has_platform_permission('platform_roles.view')
    OR public.has_platform_permission('platform_roles.manage')
  );

-- La protección del rol SuperAdmin exclusivo para la cuenta fundadora sigue garantizada
-- por el trigger `platform_user_roles_founder_only`.
DROP POLICY IF EXISTS platform_user_roles_insert ON public.platform_user_roles;
CREATE POLICY platform_user_roles_insert
  ON public.platform_user_roles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('users.manage_all')
  );

DROP POLICY IF EXISTS platform_user_roles_update ON public.platform_user_roles;
CREATE POLICY platform_user_roles_update
  ON public.platform_user_roles
  FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('users.manage_all')
  )
  WITH CHECK (
    public.is_platform_superadmin()
    OR public.has_platform_permission('users.manage_all')
  );

DROP POLICY IF EXISTS platform_user_roles_delete ON public.platform_user_roles;
CREATE POLICY platform_user_roles_delete
  ON public.platform_user_roles
  FOR DELETE
  TO authenticated
  USING (
    public.is_platform_superadmin()
    OR public.has_platform_permission('users.manage_all')
  );

-- =============================================================================
-- 9. ESCALA SALARIAL (`salary_scales`, `salary_groups`, `salary_group_values`)
--    Permiso: salary.manage (global o por entidad vía `can_manage_salary_scale`)
-- =============================================================================

DROP POLICY IF EXISTS salary_scales_manage ON public.salary_scales;

DROP POLICY IF EXISTS salary_scales_update ON public.salary_scales;
CREATE POLICY salary_scales_update
  ON public.salary_scales
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_salary_scale(id))
  WITH CHECK (public.can_manage_salary_scale(id));

DROP POLICY IF EXISTS salary_scales_delete ON public.salary_scales;
CREATE POLICY salary_scales_delete
  ON public.salary_scales
  FOR DELETE
  TO authenticated
  USING (public.can_manage_salary_scale(id));

DROP POLICY IF EXISTS salary_groups_manage ON public.salary_groups;
CREATE POLICY salary_groups_manage
  ON public.salary_groups
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_salary_scale(salary_scale_id));

DROP POLICY IF EXISTS salary_groups_update ON public.salary_groups;
CREATE POLICY salary_groups_update
  ON public.salary_groups
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_salary_scale(salary_scale_id))
  WITH CHECK (public.can_manage_salary_scale(salary_scale_id));

DROP POLICY IF EXISTS salary_groups_delete ON public.salary_groups;
CREATE POLICY salary_groups_delete
  ON public.salary_groups
  FOR DELETE
  TO authenticated
  USING (public.can_manage_salary_scale(salary_scale_id));

DROP POLICY IF EXISTS salary_group_values_manage ON public.salary_group_values;
CREATE POLICY salary_group_values_manage
  ON public.salary_group_values
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.salary_groups sg
      WHERE sg.id = salary_group_values.salary_group_id
        AND public.can_manage_salary_scale(sg.salary_scale_id)
    )
  );

DROP POLICY IF EXISTS salary_group_values_update ON public.salary_group_values;
CREATE POLICY salary_group_values_update
  ON public.salary_group_values
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.salary_groups sg
      WHERE sg.id = salary_group_values.salary_group_id
        AND public.can_manage_salary_scale(sg.salary_scale_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.salary_groups sg
      WHERE sg.id = salary_group_values.salary_group_id
        AND public.can_manage_salary_scale(sg.salary_scale_id)
    )
  );

DROP POLICY IF EXISTS salary_group_values_delete ON public.salary_group_values;
CREATE POLICY salary_group_values_delete
  ON public.salary_group_values
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.salary_groups sg
      WHERE sg.id = salary_group_values.salary_group_id
        AND public.can_manage_salary_scale(sg.salary_scale_id)
    )
  );
