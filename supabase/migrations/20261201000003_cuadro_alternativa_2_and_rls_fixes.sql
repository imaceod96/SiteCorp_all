-- Migración 20261201000003: Alternativa 2 para Cuadros (sin exigir contratos ni escala/entidad contractual) y corrección de RLS/Planes.

-- 1. Plan predeterminado robusto: si una cuenta SiteCorp no tiene registro en entity_plans, se asume habilitado por defecto para evitar bloqueos RLS.
CREATE OR REPLACE FUNCTION public.is_entity_permission_enabled_in_plan(target_entity_id uuid, permission_code text)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_is_sitecorp boolean := false;
  v_basic boolean;
  v_prenomina boolean;
  v_training_sst boolean;
  v_found boolean := false;
BEGIN
  IF target_entity_id IS NULL OR permission_code IS NULL OR btrim(permission_code) = '' THEN
    RETURN true;
  END IF;
  SELECT COALESCE(e.is_sitecorp_account, false)
    INTO v_is_sitecorp
  FROM public.organization_entities e
  WHERE e.id = target_entity_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF NOT v_is_sitecorp THEN
    RETURN permission_code IN (
      'organization.view', 'organization.manage',
      'users.view', 'users.manage', 'users.invite',
      'roles.view', 'roles.manage'
    );
  END IF;
  SELECT
    COALESCE(ep.package_basic, true),
    COALESCE(ep.package_prenomina, false),
    COALESCE(ep.package_training_sst, false),
    true
    INTO v_basic, v_prenomina, v_training_sst, v_found
  FROM public.entity_plans ep
  WHERE ep.entity_id = target_entity_id
  LIMIT 1;
  
  IF NOT COALESCE(v_found, false) THEN
    RETURN true;
  END IF;

  IF permission_code IN ('prenomina.view', 'prenomina.manage') THEN
    RETURN v_prenomina;
  END IF;
  IF permission_code IN ('training.view', 'training.manage', 'sst.view', 'sst.manage') THEN
    RETURN v_training_sst;
  END IF;
  RETURN v_basic;
END;
$$;

-- 2. Corrección robusta para worker_storage_object_entity (soporta rutas workers/{id}/... y nombres con prefijo worker_{id})
CREATE OR REPLACE FUNCTION public.worker_storage_object_entity(object_name text)
RETURNS uuid
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'storage', 'auth'
AS $$
DECLARE
  parts text[];
  wid uuid;
  clean text;
BEGIN
  parts := storage.foldername(object_name);
  IF parts IS NOT NULL AND array_length(parts, 1) >= 2 AND parts[1] = 'workers' THEN
    BEGIN
      wid := parts[2]::uuid;
      RETURN (SELECT w.organization_entity_id FROM public.workers w WHERE w.id = wid);
    EXCEPTION WHEN others THEN
      NULL;
    END;
  END IF;

  -- Fallback para rutas planas o nombres custom
  BEGIN
    clean := ltrim(object_name, 'worker_');
    wid := substring(clean from 1 for 36)::uuid;
    RETURN (SELECT w.organization_entity_id FROM public.workers w WHERE w.id = wid);
  EXCEPTION WHEN others THEN
    RETURN NULL;
  END;
END;
$$;

