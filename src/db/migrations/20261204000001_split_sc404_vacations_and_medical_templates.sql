-- =============================================================================
-- Migración: Separación de plantillas SC-4-04 (Vacaciones vs Certificados Médicos)
-- =============================================================================
-- 1. Mantiene `SC_4_04` para Vacaciones (renombrado a "SC-4-04 Vacaciones") para
--    preservar intactas todas las plantillas, versiones y archivos ya cargados.
-- 2. Registra el nuevo tipo documental `SC_4_04_MEDICAL_CERTIFICATE`
--    ("SC-4-04 Certificados Médicos"), que inicia vacío para que cada entidad
--    cargue su versión específica.
-- 3. Comparte exactamente el mismo catálogo de variables en `public.document_variables`
--    agregando `'SC_4_04_MEDICAL_CERTIFICATE'` a todas las variables de `'SC_4_04'`.
-- 4. Endurece `public.begin_sc404_generation` para exigir la plantilla específica
--    de cada origen sin respaldo cruzado:
--      · VACATION            -> SC_4_04
--      · MEDICAL_CERTIFICATE -> SC_4_04_MEDICAL_CERTIFICATE
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Catálogo de tipos de plantilla (`public.document_template_types`)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_sc404_sort integer;
  v_next_sort integer;
  v_target_sort integer;
