-- Migración 20261201000003: Alternativa 2 para Cuadros (sin exigir contratos, firmas ni escala/entidad contractual) y corrección de RLS/Planes/Permisos.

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

-- 3. Permisos coherentes para flujos invocados desde Contratación ('hiring.manage') además de Trabajadores ('workers.manage')
CREATE OR REPLACE FUNCTION public.validate_candidate_contract_readiness(p_candidate_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_c public.candidates%ROWTYPE;
  v_missing jsonb := '[]'::jsonb;
  v_section text := 'Candidato';
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;

  SELECT * INTO v_c FROM public.candidates WHERE id = p_candidate_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ready', false, 'missing', jsonb_build_array(
      jsonb_build_object('code','candidate','label','Candidato','source','candidate','sourceId',p_candidate_id,'section',v_section)));
  END IF;

  IF NOT (public.can_access_entity(v_c.organization_entity_id,'candidates.view')
          OR public.can_access_entity(v_c.organization_entity_id,'candidates.manage')
          OR public.can_access_entity(v_c.organization_entity_id,'hiring.manage')
          OR public.can_access_entity(v_c.organization_entity_id,'workers.manage')) THEN
    RAISE EXCEPTION 'No tiene permiso para consultar este candidato';
  END IF;

  IF nullif(btrim(coalesce(v_c.first_name,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','candidate.first_name','label','Nombre','source','candidate','sourceId',p_candidate_id,'section',v_section);
  END IF;
  IF nullif(btrim(coalesce(v_c.first_surname,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','candidate.first_surname','label','Primer apellido','source','candidate','sourceId',p_candidate_id,'section',v_section);
  END IF;
  IF nullif(btrim(coalesce(v_c.identification,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','candidate.identification','label','Carné de identidad','source','candidate','sourceId',p_candidate_id,'section',v_section);
  END IF;
  IF v_c.birth_date IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','candidate.birth_date','label','Fecha de nacimiento','source','candidate','sourceId',p_candidate_id,'section',v_section);
  END IF;
  IF nullif(btrim(coalesce(v_c.profession_or_trade,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','candidate.profession','label','Profesión u oficio','source','candidate','sourceId',p_candidate_id,'section',v_section);
  END IF;
  IF nullif(btrim(coalesce(v_c.address,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','candidate.address','label','Dirección particular','source','candidate','sourceId',p_candidate_id,'section',v_section);
  END IF;
  IF nullif(btrim(coalesce(v_c.province,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','candidate.province','label','Provincia','source','candidate','sourceId',p_candidate_id,'section',v_section);
  END IF;
  IF nullif(btrim(coalesce(v_c.municipality,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','candidate.municipality','label','Municipio','source','candidate','sourceId',p_candidate_id,'section',v_section);
  END IF;

  RETURN jsonb_build_object('ready', jsonb_array_length(v_missing) = 0, 'missing', v_missing);
END $$;

CREATE OR REPLACE FUNCTION public.validate_worker_contract_readiness(p_worker_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_w public.workers%ROWTYPE;
  v_missing jsonb := '[]'::jsonb;
  v_section text := 'Trabajador';
BEGIN
  IF auth.uid() IS NULL AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT * INTO v_w FROM public.workers WHERE id = p_worker_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ready', false, 'missing', jsonb_build_array(
      jsonb_build_object('code','worker','label','Trabajador','source','worker','sourceId',p_worker_id,'section',v_section)));
  END IF;

  IF coalesce(auth.role(), '') <> 'service_role' AND NOT (
    public.can_access_entity(v_w.organization_entity_id,'workers.view')
          OR public.can_access_entity(v_w.organization_entity_id,'workers.manage')
          OR public.can_access_entity(v_w.organization_entity_id,'hiring.manage')) THEN
    RAISE EXCEPTION 'No tiene permiso para consultar este trabajador';
  END IF;

  IF nullif(btrim(concat_ws(' ', coalesce(v_w.first_name,''), coalesce(v_w.first_surname,''))),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','worker.full_name','label','Nombre completo','source','worker','sourceId',p_worker_id,'section',v_section);
  END IF;
  IF nullif(btrim(coalesce(v_w.identification,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','worker.identification','label','Carné de identidad','source','worker','sourceId',p_worker_id,'section',v_section);
  END IF;
  IF v_w.birth_date IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','worker.birth_date','label','Fecha de nacimiento','source','worker','sourceId',p_worker_id,'section',v_section);
  END IF;
  IF nullif(btrim(coalesce(v_w.profession_or_trade,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','worker.profession','label','Profesión u oficio','source','worker','sourceId',p_worker_id,'section',v_section);
  END IF;
  IF nullif(btrim(coalesce(v_w.address,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','worker.address','label','Dirección particular','source','worker','sourceId',p_worker_id,'section',v_section);
  END IF;
  IF nullif(btrim(coalesce(v_w.province,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','worker.province','label','Provincia','source','worker','sourceId',p_worker_id,'section',v_section);
  END IF;
  IF nullif(btrim(coalesce(v_w.municipality,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','worker.municipality','label','Municipio','source','worker','sourceId',p_worker_id,'section',v_section);
  END IF;

  RETURN jsonb_build_object('ready', jsonb_array_length(v_missing) = 0, 'missing', v_missing);
END $$;

CREATE OR REPLACE FUNCTION public.create_payroll_movement(
  p_worker_id uuid,
  p_event_type text,
  p_effective_date date,
  p_old_position_id uuid,
  p_new_position_id uuid DEFAULT NULL::uuid,
  p_assignment_id uuid DEFAULT NULL::uuid,
  p_event_id uuid DEFAULT NULL::uuid,
  p_old_salary numeric DEFAULT NULL::numeric,
  p_old_group_seq integer DEFAULT NULL::integer,
  p_new_salary numeric DEFAULT NULL::numeric,
  p_new_group_seq integer DEFAULT NULL::integer,
  p_description text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
declare
  v_worker public.workers%rowtype;
  v_entity public.organization_entities%rowtype;
  v_parent public.organization_entities%rowtype;
  v_company_name text;
  v_unit_name text;
  v_organism text;
  v_gender_code text;
  v_name text;
  v_old_area text; v_old_job text; v_old_seq integer; v_old_sal numeric;
  v_new_area text; v_new_job text; v_new_seq integer; v_new_sal numeric;
  v_currency text;
  v_group uuid;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if p_event_type not in ('ALTA','REUBICACION','BAJA') then
    raise exception 'Tipo de movimiento no válido';
  end if;
  if p_effective_date is null then
    raise exception 'La fecha efectiva del movimiento es obligatoria';
  end if;

  select * into v_worker from public.workers where id = p_worker_id;
  if not found then raise exception 'Trabajador no encontrado'; end if;

  if not (
    public.can_access_entity(v_worker.organization_entity_id, 'workers.manage')
    or (p_event_type = 'ALTA' and public.can_access_entity(v_worker.organization_entity_id, 'hiring.manage'))
  ) then
    raise exception 'No tiene permiso para registrar movimientos de esta entidad';
  end if;

  select * into v_entity from public.organization_entities where id = v_worker.organization_entity_id;
  if v_entity.parent_id is not null then
    select * into v_parent from public.organization_entities where id = v_entity.parent_id;
  end if;

  if v_entity.entity_type = 'ueb' then
    v_unit_name := v_entity.name;
    v_company_name := v_parent.name;
    v_organism := coalesce(nullif(btrim(v_parent.organism), ''), nullif(btrim(v_entity.organism), ''));
  elsif v_entity.entity_type = 'business_group' then
    v_company_name := v_entity.name;
    v_unit_name := null;
    v_organism := nullif(btrim(v_entity.organism), '');
  else
    v_company_name := v_entity.name;
    v_unit_name := null;
    v_organism := nullif(btrim(v_entity.organism), '');
  end if;

  select case when g.code = 'male' then 'M' when g.code = 'female' then 'F' else g.code end
  into v_gender_code
  from public.genders g where g.id = v_worker.gender_id;

  v_name := nullif(btrim(concat_ws(' ', v_worker.first_name, v_worker.first_surname, v_worker.second_surname)), '');

  if p_old_position_id is not null then
    select a.name, j.name into v_old_area, v_old_job
    from public.organization_positions p
    join public.organization_jobs j on j.id = p.job_id
    left join public.organization_areas a on a.id = j.area_id
    where p.id = p_old_position_id;

    select ctx.salary_group_id, ctx.amount, ctx.currency_code into v_group, v_old_sal, v_currency
    from public.position_salary_context(p_old_position_id, p_effective_date) ctx;
    if v_old_sal is not null then
      select sg.sequence_number into v_old_seq from public.salary_groups sg where sg.id = v_group;
    end if;
  end if;

  if p_new_position_id is not null then
    select a.name, j.name into v_new_area, v_new_job
    from public.organization_positions p
    join public.organization_jobs j on j.id = p.job_id
    left join public.organization_areas a on a.id = j.area_id
    where p.id = p_new_position_id;

    select ctx.salary_group_id, ctx.amount, ctx.currency_code into v_group, v_new_sal, v_currency
    from public.position_salary_context(p_new_position_id, p_effective_date) ctx;
    if v_new_sal is not null then
      select sg.sequence_number into v_new_seq from public.salary_groups sg where sg.id = v_group;
    end if;
  end if;

  if p_old_salary is not null then v_old_sal := p_old_salary; end if;
  if p_old_group_seq is not null then v_old_seq := p_old_group_seq; end if;
  if p_new_salary is not null then v_new_sal := p_new_salary; end if;
  if p_new_group_seq is not null then v_new_seq := p_new_group_seq; end if;

  insert into public.worker_payroll_movements (
    company_client_id, organization_entity_id, worker_id, assignment_id, position_id, job_id,
    event_type, effective_date,
    organism_snapshot, company_snapshot, unit_snapshot,
    identification_snapshot, worker_name_snapshot, first_name_snapshot, first_surname_snapshot,
    second_surname_snapshot, gender_code_snapshot,
    area_act_snapshot, cargo_act_snapshot, area_nva_snapshot, cargo_nva_snapshot,
    ge_act_sequence, sal_act_snapshot, ge_nva_sequence, sal_nva_snapshot, currency_snapshot,
    description, event_id, created_by
  ) values (
    v_worker.company_client_id, v_worker.organization_entity_id, v_worker.id, p_assignment_id,
    coalesce(p_new_position_id, p_old_position_id), null,
    p_event_type, p_effective_date,
    v_organism, v_company_name, v_unit_name,
    v_worker.identification, v_name, v_worker.first_name, v_worker.first_surname,
    v_worker.second_surname, v_gender_code,
    v_old_area, v_old_job, v_new_area, v_new_job,
    v_old_seq, v_old_sal, v_new_seq, v_new_sal, v_currency,
    nullif(btrim(coalesce(p_description, '')), ''), p_event_id, auth.uid()
  )
  on conflict (
    worker_id,
    event_type,
    effective_date,
    coalesce(event_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(assignment_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  do update set updated_at = now()
  returning id into v_id;

  return v_id;
end;
$$;

CREATE OR REPLACE FUNCTION public.create_worker_resolution(
  p_worker_id uuid,
  p_assignment_id uuid,
  p_position_id uuid,
  p_resolution_date date,
  p_representative_assignment_id uuid DEFAULT NULL::uuid,
  p_work_content_override text DEFAULT NULL::text,
  p_event_type text DEFAULT 'HIRE'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_worker public.workers%ROWTYPE;
  v_pos public.organization_positions%ROWTYPE;
  v_job public.organization_jobs%ROWTYPE;
  v_entity public.organization_entities%ROWTYPE;
  v_parent public.organization_entities%ROWTYPE;
  v_assignment public.organization_representative_assignments%ROWTYPE;
  v_rep_pos public.organization_representative_positions%ROWTYPE;
  v_group_sequence integer;
  v_amount numeric;
  v_currency text;
  v_work_content text;
  v_id uuid;
  v_event text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF p_resolution_date IS NULL THEN
    RAISE EXCEPTION 'La fecha de Resolución es obligatoria';
  END IF;

  SELECT * INTO v_worker FROM public.workers WHERE id = p_worker_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trabajador no encontrado';
  END IF;
  v_event := CASE WHEN upper(btrim(coalesce(p_event_type, ''))) = 'MOVEMENT' THEN 'MOVEMENT' ELSE 'HIRE' END;
  IF NOT (
    public.can_access_entity(v_worker.organization_entity_id, 'workers.manage')
    OR (v_event = 'HIRE' AND public.can_access_entity(v_worker.organization_entity_id, 'hiring.manage'))
  ) THEN
    RAISE EXCEPTION 'No tiene permiso para gestionar trabajadores de esta entidad';
  END IF;

  SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El puesto seleccionado no existe';
  END IF;
  IF v_pos.organization_entity_id <> v_worker.organization_entity_id THEN
    RAISE EXCEPTION 'El puesto seleccionado no pertenece a la entidad del trabajador';
  END IF;
  SELECT * INTO v_job FROM public.organization_jobs WHERE id = v_pos.job_id;
  IF NOT coalesce(v_job.is_principal_specialist, false) THEN
    RAISE EXCEPTION 'El Cargo de destino no es Especialista Principal';
  END IF;

  SELECT * INTO v_entity FROM public.organization_entities WHERE id = v_pos.organization_entity_id;
  IF v_entity.entity_type = 'ueb' AND v_entity.parent_id IS NOT NULL THEN
    SELECT * INTO v_parent FROM public.organization_entities WHERE id = v_entity.parent_id;
  END IF;

  v_work_content := nullif(btrim(coalesce(p_work_content_override, '')), '');
  IF v_work_content IS NOT NULL
     AND v_work_content IS DISTINCT FROM nullif(btrim(coalesce(v_pos.work_content, '')), '') THEN
    IF NOT public.can_access_entity(v_worker.organization_entity_id, 'staffing.manage') THEN
      RAISE EXCEPTION 'No tiene permiso para modificar el Puesto (Funciones / contenido de trabajo)';
    END IF;
    UPDATE public.organization_positions SET work_content = v_work_content, updated_at = now() WHERE id = v_pos.id;
    v_pos.work_content := v_work_content;
  ELSE
    v_work_content := nullif(btrim(coalesce(v_pos.work_content, '')), '');
  END IF;

  IF v_job.salary_group_id IS NOT NULL THEN
    SELECT sequence_number INTO v_group_sequence FROM public.salary_groups WHERE id = v_job.salary_group_id;
  END IF;
  SELECT ctx.amount, ctx.currency_code INTO v_amount, v_currency
  FROM public.position_salary_context(p_position_id, p_resolution_date) ctx;

  IF p_representative_assignment_id IS NOT NULL THEN
    SELECT * INTO v_assignment FROM public.organization_representative_assignments WHERE id = p_representative_assignment_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'El representante seleccionado no existe';
    END IF;
    SELECT * INTO v_rep_pos FROM public.organization_representative_positions WHERE id = v_assignment.representative_position_id;
    IF v_rep_pos.organization_entity_id IS DISTINCT FROM v_worker.organization_entity_id THEN
      RAISE EXCEPTION 'El representante seleccionado pertenece a otra entidad';
    END IF;
    IF p_resolution_date < v_assignment.effective_from
       OR (v_assignment.effective_to IS NOT NULL AND p_resolution_date > v_assignment.effective_to) THEN
      RAISE EXCEPTION 'El representante seleccionado no estaba vigente en la fecha de la Resolución';
    END IF;
  END IF;

  INSERT INTO public.worker_resolutions (
    company_client_id, organization_entity_id, worker_id, assignment_id, position_id, job_id,
    event_type, resolution_date,
    worker_name_snapshot, worker_identification_snapshot,
    entity_name_snapshot, parent_company_name_snapshot, municipality_snapshot, revolution_year_snapshot,
    job_name_snapshot, salary_group_sequence_snapshot, salary_amount_snapshot, salary_currency_snapshot,
    work_content_snapshot,
    representative_assignment_id, representative_name_snapshot, representative_position_snapshot,
    status, created_by
  ) VALUES (
    v_worker.company_client_id, v_worker.organization_entity_id, v_worker.id, p_assignment_id, v_pos.id, v_job.id,
    v_event, p_resolution_date,
    nullif(btrim(concat_ws(' ', v_worker.first_name, v_worker.first_surname, v_worker.second_surname)), ''),
    nullif(btrim(coalesce(v_worker.identification, '')), ''),
    nullif(btrim(coalesce(v_entity.name, '')), ''),
    CASE WHEN v_parent.id IS NULL THEN NULL ELSE nullif(btrim(coalesce(v_parent.name, '')), '') END,
    nullif(btrim(coalesce(v_entity.municipality, '')), ''),
    nullif(btrim(coalesce(v_entity.revolution_year, '')), ''),
    nullif(btrim(coalesce(v_job.name, '')), ''),
    v_group_sequence, v_amount, v_currency,
    v_work_content,
    p_representative_assignment_id, v_assignment.person_name, v_rep_pos.title,
    'PENDING_TEMPLATE', auth.uid()
  ) RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'resolution_id', v_id,
    'worker_id', v_worker.id,
    'entity_id', v_worker.organization_entity_id,
    'resolution_date', p_resolution_date
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_contract_conditions(
  p_contract_id uuid,
  p_signature_date date DEFAULT NULL::date,
  p_signature_place text DEFAULT NULL::text,
  p_payment_method_id uuid DEFAULT NULL::uuid,
  p_compensation_components jsonb DEFAULT NULL::jsonb,
  p_representative_assignment_id uuid DEFAULT NULL::uuid,
  p_payment_schedule_text text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_contract public.employment_contracts%ROWTYPE;
  v_position_id uuid;
  v_pending jsonb;
  v_blocking text[];
  v_item record;
  v_type text;
  v_desc text;
  v_amount numeric;
  v_components numeric := 0;
  v_count integer := 0;
  v_total numeric;
  v_struct jsonb;
  v_person jsonb;
  v_all_missing jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF p_contract_id IS NULL THEN
    RAISE EXCEPTION 'El contrato es obligatorio';
  END IF;

  SELECT * INTO v_contract FROM public.employment_contracts WHERE id = p_contract_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contrato no encontrado';
  END IF;
  IF NOT (
    public.can_access_entity(v_contract.organization_entity_id, 'workers.manage')
    OR public.can_access_entity(v_contract.organization_entity_id, 'hiring.manage')
  ) THEN
    RAISE EXCEPTION 'No tiene permiso para gestionar contratos de esta entidad';
  END IF;

  SELECT a.position_id INTO v_position_id
  FROM public.worker_position_assignments a WHERE a.id = v_contract.assignment_id;

  IF p_signature_date IS NOT NULL THEN
    v_pending := public.pending_contract_formalization(
      v_contract.organization_entity_id,
      v_position_id,
      p_signature_date,
      p_signature_place,
      p_payment_method_id,
      p_representative_assignment_id
    );
    v_blocking := ARRAY(SELECT jsonb_array_elements_text(v_pending->'blocking'));
    IF array_length(v_blocking, 1) > 0 THEN
      RAISE EXCEPTION 'No se puede formalizar el contrato. Datos pendientes: %',
        array_to_string(v_blocking, ' · ');
    END IF;

    v_struct := public.validate_position_contract_readiness(v_position_id);
    v_person := public.validate_worker_contract_readiness(v_contract.worker_id);
    v_all_missing := COALESCE(v_struct->'missing', '[]'::jsonb) || COALESCE(v_person->'missing', '[]'::jsonb);
    IF jsonb_array_length(v_all_missing) > 0 THEN
      RAISE EXCEPTION '%', public.format_contract_readiness_message(
        v_all_missing, 'No se puede formalizar el contrato.');
    END IF;

    UPDATE public.employment_contracts SET
      signature_date = p_signature_date,
      signature_place = btrim(p_signature_place),
      payment_method_id = p_payment_method_id,
      payment_schedule_text = nullif(btrim(coalesce(p_payment_schedule_text, '')), ''),
      conditions_captured_at = now(),
      updated_at = now()
    WHERE id = p_contract_id;
  ELSIF p_payment_schedule_text IS NOT NULL THEN
    UPDATE public.employment_contracts SET
      payment_schedule_text = nullif(btrim(p_payment_schedule_text), ''),
      updated_at = now()
    WHERE id = p_contract_id;
  END IF;

  IF v_contract.salary_amount IS NULL THEN
    PERFORM public.capture_contract_salary_snapshot(p_contract_id);
    SELECT * INTO v_contract FROM public.employment_contracts WHERE id = p_contract_id;
  END IF;

  IF p_compensation_components IS NOT NULL THEN
    IF jsonb_typeof(p_compensation_components) <> 'array' THEN
      RAISE EXCEPTION 'Los conceptos retributivos deben enviarse como una lista';
    END IF;
    DELETE FROM public.employment_contract_compensation_components
    WHERE employment_contract_id = p_contract_id;

    FOR v_item IN
      SELECT value, ordinality
      FROM jsonb_array_elements(p_compensation_components) WITH ORDINALITY
    LOOP
      v_type := upper(btrim(coalesce(v_item.value->>'component_type', '')));
      v_desc := btrim(coalesce(v_item.value->>'description', ''));
      IF v_type NOT IN ('ADDITIONAL_PAYMENT', 'ABNORMAL_CONDITIONS', 'OTHER') THEN
        RAISE EXCEPTION 'El tipo del concepto retributivo no es válido';
      END IF;
      IF v_desc = '' THEN
        RAISE EXCEPTION 'Cada concepto retributivo necesita una descripción';
      END IF;
      BEGIN
        v_amount := (v_item.value->>'amount')::numeric;
      EXCEPTION WHEN others THEN
        RAISE EXCEPTION 'El importe del concepto «%» no es un número válido', v_desc;
      END;
      IF v_amount IS NULL
         OR v_amount <> v_amount
         OR v_amount = 'Infinity'::numeric
         OR v_amount = '-Infinity'::numeric THEN
        RAISE EXCEPTION 'El importe del concepto «%» no es un número válido', v_desc;
      END IF;
      IF v_amount < 0 THEN
        RAISE EXCEPTION 'El importe del concepto «%» no puede ser negativo', v_desc;
      END IF;
      INSERT INTO public.employment_contract_compensation_components (
        employment_contract_id, component_type, description, amount, display_order
      ) VALUES (
        p_contract_id, v_type, v_desc, round(v_amount, 2), v_item.ordinality
      );
      v_count := v_count + 1;
    END LOOP;
  END IF;

  SELECT COALESCE(sum(amount), 0) INTO v_components
  FROM public.employment_contract_compensation_components
  WHERE employment_contract_id = p_contract_id;

  v_total := CASE
    WHEN v_contract.salary_amount IS NOT NULL
      THEN round(v_contract.salary_amount + v_components, 2)
    ELSE NULL
  END;

  UPDATE public.employment_contracts SET
    total_compensation_snapshot = v_total,
    updated_at = now()
  WHERE id = p_contract_id;

  PERFORM public.capture_contract_structure_snapshot(p_contract_id, p_signature_date);

  RETURN jsonb_build_object(
    'status', 'APPLIED',
    'contract_id', p_contract_id,
    'formalized', p_signature_date IS NOT NULL,
    'signature_date', p_signature_date,
    'salary_amount', v_contract.salary_amount,
    'components', v_count,
    'components_total', v_components,
    'total_compensation_snapshot', v_total
  );
END $$;

-- 4. Actualización de validate_hiring_readiness para soportar Alternativa 2 en Cuadros (sin exigir contratos, firma, datos contractuales de entidad ni escala salarial)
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
      v_is_cuadro := COALESCE(v_job.is_cuadro, false)
        OR upper(btrim(COALESCE(v_oc.code, ''))) IN ('CUADRO', 'CUADRO_DIRECTIVO');

      IF v_is_cuadro THEN
        -- Alternativa 2: Para cuadros se valida únicamente que el puesto exista y esté activo
        IF NOT COALESCE(v_pos.is_active, true) THEN
          v_missing := v_missing || jsonb_build_object('code','position.active','label','Puesto activo','source','position','sourceId',p_position_id,'section','Puesto');
        END IF;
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

-- 5. Actualización de hire_candidate para soportar Cuadros (sin contrato ni firma), Especialista Principal (Resolución) y contratos estándar,
--    preservando vínculo con candidato (worker_id), código TRB-XXXXXX, licencias, documentos (cd.original_file_name) y movimiento de nómina ALTA.
DROP FUNCTION IF EXISTS public.hire_candidate(
  uuid, uuid, text, uuid, text, text, text, uuid, text, text, uuid, jsonb, text, text
);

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
  v_entity public.organization_entities%ROWTYPE;
  v_job public.organization_jobs%ROWTYPE;
  v_oc public.occupational_categories%ROWTYPE;
  v_contract_type public.employment_contract_types%ROWTYPE;
  v_existing_worker public.workers%ROWTYPE;
  v_is_principal boolean := false;
  v_is_cuadro boolean := false;
  v_is_reincorporation boolean := false;
  v_worker_id uuid;
  v_code text;
  v_i int;
  v_assignment_id uuid;
  v_contract_id uuid := NULL;
  v_resolution_id uuid := NULL;
  v_res jsonb;
  v_conditions jsonb;
  v_active_count integer;
  v_contract_start date;
  v_last_end date;
  v_readiness jsonb;
  v_msg text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  IF p_hire_date IS NULL THEN
    RAISE EXCEPTION 'La fecha de incorporación es obligatoria';
  END IF;

  SELECT * INTO v_candidate FROM public.candidates WHERE id = p_candidate_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Candidato no encontrado';
  END IF;

  SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Puesto no encontrado';
  END IF;

  IF NOT COALESCE(v_pos.is_active, true) THEN
    RAISE EXCEPTION 'El puesto seleccionado no está activo';
  END IF;

  SELECT * INTO v_entity FROM public.organization_entities WHERE id = v_pos.organization_entity_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La entidad del puesto no existe o no está activa';
  END IF;

  IF v_candidate.company_client_id IS DISTINCT FROM v_entity.company_client_id THEN
    RAISE EXCEPTION 'El candidato no pertenece al cliente del puesto seleccionado';
  END IF;

  IF NOT (
    public.can_access_entity(v_pos.organization_entity_id, 'hiring.manage')
    OR public.can_access_entity(v_pos.organization_entity_id, 'workers.manage')
  ) THEN
    RAISE EXCEPTION 'Permiso denegado para contratar en esta entidad';
  END IF;

  IF coalesce(btrim(v_candidate.first_name), '') = ''
     OR coalesce(btrim(v_candidate.first_surname), '') = ''
     OR coalesce(btrim(v_candidate.identification), '') = '' THEN
    RAISE EXCEPTION 'Nombre, primer apellido y carné de identidad del candidato son obligatorios';
  END IF;

  SELECT * INTO v_job FROM public.organization_jobs WHERE id = v_pos.job_id;
  IF FOUND AND v_job.occupational_category_id IS NOT NULL THEN
    SELECT * INTO v_oc FROM public.occupational_categories WHERE id = v_job.occupational_category_id;
  END IF;
  v_is_principal := COALESCE(v_job.is_principal_specialist, false);
  v_is_cuadro := COALESCE(v_job.is_cuadro, false)
    OR upper(btrim(COALESCE(v_oc.code, ''))) IN ('CUADRO', 'CUADRO_DIRECTIVO');

  -- Vacantes vigentes hoy
  SELECT COUNT(*) INTO v_active_count
  FROM public.worker_position_assignments a
  JOIN public.workers w ON w.id = a.worker_id
  WHERE a.position_id = p_position_id
    AND a.is_current = true
    AND a.start_date <= public.cuba_current_date()
    AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
    AND w.employment_status = 'active'
    AND w.company_client_id = v_entity.company_client_id;

  IF v_active_count >= v_pos.authorized_quantity THEN
    RAISE EXCEPTION 'El puesto seleccionado no tiene vacantes disponibles';
  END IF;

  -- Reincorporación vs Nuevo Trabajador (por worker_id vinculado o por CI en el cliente)
  IF v_candidate.worker_id IS NOT NULL THEN
    SELECT * INTO v_existing_worker
    FROM public.workers w
    WHERE w.id = v_candidate.worker_id
    FOR UPDATE;
  END IF;

  IF v_existing_worker.id IS NULL AND nullif(btrim(coalesce(v_candidate.identification, '')), '') IS NOT NULL THEN
    SELECT * INTO v_existing_worker
    FROM public.workers w
    WHERE w.company_client_id = v_entity.company_client_id
      AND btrim(w.identification) = btrim(v_candidate.identification)
    ORDER BY CASE WHEN w.employment_status = 'active' THEN 0 ELSE 1 END, w.created_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_existing_worker.id IS NOT NULL THEN
    IF v_existing_worker.employment_status = 'active' THEN
      RAISE EXCEPTION 'Este candidato ya es un trabajador activo';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.worker_position_assignments a
      WHERE a.worker_id = v_existing_worker.id
        AND a.is_current = true
        AND a.start_date <= public.cuba_current_date()
        AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
    ) THEN
      RAISE EXCEPTION 'El trabajador ya tiene un puesto actual asignado';
    END IF;

    SELECT max(a.end_date) INTO v_last_end
    FROM public.worker_position_assignments a
    WHERE a.worker_id = v_existing_worker.id;

    IF v_last_end IS NOT NULL AND p_hire_date <= v_last_end THEN
      RAISE EXCEPTION 'La fecha de reincorporación debe ser posterior al fin del período laboral anterior (%)',
        to_char(v_last_end, 'DD/MM/YYYY');
    END IF;
  END IF;

  -- Validación previa según modalidad: Especialista Principal (Resolución), Cuadro (sin contrato/firma) o Contrato estándar
  IF v_is_principal THEN
    v_readiness := public.validate_resolution_readiness(
      p_candidate_id,
      v_existing_worker.id,
      p_position_id,
      COALESCE(p_resolution_date, p_hire_date),
      p_representative_assignment_id
    );
    IF NOT (v_readiness->>'ready')::boolean THEN
      v_msg := public.format_contract_readiness_message(v_readiness->'missing', 'No se puede completar la Resolución.');
      RAISE EXCEPTION '%', COALESCE(v_msg, 'No se puede completar la Resolución: faltan datos obligatorios.');
    END IF;
  ELSIF NOT v_is_cuadro THEN
    IF p_contract_type_id IS NULL THEN
      RAISE EXCEPTION 'El tipo de contrato es obligatorio';
    END IF;

    SELECT * INTO v_contract_type
    FROM public.employment_contract_types
    WHERE id = p_contract_type_id AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'El tipo de contrato seleccionado no es válido';
    END IF;

    v_contract_start := COALESCE(p_contract_start_date, p_hire_date);
    IF v_contract_start IS NULL THEN
      RAISE EXCEPTION 'La fecha de inicio del contrato es obligatoria';
    END IF;
    IF v_contract_type.code = 'DETERMINADO' AND p_contract_end_date IS NULL THEN
      RAISE EXCEPTION 'El contrato por tiempo determinado requiere una fecha de fin';
    END IF;
    IF p_contract_end_date IS NOT NULL AND p_contract_end_date <= v_contract_start THEN
      RAISE EXCEPTION 'La fecha de fin del contrato debe ser posterior a su inicio';
    END IF;

    v_readiness := public.validate_hiring_readiness(
      p_candidate_id,
      v_existing_worker.id,
      p_position_id,
      p_signature_date,
      p_contract_type_id,
      p_signature_place,
      p_payment_method_id,
      p_representative_assignment_id,
      v_contract_start,
      p_contract_end_date
    );
    IF NOT (v_readiness->>'ready')::boolean THEN
      v_msg := public.format_contract_readiness_message(v_readiness->'missing');
      RAISE EXCEPTION '%', COALESCE(v_msg, 'No se puede realizar la contratación: faltan datos obligatorios.');
    END IF;
  END IF;

  -- Crear o reactivar trabajador
  IF v_existing_worker.id IS NOT NULL THEN
    v_worker_id := v_existing_worker.id;
    v_is_reincorporation := true;

    UPDATE public.workers
    SET employment_status = 'active',
        organization_entity_id = v_pos.organization_entity_id,
        has_masters_degree = COALESCE(has_masters_degree, false) OR COALESCE(v_candidate.has_masters_degree, false),
        has_doctorate_degree = COALESCE(has_doctorate_degree, false) OR COALESCE(v_candidate.has_doctorate_degree, false),
        updated_at = now()
    WHERE id = v_worker_id;

    UPDATE public.employment_contracts
    SET is_current = false,
        updated_at = now()
    WHERE worker_id = v_worker_id AND is_current = true;
  ELSE
    v_worker_id := NULL;
    FOR v_i IN 1..5 LOOP
      v_code := 'TRB-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
      BEGIN
        INSERT INTO public.workers (
          company_client_id, organization_entity_id, code,
          first_name, first_surname, second_surname,
          identification, birth_date, gender_id, marital_status_id,
          education_level_id, specialty, skin_color_id,
          has_masters_degree, has_doctorate_degree,
          profession_or_trade, address, province,
          municipality, phone, email,
          hire_date, employment_status, origin
        ) VALUES (
          v_entity.company_client_id, v_pos.organization_entity_id, v_code,
          v_candidate.first_name, v_candidate.first_surname, v_candidate.second_surname,
          v_candidate.identification, v_candidate.birth_date, v_candidate.gender_id, v_candidate.marital_status_id,
          v_candidate.education_level_id, v_candidate.specialty, v_candidate.skin_color_id,
          COALESCE(v_candidate.has_masters_degree, false), COALESCE(v_candidate.has_doctorate_degree, false),
          v_candidate.profession_or_trade, v_candidate.address, v_candidate.province,
          v_candidate.municipality, v_candidate.phone, v_candidate.email,
          p_hire_date, 'active', 'HIRING'
        )
        RETURNING id INTO v_worker_id;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        IF SQLERRM LIKE '%workers_tenant_code_unique%' THEN
          v_worker_id := NULL;
        ELSE
          RAISE;
        END IF;
      END;
    END LOOP;

    IF v_worker_id IS NULL THEN
      RAISE EXCEPTION 'No se pudo generar un código único de trabajador. Inténtalo de nuevo.';
    END IF;
  END IF;

  -- Sincronizar licencias de conducción (alta nueva y reincorporación desde candidato)
  INSERT INTO public.worker_driving_license_categories (worker_id, driving_license_category_id)
  SELECT v_worker_id, cdl.driving_license_category_id
  FROM public.candidate_driving_license_categories cdl
  WHERE cdl.candidate_id = p_candidate_id
  ON CONFLICT (worker_id, driving_license_category_id) DO NOTHING;

  -- Asignación de puesto
  INSERT INTO public.worker_position_assignments (
    worker_id, position_id, start_date, end_date, is_current
  ) VALUES (
    v_worker_id, p_position_id, p_hire_date, NULL, true
  )
  RETURNING id INTO v_assignment_id;

  -- Documento / Contrato según modalidad
  IF v_is_principal THEN
    v_res := public.create_worker_resolution(
      v_worker_id,
      v_assignment_id,
      p_position_id,
      COALESCE(p_resolution_date, p_hire_date),
      p_representative_assignment_id,
      NULL,
      CASE WHEN v_is_reincorporation THEN 'MOVEMENT' ELSE 'HIRE' END
    );
    v_resolution_id := (v_res->>'resolution_id')::uuid;
  ELSIF NOT v_is_cuadro AND p_contract_type_id IS NOT NULL THEN
    INSERT INTO public.employment_contracts (
      company_client_id, organization_entity_id, worker_id, assignment_id, contract_type_id,
      start_date, end_date, is_current
    ) VALUES (
      v_entity.company_client_id, v_pos.organization_entity_id, v_worker_id, v_assignment_id, p_contract_type_id,
      v_contract_start, p_contract_end_date, true
    )
    RETURNING id INTO v_contract_id;

    PERFORM public.capture_contract_salary_snapshot(
      v_contract_id,
      CASE WHEN v_is_reincorporation THEN 'REINCORPORATION' ELSE 'INITIAL_CONTRACT' END,
      v_contract_start,
      p_notes
    );
    PERFORM public.capture_contract_party_snapshot(
      v_contract_id,
      p_representative_assignment_id,
      COALESCE(p_signature_date, v_contract_start, public.cuba_current_date())
    );
    v_conditions := public.apply_contract_conditions(
      v_contract_id,
      p_signature_date,
      p_signature_place,
      p_payment_method_id,
      p_compensation_components,
      p_representative_assignment_id,
      nullif(btrim(coalesce(p_payment_schedule_text, '')), '')
    );
  END IF;

  -- Bitácora laboral
  INSERT INTO public.worker_employment_movements (
    worker_id, movement_type, previous_assignment_id, new_assignment_id,
    previous_contract_id, new_contract_id, effective_date, reason, notes, created_by
  ) VALUES (
    v_worker_id,
    CASE WHEN v_is_reincorporation THEN 'REINCORPORACION' ELSE 'ALTA' END,
    NULL,
    v_assignment_id,
    NULL,
    v_contract_id,
    p_hire_date,
    COALESCE(v_contract_type.name, v_job.name, v_pos.name, 'Contratación inicial'),
    nullif(btrim(coalesce(p_notes, '')), ''),
    auth.uid()
  );

  -- Movimiento de nómina ALTA
  PERFORM public.create_payroll_movement(
    v_worker_id,
    'ALTA',
    p_hire_date,
    p_position_id,
    NULL,
    v_assignment_id,
    v_assignment_id,
    NULL,
    NULL,
    NULL,
    NULL,
    'Movimiento de nómina de alta en plantilla'
  );

  -- Transferir documentos de candidato si existen (usa cd.original_file_name)
  INSERT INTO public.worker_documents (
    organization_entity_id, worker_id, document_type_id, file_name, storage_path, mime_type, file_size, description, source, uploaded_by
  )
  SELECT
    v_pos.organization_entity_id, v_worker_id, cd.document_type_id, cd.original_file_name, cd.storage_path, cd.mime_type, cd.file_size, cd.description, 'TRANSFERRED_FROM_CANDIDATE', cd.uploaded_by
  FROM public.candidate_documents cd
  WHERE cd.candidate_id = p_candidate_id
    AND NOT EXISTS (
      SELECT 1 FROM public.worker_documents wd
      WHERE wd.worker_id = v_worker_id AND wd.document_type_id = cd.document_type_id
    );

  -- Vincular el candidato al trabajador creado/reincorporado (sin eliminar su ficha histórica)
  UPDATE public.candidates
  SET worker_id = v_worker_id,
      organization_entity_id = v_pos.organization_entity_id,
      updated_at = now()
  WHERE id = p_candidate_id;

  RETURN jsonb_build_object(
    'worker_id', v_worker_id,
    'assignment_id', v_assignment_id,
    'contract_id', v_contract_id,
    'resolution_id', v_resolution_id,
    'is_cuadro', v_is_cuadro,
    'is_principal_specialist', v_is_principal,
    'total_compensation_snapshot', CASE WHEN v_conditions IS NOT NULL THEN v_conditions->'total_compensation_snapshot' ELSE NULL END
  );
END;
$$;

-- 6. Actualización de reincorporate_worker para soportar Cuadros sin exigir contrato ni firma (y registrar movimiento de nómina ALTA)
CREATE OR REPLACE FUNCTION public.reincorporate_worker(
  p_worker_id uuid,
  p_new_position_id uuid,
  p_reincorporation_date date,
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
  v_worker public.workers%ROWTYPE;
  v_position public.organization_positions%ROWTYPE;
  v_job public.organization_jobs%ROWTYPE;
  v_oc public.occupational_categories%ROWTYPE;
  v_is_principal boolean := false;
  v_is_cuadro boolean := false;
  v_resolution_id uuid := NULL;
  v_res jsonb;
  v_contract_type public.employment_contract_types%ROWTYPE;
  v_occupied integer;
  v_new_assignment_id uuid;
  v_contract_id uuid;
  v_contract_start date;
  v_last_end date;
  v_conditions jsonb;
  v_readiness jsonb;
  v_msg text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF p_reincorporation_date IS NULL THEN
    RAISE EXCEPTION 'La fecha de reincorporación es obligatoria';
  END IF;
  IF p_new_position_id IS NULL THEN
    RAISE EXCEPTION 'El puesto es obligatorio';
  END IF;

  SELECT * INTO v_worker FROM public.workers WHERE id = p_worker_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trabajador no encontrado';
  END IF;
  IF NOT public.can_access_entity(v_worker.organization_entity_id, 'workers.manage') THEN
    RAISE EXCEPTION 'No tiene permiso para gestionar trabajadores de esta entidad';
  END IF;
  IF v_worker.employment_status = 'active' THEN
    RAISE EXCEPTION 'El trabajador ya está activo';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.worker_position_assignments
    WHERE worker_id = p_worker_id
      AND is_current = true
      AND start_date <= public.cuba_current_date()
      AND (end_date IS NULL OR end_date >= public.cuba_current_date())
  ) THEN
    RAISE EXCEPTION 'El trabajador ya tiene un puesto actual asignado';
  END IF;

  SELECT * INTO v_position FROM public.organization_positions WHERE id = p_new_position_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El puesto seleccionado no existe';
  END IF;
  IF v_position.organization_entity_id <> v_worker.organization_entity_id THEN
    RAISE EXCEPTION 'El puesto seleccionado no pertenece a la entidad del trabajador';
  END IF;
  IF NOT v_position.is_active THEN
    RAISE EXCEPTION 'El puesto seleccionado no está activo';
  END IF;

  SELECT * INTO v_job FROM public.organization_jobs WHERE id = v_position.job_id;
  IF FOUND AND v_job.occupational_category_id IS NOT NULL THEN
    SELECT * INTO v_oc FROM public.occupational_categories WHERE id = v_job.occupational_category_id;
  END IF;
  v_is_principal := COALESCE(v_job.is_principal_specialist, false);
  v_is_cuadro := COALESCE(v_job.is_cuadro, false)
    OR upper(btrim(COALESCE(v_oc.code, ''))) IN ('CUADRO', 'CUADRO_DIRECTIVO');

  SELECT max(end_date) INTO v_last_end
  FROM public.worker_position_assignments
  WHERE worker_id = p_worker_id;
  IF v_last_end IS NOT NULL AND p_reincorporation_date <= v_last_end THEN
    RAISE EXCEPTION 'La fecha de reincorporación debe ser posterior al fin del período laboral anterior (%)',
      to_char(v_last_end, 'DD/MM/YYYY');
  END IF;

  SELECT COUNT(*) INTO v_occupied
  FROM public.worker_position_assignments a
  JOIN public.workers w ON w.id = a.worker_id
  WHERE a.position_id = p_new_position_id
    AND a.is_current = true
    AND a.start_date <= public.cuba_current_date()
    AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
    AND w.employment_status = 'active';
  IF v_occupied >= v_position.authorized_quantity THEN
    RAISE EXCEPTION 'El puesto seleccionado ya no tiene vacantes disponibles';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.workers w
    WHERE w.company_client_id = v_worker.company_client_id
      AND w.identification = v_worker.identification
      AND w.employment_status = 'active'
      AND w.id <> p_worker_id
  ) THEN
    RAISE EXCEPTION 'Ya existe otro trabajador activo con ese carné de identidad en este workspace';
  END IF;

  IF v_is_principal THEN
    v_readiness := public.validate_resolution_readiness(
      NULL, p_worker_id, p_new_position_id,
      coalesce(p_resolution_date, p_reincorporation_date),
      p_representative_assignment_id
    );
    IF NOT (v_readiness->>'ready')::boolean THEN
      v_msg := public.format_contract_readiness_message(v_readiness->'missing', 'No se puede completar la Resolución.');
      RAISE EXCEPTION '%', COALESCE(v_msg, 'No se puede completar la Resolución: faltan datos obligatorios.');
    END IF;

    UPDATE public.workers
    SET employment_status = 'active', updated_at = now()
    WHERE id = p_worker_id;

    UPDATE public.employment_contracts
    SET is_current = false, updated_at = now()
    WHERE worker_id = p_worker_id AND is_current = true;

    INSERT INTO public.worker_position_assignments (worker_id, position_id, start_date, end_date, is_current)
    VALUES (p_worker_id, p_new_position_id, p_reincorporation_date, NULL, true)
    RETURNING id INTO v_new_assignment_id;

    INSERT INTO public.worker_employment_movements (
      worker_id, movement_type, previous_assignment_id, new_assignment_id,
      effective_date, reason, notes, created_by
    ) VALUES (
      p_worker_id, 'REINCORPORACION', NULL, v_new_assignment_id,
      p_reincorporation_date, v_job.name, nullif(btrim(coalesce(p_notes, '')), ''), auth.uid()
    );

    v_res := public.create_worker_resolution(
      p_worker_id, v_new_assignment_id, p_new_position_id,
      coalesce(p_resolution_date, p_reincorporation_date),
      p_representative_assignment_id, NULL, 'MOVEMENT'
    );
    v_resolution_id := (v_res->>'resolution_id')::uuid;

    RETURN jsonb_build_object(
      'worker_id', p_worker_id,
      'assignment_id', v_new_assignment_id,
      'contract_id', NULL,
      'effective_date', p_reincorporation_date,
      'is_principal_specialist', true,
      'is_cuadro', false,
      'resolution_id', v_resolution_id
    );
  END IF;

  IF v_is_cuadro THEN
    UPDATE public.workers
    SET employment_status = 'active', updated_at = now()
    WHERE id = p_worker_id;

    UPDATE public.employment_contracts
    SET is_current = false, updated_at = now()
    WHERE worker_id = p_worker_id AND is_current = true;

    INSERT INTO public.worker_position_assignments (worker_id, position_id, start_date, end_date, is_current)
    VALUES (p_worker_id, p_new_position_id, p_reincorporation_date, NULL, true)
    RETURNING id INTO v_new_assignment_id;

    INSERT INTO public.worker_employment_movements (
      worker_id, movement_type, previous_assignment_id, new_assignment_id,
      effective_date, reason, notes, created_by
    ) VALUES (
      p_worker_id, 'REINCORPORACION', NULL, v_new_assignment_id,
      p_reincorporation_date, COALESCE(v_job.name, v_position.name, 'Reincorporación de Cuadro'),
      nullif(btrim(coalesce(p_notes, '')), ''), auth.uid()
    );

    PERFORM public.create_payroll_movement(
      p_worker_id,
      'ALTA',
      p_reincorporation_date,
      p_new_position_id,
      NULL,
      v_new_assignment_id,
      v_new_assignment_id,
      NULL,
      NULL,
      NULL,
      NULL,
      'Movimiento de nómina de alta por reincorporación'
    );

    RETURN jsonb_build_object(
      'worker_id', p_worker_id,
      'assignment_id', v_new_assignment_id,
      'contract_id', NULL,
      'effective_date', p_reincorporation_date,
      'is_principal_specialist', false,
      'is_cuadro', true,
      'resolution_id', NULL
    );
  END IF;

  IF p_contract_type_id IS NULL THEN
    RAISE EXCEPTION 'El tipo de contrato es obligatorio';
  END IF;
  SELECT * INTO v_contract_type FROM public.employment_contract_types
  WHERE id = p_contract_type_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El tipo de contrato seleccionado no es válido';
  END IF;

  v_contract_start := coalesce(p_contract_start_date, p_reincorporation_date);
  IF v_contract_start IS NULL THEN
    RAISE EXCEPTION 'La fecha de inicio del contrato es obligatoria';
  END IF;
  IF v_contract_type.code = 'DETERMINADO' AND p_contract_end_date IS NULL THEN
    RAISE EXCEPTION 'El contrato por tiempo determinado requiere una fecha de fin';
  END IF;
  IF p_contract_end_date IS NOT NULL AND p_contract_end_date <= v_contract_start THEN
    RAISE EXCEPTION 'La fecha de fin del contrato debe ser posterior a su inicio';
  END IF;

  v_readiness := public.validate_hiring_readiness(
    NULL, p_worker_id, p_new_position_id, p_signature_date, p_contract_type_id,
    p_signature_place, p_payment_method_id, p_representative_assignment_id,
    v_contract_start, p_contract_end_date
  );
  IF NOT (v_readiness->>'ready')::boolean THEN
    v_msg := public.format_contract_readiness_message(v_readiness->'missing');
    RAISE EXCEPTION '%', COALESCE(v_msg, 'No se puede reincorporar: faltan datos obligatorios.');
  END IF;

  UPDATE public.workers
  SET employment_status = 'active', updated_at = now()
  WHERE id = p_worker_id;

  UPDATE public.employment_contracts
  SET is_current = false, updated_at = now()
  WHERE worker_id = p_worker_id AND is_current = true;

  INSERT INTO public.worker_position_assignments (worker_id, position_id, start_date, end_date, is_current)
  VALUES (p_worker_id, p_new_position_id, p_reincorporation_date, NULL, true)
  RETURNING id INTO v_new_assignment_id;

  INSERT INTO public.employment_contracts (
    company_client_id, organization_entity_id, worker_id, assignment_id, contract_type_id,
    start_date, end_date, is_current
  ) VALUES (
    v_worker.company_client_id, v_worker.organization_entity_id, p_worker_id, v_new_assignment_id,
    p_contract_type_id, v_contract_start, p_contract_end_date, true
  ) RETURNING id INTO v_contract_id;

  PERFORM public.capture_contract_salary_snapshot(v_contract_id, 'REINCORPORATION', v_contract_start, p_notes);
  PERFORM public.capture_contract_party_snapshot(
    v_contract_id, p_representative_assignment_id, coalesce(p_signature_date, v_contract_start)
  );
  v_conditions := public.apply_contract_conditions(
    v_contract_id, p_signature_date, p_signature_place, p_payment_method_id,
    p_compensation_components, p_representative_assignment_id,
    nullif(btrim(coalesce(p_payment_schedule_text, '')), '')
  );

  INSERT INTO public.worker_employment_movements (
    worker_id, movement_type, previous_assignment_id, new_assignment_id,
    effective_date, reason, notes, created_by
  ) VALUES (
    p_worker_id, 'REINCORPORACION', NULL, v_new_assignment_id,
    p_reincorporation_date, v_contract_type.name,
    nullif(btrim(coalesce(p_notes, '')), ''), auth.uid()
  );

  RETURN jsonb_build_object(
    'worker_id', p_worker_id,
    'assignment_id', v_new_assignment_id,
    'contract_id', v_contract_id,
    'effective_date', p_reincorporation_date,
    'is_principal_specialist', false,
    'is_cuadro', false,
    'total_compensation_snapshot', v_conditions->'total_compensation_snapshot'
  );
END;
$$;

-- 7. Actualización de create_worker_with_position para soportar alta directa de Cuadros en Plantilla (sin contrato ni firma)
CREATE OR REPLACE FUNCTION public.create_worker_with_position(
  p_entity_id uuid,
  p_worker jsonb,
  p_position_id uuid,
  p_hire_date date DEFAULT cuba_current_date(),
  p_contract_type_id uuid DEFAULT NULL::uuid,
  p_contract_start_date date DEFAULT NULL::date,
  p_contract_end_date date DEFAULT NULL::date,
  p_representative_assignment_id uuid DEFAULT NULL::uuid,
  p_driving_license_category_ids text[] DEFAULT NULL::text[],
  p_signature_date date DEFAULT NULL::date,
  p_signature_place text DEFAULT NULL::text,
  p_payment_method_id uuid DEFAULT NULL::uuid,
  p_compensation_components jsonb DEFAULT NULL::jsonb,
  p_payment_schedule_text text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_tenant_id uuid;
  v_position public.organization_positions%ROWTYPE;
  v_job public.organization_jobs%ROWTYPE;
  v_oc public.occupational_categories%ROWTYPE;
  v_is_cuadro boolean := false;
  v_worker_id uuid;
  v_assignment_id uuid;
  v_contract_id uuid;
  v_contract_type public.employment_contract_types%ROWTYPE;
  v_code text;
  v_i int;
  v_occupied int;
  v_hire_date date := COALESCE(p_hire_date, public.cuba_current_date());
  v_contract_start date;
  v_licenses integer := 0;
  v_conditions jsonb;
  v_poscard jsonb;
  v_person_missing jsonb := '[]'::jsonb;
  v_all_missing jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF NOT public.can_access_entity(p_entity_id, 'workers.manage') THEN
    RAISE EXCEPTION 'No tiene permiso para gestionar trabajadores de esta entidad';
  END IF;

  SELECT company_client_id INTO v_tenant_id FROM public.organization_entities
  WHERE id = p_entity_id AND is_active = true;
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'La entidad no existe o no está activa';
  END IF;

  IF coalesce(btrim(p_worker->>'first_name'), '') = ''
     OR coalesce(btrim(p_worker->>'first_surname'), '') = ''
     OR coalesce(btrim(p_worker->>'identification'), '') = '' THEN
    RAISE EXCEPTION 'Nombre, primer apellido y carné de identidad son obligatorios';
  END IF;
  IF nullif(btrim(coalesce(p_worker->>'birth_date', '')), '') IS NULL THEN
    v_person_missing := v_person_missing || jsonb_build_object('code','worker.birth_date','label','Fecha de nacimiento','source','worker','sourceId',NULL,'section','Trabajador');
  END IF;
  IF nullif(btrim(coalesce(p_worker->>'profession_or_trade', '')), '') IS NULL THEN
    v_person_missing := v_person_missing || jsonb_build_object('code','worker.profession','label','Profesión u oficio','source','worker','sourceId',NULL,'section','Trabajador');
  END IF;
  IF nullif(btrim(coalesce(p_worker->>'address', '')), '') IS NULL THEN
    v_person_missing := v_person_missing || jsonb_build_object('code','worker.address','label','Dirección particular','source','worker','sourceId',NULL,'section','Trabajador');
  END IF;
  IF nullif(btrim(coalesce(p_worker->>'province', '')), '') IS NULL THEN
    v_person_missing := v_person_missing || jsonb_build_object('code','worker.province','label','Provincia','source','worker','sourceId',NULL,'section','Trabajador');
  END IF;
  IF nullif(btrim(coalesce(p_worker->>'municipality', '')), '') IS NULL THEN
    v_person_missing := v_person_missing || jsonb_build_object('code','worker.municipality','label','Municipio','source','worker','sourceId',NULL,'section','Trabajador');
  END IF;
  IF v_hire_date IS NULL THEN
    RAISE EXCEPTION 'La fecha de incorporación es obligatoria';
  END IF;

  SELECT * INTO v_position FROM public.organization_positions
  WHERE id = p_position_id AND organization_entity_id = p_entity_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El puesto seleccionado no es válido o no está activo en esta entidad';
  END IF;

  SELECT * INTO v_job FROM public.organization_jobs WHERE id = v_position.job_id;
  IF FOUND AND v_job.occupational_category_id IS NOT NULL THEN
    SELECT * INTO v_oc FROM public.occupational_categories WHERE id = v_job.occupational_category_id;
  END IF;
  v_is_cuadro := COALESCE(v_job.is_cuadro, false)
    OR upper(btrim(COALESCE(v_oc.code, ''))) IN ('CUADRO', 'CUADRO_DIRECTIVO');

  IF v_is_cuadro THEN
    v_all_missing := v_person_missing;
  ELSE
    v_poscard := public.validate_position_contract_readiness(p_position_id);
    v_all_missing := COALESCE(v_poscard->'missing', '[]'::jsonb) || v_person_missing;
  END IF;

  IF jsonb_array_length(v_all_missing) > 0 THEN
    RAISE EXCEPTION '%', public.format_contract_readiness_message(
      v_all_missing,
      CASE WHEN v_is_cuadro
        THEN 'No se puede crear el trabajador: faltan datos obligatorios.'
        ELSE 'No se puede crear el trabajador: faltan datos contractuales obligatorios.'
      END
    );
  END IF;

  SELECT COUNT(*) INTO v_occupied FROM public.worker_position_assignments a
  JOIN public.workers w ON w.id = a.worker_id
  WHERE a.position_id = p_position_id
    AND a.is_current = true
    AND a.start_date <= public.cuba_current_date()
    AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
    AND w.employment_status = 'active'
    AND w.company_client_id = v_tenant_id;
  IF v_occupied >= v_position.authorized_quantity THEN
    RAISE EXCEPTION 'No quedan vacantes disponibles para este puesto (capacidad alcanzada: %)', v_position.authorized_quantity;
  END IF;

  IF NOT v_is_cuadro AND p_contract_type_id IS NOT NULL THEN
    SELECT * INTO v_contract_type FROM public.employment_contract_types
    WHERE id = p_contract_type_id AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'El tipo de contrato seleccionado no es válido';
    END IF;
    v_contract_start := coalesce(p_contract_start_date, v_hire_date, public.cuba_current_date());
    IF v_contract_start IS NULL THEN
      RAISE EXCEPTION 'La fecha de inicio del contrato es obligatoria';
    END IF;
    IF v_contract_type.code = 'DETERMINADO' AND p_contract_end_date IS NULL THEN
      RAISE EXCEPTION 'El contrato por tiempo determinado requiere una fecha de fin';
    END IF;
    IF p_contract_end_date IS NOT NULL AND p_contract_end_date <= v_contract_start THEN
      RAISE EXCEPTION 'La fecha de fin del contrato debe ser posterior a su inicio';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.workers w
    WHERE w.company_client_id = v_tenant_id
      AND w.identification = btrim(p_worker->>'identification')
      AND w.employment_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Ya existe un trabajador activo con ese carné de identidad en este workspace';
  END IF;

  v_worker_id := NULL;
  FOR v_i IN 1..5 LOOP
    v_code := 'TRB-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    BEGIN
      INSERT INTO public.workers (
        company_client_id, organization_entity_id, code,
        first_name, first_surname, second_surname, identification, birth_date,
        gender_id, marital_status_id, education_level_id, specialty, skin_color_id,
        has_masters_degree, has_doctorate_degree,
        profession_or_trade,
        address, province, municipality, phone, email,
        hire_date, employment_status
      ) VALUES (
        v_tenant_id, p_entity_id, v_code,
        btrim(p_worker->>'first_name'), btrim(p_worker->>'first_surname'),
        nullif(btrim(p_worker->>'second_surname'), ''),
        btrim(p_worker->>'identification'),
        nullif(p_worker->>'birth_date', '')::date,
        nullif(p_worker->>'gender_id', ''),
        nullif(p_worker->>'marital_status_id', ''),
        nullif(p_worker->>'education_level_id', ''),
        nullif(btrim(p_worker->>'specialty'), ''),
        nullif(p_worker->>'skin_color_id', ''),
        coalesce((p_worker->>'has_masters_degree')::boolean, false),
        coalesce((p_worker->>'has_doctorate_degree')::boolean, false),
        nullif(btrim(p_worker->>'profession_or_trade'), ''),
        nullif(btrim(p_worker->>'address'), ''),
        nullif(btrim(p_worker->>'province'), ''),
        nullif(btrim(p_worker->>'municipality'), ''),
        nullif(btrim(p_worker->>'phone'), ''),
        nullif(btrim(p_worker->>'email'), ''),
        v_hire_date, 'active'
      ) RETURNING id INTO v_worker_id;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF SQLERRM LIKE '%workers_tenant_ci_active_unique%' THEN
        RAISE EXCEPTION 'Ya existe un trabajador activo con ese carné de identidad en este workspace';
      ELSIF SQLERRM LIKE '%workers_tenant_code_unique%' THEN
        v_worker_id := NULL;
      ELSE
        RAISE;
      END IF;
    END;
  END LOOP;

  IF v_worker_id IS NULL THEN
    RAISE EXCEPTION 'No se pudo generar un código único de trabajador. Inténtalo de nuevo.';
  END IF;

  IF p_driving_license_category_ids IS NOT NULL THEN
    INSERT INTO public.worker_driving_license_categories (worker_id, driving_license_category_id)
    SELECT v_worker_id, c.id
    FROM (
      SELECT DISTINCT category_id
      FROM unnest(p_driving_license_category_ids) AS category_id
      WHERE category_id IS NOT NULL AND btrim(category_id) <> ''
    ) sel
    JOIN public.driving_license_categories c ON c.id = sel.category_id
    ON CONFLICT (worker_id, driving_license_category_id) DO NOTHING;
    GET DIAGNOSTICS v_licenses = ROW_COUNT;
  END IF;

  BEGIN
    INSERT INTO public.worker_position_assignments (worker_id, position_id, start_date, end_date, is_current)
    VALUES (v_worker_id, p_position_id, v_hire_date, NULL, true)
    RETURNING id INTO v_assignment_id;
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM LIKE '%wpa_current_per_worker_unique%' THEN
      RAISE EXCEPTION 'El trabajador ya tiene un puesto actual asignado';
    ELSE
      RAISE;
    END IF;
  END;

  IF NOT v_is_cuadro AND p_contract_type_id IS NOT NULL THEN
    INSERT INTO public.employment_contracts (
      company_client_id, organization_entity_id, worker_id, assignment_id, contract_type_id,
      start_date, end_date, is_current
    ) VALUES (
      v_tenant_id, p_entity_id, v_worker_id, v_assignment_id, p_contract_type_id,
      v_contract_start, p_contract_end_date, true
    ) RETURNING id INTO v_contract_id;
  END IF;

  IF v_contract_id IS NOT NULL THEN
    PERFORM public.capture_contract_salary_snapshot(v_contract_id, 'INITIAL_CONTRACT', v_contract_start, NULL);
    PERFORM public.capture_contract_party_snapshot(
      v_contract_id, p_representative_assignment_id, coalesce(p_signature_date, v_contract_start, public.cuba_current_date())
    );
    v_conditions := public.apply_contract_conditions(
      v_contract_id, p_signature_date, p_signature_place, p_payment_method_id,
      p_compensation_components, p_representative_assignment_id,
      nullif(btrim(coalesce(p_payment_schedule_text, '')), '')
    );
  END IF;

  INSERT INTO public.worker_employment_movements (
    worker_id,
    movement_type,
    previous_assignment_id,
    new_assignment_id,
    previous_contract_id,
    new_contract_id,
    effective_date,
    reason,
    notes,
    created_by
  ) VALUES (
    v_worker_id,
    'ALTA',
    NULL,
    v_assignment_id,
    NULL,
    v_contract_id,
    v_hire_date,
    COALESCE(v_contract_type.name, v_job.name, v_position.name, 'Incorporación inicial'),
    NULL,
    auth.uid()
  );

  IF v_is_cuadro THEN
    PERFORM public.create_payroll_movement(
      v_worker_id,
      'ALTA',
      v_hire_date,
      p_position_id,
      NULL,
      v_assignment_id,
      v_assignment_id,
      NULL,
      NULL,
      NULL,
      NULL,
      'Movimiento de nómina de alta en plantilla'
    );
  END IF;

  RETURN jsonb_build_object(
    'worker_id', v_worker_id,
    'code', v_code,
    'assignment_id', v_assignment_id,
    'contract_id', v_contract_id,
    'is_cuadro', v_is_cuadro,
    'driving_licenses', v_licenses,
    'total_compensation_snapshot', CASE WHEN v_conditions IS NOT NULL THEN v_conditions->'total_compensation_snapshot' ELSE NULL END
  );
END;
$$;