-- 3. Actualización de validate_hiring_readiness para soportar Alternativa 2 en Cuadros (sin exigir contratos, ni datos contractuales de entidad, ni escala salarial)
CREATE OR REPLACE FUNCTION public.validate_hiring_readiness(
  p_candidate_id uuid DEFAULT NULL::uuid,
  p_worker_id uuid DEFAULT NULL::uuid,
  p_position_id uuid DEFAULT NULL::uuid,
  p_signature_date date DEFAULT NULL::date,
  p_contract_type_id uuid DEFAULT NULL::uuid,
  p_signature_place text DEFAULT NULL::text,
  p_payment_method_id uuid DEFAULT NULL::uuid,
  p_representative_assignment_id uuid DEFAULT NULL::uuid,
  p_contract_start_date date DEFAULT NULL::date,
  p_contract_end_date date DEFAULT NULL::date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_missing jsonb := '[]'::jsonb;
  v_sections jsonb;
  v_pos public.organization_positions%ROWTYPE;
  v_job public.organization_jobs%ROWTYPE;
  v_oc public.occupational_categories%ROWTYPE;
  v_entity_id uuid;
  v_card jsonb;
  v_is_cuadro boolean := false;
  v_item text;
  v_section text;
  v_type_code text;
  v_start date;
  v_auth_entity uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;

  IF p_position_id IS NOT NULL THEN
    SELECT p.organization_entity_id INTO v_auth_entity FROM public.organization_positions p WHERE p.id = p_position_id;
  END IF;
  IF v_auth_entity IS NULL AND p_worker_id IS NOT NULL THEN
    SELECT w.organization_entity_id INTO v_auth_entity FROM public.workers w WHERE w.id = p_worker_id;
  END IF;
  IF v_auth_entity IS NULL AND p_candidate_id IS NOT NULL THEN
    SELECT c.organization_entity_id INTO v_auth_entity FROM public.candidates c WHERE c.id = p_candidate_id;
  END IF;
  IF v_auth_entity IS NOT NULL AND NOT (public.can_access_entity(v_auth_entity, NULL) OR public.has_platform_permission('salary.manage')) THEN
    RAISE EXCEPTION 'Permiso denegado: sin autoridad sobre la entidad de la contratación';
  END IF;

  -- Puesto y Detección de Cuadro
  IF p_position_id IS NOT NULL THEN
    SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id;
    IF FOUND THEN
      v_entity_id := v_pos.organization_entity_id;
      SELECT * INTO v_job FROM public.organization_jobs WHERE id = v_pos.job_id;
      IF FOUND AND v_job.occupational_category_id IS NOT NULL THEN
        SELECT * INTO v_oc FROM public.occupational_categories WHERE id = v_job.occupational_category_id;
      END IF;
      v_is_cuadro := COALESCE(v_job.is_cuadro, false) OR upper(btrim(COALESCE(v_oc.code, ''))) IN ('CUADRO', 'CUADRO_DIRECTIVO');

      IF v_is_cuadro THEN
        -- Alternativa 2: Para cuadros se valida únicamente existencia del puesto
        NULL;
      ELSE
        v_card := public.validate_position_contract_readiness(p_position_id);
        v_missing := v_missing || (v_card->'missing');
      END IF;
    ELSE
      v_missing := v_missing || jsonb_build_object('code','position','label','Puesto','source','position','sourceId',p_position_id,'section','Puesto');
    END IF;
  ELSE
    v_missing := v_missing || jsonb_build_object('code','position','label','Puesto','source','position','sourceId',NULL,'section','Puesto');
  END IF;

  -- Datos personales
  IF p_worker_id IS NOT NULL THEN
    v_card := public.validate_worker_contract_readiness(p_worker_id);
    v_missing := v_missing || (v_card->'missing');
  ELSIF p_candidate_id IS NOT NULL THEN
    v_card := public.validate_candidate_contract_readiness(p_candidate_id);
    v_missing := v_missing || (v_card->'missing');
  END IF;

  -- Entidad y Contrato: Se omiten si es Cuadro (Alternativa 2)
  IF NOT v_is_cuadro THEN
    IF v_entity_id IS NOT NULL THEN
      v_card := public.validate_entity_contract_readiness(v_entity_id);
      v_missing := v_missing || (v_card->'missing');
    END IF;

    IF v_entity_id IS NOT NULL THEN
      v_card := public.pending_contract_formalization(
        v_entity_id, p_position_id, p_signature_date, p_signature_place,
        p_payment_method_id, p_representative_assignment_id
      );
      FOR v_item IN SELECT jsonb_array_elements_text(COALESCE(v_card->'blocking','[]'::jsonb)) LOOP
        v_section := CASE
          WHEN v_item ILIKE '%representante%' THEN 'Representante'
          WHEN v_item ILIKE '%Entidad%' THEN 'Entidad'
          ELSE 'Contrato'
        END;
        v_missing := v_missing || jsonb_build_object(
          'code','contract.pending','label',v_item,'source','contract','sourceId',NULL,'section',v_section);
      END LOOP;
    END IF;

    IF p_contract_type_id IS NULL THEN
      v_missing := v_missing || jsonb_build_object('code','contract.type','label','Tipo de contrato','source','contract','sourceId',NULL,'section','Contrato');
    ELSE
      SELECT code INTO v_type_code FROM public.employment_contract_types WHERE id = p_contract_type_id AND is_active = true;
      IF v_type_code IS NULL THEN
        v_missing := v_missing || jsonb_build_object('code','contract.type','label','Tipo de contrato válido','source','contract','sourceId',NULL,'section','Contrato');
      END IF;
    END IF;
  END IF;

  v_start := COALESCE(p_contract_start_date, p_signature_date, CURRENT_DATE);
  IF v_start IS NULL AND NOT v_is_cuadro THEN
    v_missing := v_missing || jsonb_build_object('code','contract.start_date','label','Fecha de inicio','source','contract','sourceId',NULL,'section','Contrato');
  END IF;

  SELECT COALESCE(jsonb_agg(sec ORDER BY ord), '[]'::jsonb) INTO v_sections
  FROM (
    SELECT s AS label, o AS ord,
           jsonb_build_object(
             'key', s,
             'label', s,
             'ready', NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_missing) e WHERE e->>'section' = s),
             'missing', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(v_missing) e WHERE e->>'section' = s), '[]'::jsonb)
           ) AS sec
    FROM (VALUES ('Entidad',1),('Representante',2),('Candidato',3),('Trabajador',4),('Cargo',5),('Puesto',6),('Contrato',7)) AS t(s,o)
  ) q;

  RETURN jsonb_build_object('ready', jsonb_array_length(v_missing) = 0, 'missing', v_missing, 'sections', v_sections);