BEGIN
  IF EXISTS (
    SELECT 1
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name = 'document_template_types'
  ) THEN
    -- Renombrar el tipo existente SC_4_04 -> SC-4-04 Vacaciones
    UPDATE public.document_template_types
       SET name = 'SC-4-04 Vacaciones',
           description = 'Modelo SC-4-04 — Notificación de Vacaciones'
     WHERE code = 'SC_4_04';

    IF NOT EXISTS (
      SELECT 1
        FROM public.document_template_types
       WHERE code = 'SC_4_04_MEDICAL_CERTIFICATE'
    ) THEN
      SELECT sort_order
        INTO v_sc404_sort
        FROM public.document_template_types
       WHERE code = 'SC_4_04';

      v_sc404_sort := COALESCE(v_sc404_sort, 40);

      SELECT MIN(sort_order)
        INTO v_next_sort
        FROM public.document_template_types
       WHERE sort_order > v_sc404_sort;

      IF v_next_sort IS NOT NULL AND v_next_sort > v_sc404_sort + 1 THEN
        v_target_sort := v_sc404_sort + 1;
      ELSE
        -- Desplazar en orden descendente por si existiera índice único sobre sort_order
        UPDATE public.document_template_types
           SET sort_order = sort_order + 10
         WHERE sort_order > v_sc404_sort;
        v_target_sort := v_sc404_sort + 1;
      END IF;

      INSERT INTO public.document_template_types (code, name, description, sort_order, is_active)
      VALUES (
        'SC_4_04_MEDICAL_CERTIFICATE',
        'SC-4-04 Certificados Médicos',
        'Modelo SC-4-04 — Notificación de Licencias y Subsidios por Certificado Médico',
        v_target_sort,
        true
      );
    ELSE
      UPDATE public.document_template_types
         SET name = 'SC-4-04 Certificados Médicos',
             description = 'Modelo SC-4-04 — Notificación de Licencias y Subsidios por Certificado Médico',
             is_active = true
       WHERE code = 'SC_4_04_MEDICAL_CERTIFICATE';
    END IF;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Variables compartidas (`public.document_variables`)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name = 'document_variables'
  ) THEN
    UPDATE public.document_variables
       SET document_types = array_append(document_types, 'SC_4_04_MEDICAL_CERTIFICATE')
     WHERE 'SC_4_04' = ANY(document_types)
       AND NOT ('SC_4_04_MEDICAL_CERTIFICATE' = ANY(document_types));
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Validación estricta de tipo de plantilla en `public.begin_sc404_generation`
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.begin_sc404_generation(
  p_source_type text,
  p_source_id uuid,
  p_template_version_id uuid,
  p_actor_user_id uuid DEFAULT NULL::uuid
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_entity_id uuid;
  v_worker_id uuid;
  v_source_creator uuid;
  v_required_permission text;
  v_expected_type_code text;
  v_expected_type_label text;
  v_entity public.organization_entities%rowtype;
  v_version public.document_template_versions%rowtype;
  v_generation_number integer;
  v_document_id uuid;
  v_storage_path text;
  v_required jsonb;
  v_existing_id uuid;
  v_actor uuid;
begin
  if auth.uid() is null and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'No autenticado';
  end if;

  if p_source_type = 'VACATION' then
    select organization_entity_id, worker_id, created_by into v_entity_id, v_worker_id, v_source_creator
    from public.worker_vacations
    where id = p_source_id and status <> 'CANCELLED';
    if v_worker_id is null then
      raise exception 'Período de vacaciones no encontrado (o cancelado)';
    end if;
    v_required_permission := 'vacations.manage';
    v_expected_type_code := 'SC_4_04';
    v_expected_type_label := 'SC-4-04 Vacaciones';
  elsif p_source_type = 'MEDICAL_CERTIFICATE' then
    select organization_entity_id, worker_id, created_by into v_entity_id, v_worker_id, v_source_creator
    from public.worker_medical_certificates
    where id = p_source_id;
    if v_worker_id is null then
      raise exception 'Certificado médico no encontrado';
    end if;
    v_required_permission := 'medical_certificates.manage';
    v_expected_type_code := 'SC_4_04_MEDICAL_CERTIFICATE';
    v_expected_type_label := 'SC-4-04 Certificados Médicos';
  else
    raise exception 'Tipo de origen no soportado para SC-4-04';
  end if;

  v_actor := coalesce(p_actor_user_id, auth.uid(), v_source_creator);

  select * into v_entity from public.organization_entities where id = v_entity_id;
  if not found then
    raise exception 'Entidad no encontrada';
  end if;
  if coalesce(v_entity.is_sitecorp_account, false) = false then
    raise exception 'Esta entidad no utiliza los módulos internos de SiteCorp';
  end if;

  if coalesce(auth.role(), '') <> 'service_role'
     and not public.can_access_entity(v_entity_id, v_required_permission) then
    raise exception 'No tiene permiso (%I) para generar documentos de esta entidad', v_required_permission;
  end if;

  select * into v_version from public.document_template_versions where id = p_template_version_id;
  if not found then
    raise exception 'Versión de plantilla no encontrada';
  end if;

  if v_version.organization_entity_id <> v_entity_id then
    raise exception 'La plantilla no pertenece a la entidad del documento';
  end if;

  if v_version.document_type_code <> v_expected_type_code then
    raise exception 'La plantilla no corresponde al tipo documental %', v_expected_type_label;
  end if;

  if v_version.configured_file_path is null then
    raise exception 'La versión de plantilla no tiene un documento configurado';
  end if;

  if v_version.configured_file_format is distinct from 'DOCX' then
    raise exception 'El documento configurado de esta plantilla es Word 97-2003 (.doc): cárguelo en formato .docx para poder generar documentos';
  end if;

  if v_version.analysis is null then
    raise exception 'La versión de plantilla no tiene un análisis de variables válido';
  end if;

  v_required := coalesce(v_version.analysis->'required_variables', '[]'::jsonb);

  if exists (
    select 1 from public.worker_documents
    where source = 'GENERATED' and generation_status = 'PROCESSING'
      and document_source_type = p_source_type
      and document_source_id = p_source_id
  ) then
    raise exception 'Ya hay una generación de documento en curso para este registro';
  end if;

  select id into v_existing_id from public.worker_documents
  where source = 'GENERATED' and generation_status = 'COMPLETED'
    and document_source_type = p_source_type
    and document_source_id = p_source_id
    and document_template_version_id = p_template_version_id
  limit 1;

  if v_existing_id is not null then
    raise exception 'SC404_ALREADY_EXISTS|%', v_existing_id using errcode = 'P0001';
  end if;

  select coalesce(max(generation_number), 0) + 1 into v_generation_number
  from public.worker_documents
  where document_source_type = p_source_type
    and document_source_id = p_source_id;

  insert into public.worker_documents (
    worker_id, organization_entity_id, document_type_id, document_source_type, document_source_id,
    file_name, storage_path, mime_type, file_size, description,
    source, document_template_version_id, generation_number, generation_status, uploaded_by
  ) values (
    v_worker_id, v_entity_id, 'SC_4_04', p_source_type, p_source_id,
    'Documento en preparación', 'pending', null, null, null,
    'GENERATED', p_template_version_id, v_generation_number, 'PROCESSING', v_actor
  ) returning id into v_document_id;

  v_storage_path := 'workers/' || v_worker_id::text || '/generated/' || v_document_id::text || '.docx';

  return jsonb_build_object(
    'worker_document_id', v_document_id,
    'worker_id', v_worker_id,
    'generation_number', v_generation_number,
    'storage_path', v_storage_path,
    'document_template_version_id', p_template_version_id,
    'required_variables', v_required
  );
end;
$function$;

REVOKE EXECUTE ON FUNCTION public.begin_sc404_generation(text, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.begin_sc404_generation(text, uuid, uuid, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