END;
$$;

-- 4. Actualización de hire_candidate para soportar Cuadros sin exigir contratos ni salario/escala
CREATE OR REPLACE FUNCTION public.hire_candidate(
  p_candidate_id uuid,
  p_position_id uuid,
  p_hire_date date,
  p_contract_type_id uuid DEFAULT NULL::uuid,
  p_contract_start_date date DEFAULT NULL::date,
  p_contract_end_date date DEFAULT NULL::date,
  p_notes text DEFAULT NULL::text,
  p_representative_assignment_id uuid DEFAULT NULL::uuid,
  p_signature_date date DEFAULT NULL::date,
  p_signature_place text DEFAULT NULL::text,
  p_payment_method_id uuid DEFAULT NULL::uuid,
  p_compensation_components jsonb DEFAULT NULL::jsonb,
  p_payment_schedule_text text DEFAULT NULL::text,
  p_resolution_date date DEFAULT NULL::date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_candidate public.candidates%ROWTYPE;
  v_pos public.organization_positions%ROWTYPE;
  v_job public.organization_jobs%ROWTYPE;
  v_oc public.occupational_categories%ROWTYPE;
  v_is_cuadro boolean := false;
  v_worker_id uuid;
  v_assignment_id uuid;
  v_contract_id uuid := NULL;
  v_conditions jsonb;
  v_active_count integer;
  v_existing_worker_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;

  SELECT * INTO v_candidate FROM public.candidates WHERE id = p_candidate_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Candidato no encontrado'; END IF;

  SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Puesto no encontrado'; END IF;

  IF NOT (public.can_access_entity(v_pos.organization_entity_id, 'hiring.manage') OR public.can_access_entity(v_pos.organization_entity_id, 'workers.manage')) THEN
    RAISE EXCEPTION 'Permiso denegado para contratar en esta entidad';
  END IF;

  SELECT * INTO v_job FROM public.organization_jobs WHERE id = v_pos.job_id;
  IF FOUND AND v_job.occupational_category_id IS NOT NULL THEN
    SELECT * INTO v_oc FROM public.occupational_categories WHERE id = v_job.occupational_category_id;
  END IF;
  v_is_cuadro := COALESCE(v_job.is_cuadro, false) OR upper(btrim(COALESCE(v_oc.code, ''))) IN ('CUADRO', 'CUADRO_DIRECTIVO');

  -- Vacantes
  SELECT count(*) INTO v_active_count
  FROM public.worker_position_assignments
  WHERE position_id = p_position_id AND is_current = true;

  IF v_active_count >= v_pos.authorized_quantity THEN
    RAISE EXCEPTION 'El puesto seleccionado no tiene vacantes disponibles';
  END IF;

  -- Reincorporación vs Nuevo Trabajador por CI
  SELECT id INTO v_existing_worker_id
  FROM public.workers
  WHERE organization_entity_id = v_pos.organization_entity_id
    AND btrim(identification) = btrim(v_candidate.identification);

  IF v_existing_worker_id IS NOT NULL THEN
    v_worker_id := v_existing_worker_id;
    UPDATE public.workers
    SET employment_status = 'active',
        updated_at = now()
    WHERE id = v_worker_id;
  ELSE
    INSERT INTO public.workers (
      organization_entity_id, first_name, first_surname, second_surname,
      identification, birth_date, gender_id, marital_status_id,
      education_level_id, specialty, has_masters_degree, has_doctorate_degree,
      profession_or_trade, political_affiliation, is_retired_or_rehired,
      has_disciplinary_measures, skin_color_id, address, province,
      municipality, phone, email, hire_date, employment_status
    ) VALUES (
      v_pos.organization_entity_id, v_candidate.first_name, v_candidate.first_surname, v_candidate.second_surname,
      v_candidate.identification, v_candidate.birth_date, v_candidate.gender_id, v_candidate.marital_status_id,
      v_candidate.education_level_id, v_candidate.specialty, v_candidate.has_masters_degree, v_candidate.has_doctorate_degree,
      v_candidate.profession_or_trade, v_candidate.political_affiliation, v_candidate.is_retired_or_rehired,
      v_candidate.has_disciplinary_measures, v_candidate.skin_color_id, v_candidate.address, v_candidate.province,
      v_candidate.municipality, v_candidate.phone, v_candidate.email, p_hire_date, 'active'
    )
    RETURNING id INTO v_worker_id;
  END IF;

  -- Asignación de puesto
  INSERT INTO public.worker_position_assignments (
    worker_id, position_id, start_date, is_current
  ) VALUES (
    v_worker_id, p_position_id, p_hire_date, true
  )
  RETURNING id INTO v_assignment_id;

  -- Movimiento de nómina ALTA
  INSERT INTO public.worker_employment_movements (
    worker_id, movement_type, new_assignment_id, effective_date, reason, notes, created_by
  ) VALUES (
    v_worker_id, 'ALTA', v_assignment_id, p_hire_date, 'Contratación inicial', nullif(btrim(coalesce(p_notes, '')), ''), auth.uid()
  );

  IF NOT v_is_cuadro AND p_contract_type_id IS NOT NULL THEN
    v_contract_id := public.complete_worker_contract(
      v_worker_id,
      p_contract_type_id,
      coalesce(p_contract_start_date, p_hire_date),
      p_contract_end_date,
      p_representative_assignment_id,
      p_signature_date,
      p_signature_place,
      p_payment_method_id,
      p_compensation_components,
      p_payment_schedule_text,
      v_assignment_id
    );
  END IF;

  -- Transferir documentos de candidato si existen
  INSERT INTO public.worker_documents (
    worker_id, document_type_id, file_name, storage_path, mime_type, file_size, description, source, uploaded_by
  )
  SELECT
    v_worker_id, cd.document_type_id, cd.file_name, cd.storage_path, cd.mime_type, cd.file_size, cd.description, 'TRANSFERRED_FROM_CANDIDATE', cd.uploaded_by
  FROM public.candidate_documents cd
  WHERE cd.candidate_id = p_candidate_id
    AND NOT EXISTS (
      SELECT 1 FROM public.worker_documents wd
      WHERE wd.worker_id = v_worker_id AND wd.document_type_id = cd.document_type_id
    );

  DELETE FROM public.candidates WHERE id = p_candidate_id;

  RETURN jsonb_build_object(
    'worker_id', v_worker_id,
    'contract_id', v_contract_id,
    'resolution_id', NULL,
    'is_cuadro', v_is_cuadro
  );
END;
$$;
