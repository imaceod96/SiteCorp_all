-- =============================================================================
-- Migración: Mover Funciones / contenido de trabajo del Cargo al Puesto
-- y exponer entity_type en get_resolution_document_data (para r.emp opcional
-- cuando la entidad no es UEB).
-- =============================================================================

-- 1. Columna `work_content` en `public.organization_positions` + backfill desde Cargo
ALTER TABLE public.organization_positions
  ADD COLUMN IF NOT EXISTS work_content text;

UPDATE public.organization_positions p
   SET work_content = nullif(btrim(coalesce(j.work_content, '')), '')
  FROM public.organization_jobs j
 WHERE p.job_id = j.id
   AND nullif(btrim(coalesce(p.work_content, '')), '') IS NULL
   AND nullif(btrim(coalesce(j.work_content, '')), '') IS NOT NULL;

-- 2. Actualizar descripción de r.fun en catálogo SQL (si existe la tabla)
DO $$
BEGIN
  IF to_regclass('public.document_variables') IS NOT NULL THEN
    UPDATE public.document_variables
       SET description = 'Funciones y contenido de trabajo del Puesto.'
     WHERE key = 'r.fun';
  END IF;
END $$;

-- 3. Reemplazar `public.save_position_with_schedule` aceptando `p_work_content`
DO $$
DECLARE
  rec record;
BEGIN
  IF to_regclass('public.password_gate_wrapped_functions') IS NOT NULL THEN
    DELETE FROM public.password_gate_wrapped_functions
    WHERE function_signature ILIKE '%save_position_with_schedule%';
  END IF;

  FOR rec IN
    SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS ident_args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (
        p.proname = 'save_position_with_schedule'
        OR p.proname LIKE 'save_position_with_schedule\_\_pcgate\_%'
      )
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS public.%I(%s) CASCADE;', rec.proname, rec.ident_args);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.save_position_with_schedule(
  p_entity_id uuid,
  p_position_id uuid,
  p_job_id uuid,
  p_name text,
  p_description text,
  p_authorized_quantity integer,
  p_work_location text,
  p_daily_hours numeric,
  p_weekly_hours numeric,
  p_monthly_hours numeric,
  p_break_minutes integer,
  p_schedule_notes text,
  p_segments jsonb DEFAULT '[]'::jsonb,
  p_work_content text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entity_exists boolean := false;
  v_job public.organization_jobs%ROWTYPE;
  v_jobcard jsonb;
  v_pos_id uuid;
  v_next_order integer := 1;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_location text := nullif(btrim(coalesce(p_work_location, '')), '');
  v_notes text := nullif(btrim(coalesce(p_schedule_notes, '')), '');
  v_work_content text := nullif(btrim(coalesce(p_work_content, '')), '');
  v_seg_count integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF to_regprocedure('public.assert_password_change_allowed()') IS NOT NULL THEN
    PERFORM public.assert_password_change_allowed();
  END IF;
  IF p_entity_id IS NULL THEN
    RAISE EXCEPTION 'La entidad es obligatoria';
  END IF;
  IF NOT public.can_access_entity(p_entity_id, 'staffing.manage') THEN
    RAISE EXCEPTION 'No tiene permiso para gestionar la estructura de puestos de esta entidad';
  END IF;

  SELECT true INTO v_entity_exists
  FROM public.organization_entities
  WHERE id = p_entity_id;
  IF NOT COALESCE(v_entity_exists, false) THEN
    RAISE EXCEPTION 'La entidad seleccionada no existe';
  END IF;

  IF p_job_id IS NULL THEN
    RAISE EXCEPTION 'El cargo es obligatorio';
  END IF;
  SELECT * INTO v_job
  FROM public.organization_jobs
  WHERE id = p_job_id
    AND organization_entity_id = p_entity_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El cargo seleccionado no pertenece a esta entidad';
  END IF;

  v_jobcard := public.validate_job_contract_readiness(p_job_id);
  IF NOT COALESCE((v_jobcard ->> 'ready')::boolean, false) THEN
    RAISE EXCEPTION '%', public.format_contract_readiness_message(
      v_jobcard -> 'missing',
      'No se puede guardar el puesto porque el cargo está incompleto.'
    );
  END IF;

  IF v_name IS NULL THEN
    RAISE EXCEPTION 'El nombre del puesto es obligatorio';
  END IF;
  IF p_authorized_quantity IS NULL OR p_authorized_quantity < 1 THEN
    RAISE EXCEPTION 'La cantidad autorizada de plazas debe ser mayor o igual a 1';
  END IF;
  IF v_location IS NULL THEN
    RAISE EXCEPTION 'El lugar de trabajo es obligatorio';
  END IF;
  IF p_daily_hours IS NULL OR p_daily_hours <= 0
     OR p_weekly_hours IS NULL OR p_weekly_hours <= 0
     OR p_monthly_hours IS NULL OR p_monthly_hours <= 0 THEN
    RAISE EXCEPTION 'La jornada es obligatoria: horas diarias, semanales y mensuales deben ser mayores que 0';
  END IF;
  IF p_break_minutes IS NULL OR p_break_minutes < 0 THEN
    RAISE EXCEPTION 'El tiempo de descanso es obligatorio';
  END IF;
  IF p_segments IS NOT NULL AND jsonb_typeof(p_segments) = 'array' THEN
    v_seg_count := jsonb_array_length(p_segments);
  END IF;
  IF v_seg_count = 0 AND v_notes IS NULL THEN
    RAISE EXCEPTION 'El horario es obligatorio: añade segmentos de horario o una descripción';
  END IF;

  IF p_position_id IS NOT NULL THEN
    UPDATE public.organization_positions
    SET job_id = p_job_id,
        name = v_name,
        description = nullif(btrim(coalesce(p_description, '')), ''),
        work_content = v_work_content,
        authorized_quantity = p_authorized_quantity,
        work_location = v_location,
        daily_hours = p_daily_hours,
        weekly_hours = p_weekly_hours,
        monthly_hours = p_monthly_hours,
        break_minutes = p_break_minutes,
        schedule_notes = v_notes,
        updated_at = now()
    WHERE id = p_position_id
      AND organization_entity_id = p_entity_id
    RETURNING id INTO v_pos_id;

    IF v_pos_id IS NULL THEN
      RAISE EXCEPTION 'Puesto no encontrado en esta entidad';
    END IF;
  ELSE
    SELECT COALESCE(MAX(position_order), 0) + 1
      INTO v_next_order
      FROM public.organization_positions
     WHERE organization_entity_id = p_entity_id
       AND job_id = p_job_id;

    INSERT INTO public.organization_positions (
      organization_entity_id,
      job_id,
      name,
      description,
      work_content,
      position_order,
      authorized_quantity,
      work_location,
      daily_hours,
      weekly_hours,
      monthly_hours,
      break_minutes,
      schedule_notes,
      is_active
    ) VALUES (
      p_entity_id,
      p_job_id,
      v_name,
      nullif(btrim(coalesce(p_description, '')), ''),
      v_work_content,
      v_next_order,
      p_authorized_quantity,
      v_location,
      p_daily_hours,
      p_weekly_hours,
      p_monthly_hours,
      p_break_minutes,
      v_notes,
      true
    )
    RETURNING id INTO v_pos_id;
  END IF;

  DELETE FROM public.position_schedule_segments
  WHERE position_id = v_pos_id;

  IF v_seg_count > 0 THEN
    INSERT INTO public.position_schedule_segments (
      organization_entity_id,
      position_id,
      day_of_week,
      start_time,
      end_time,
      crosses_midnight,
      display_order
    )
    SELECT
      p_entity_id,
      v_pos_id,
      (seg ->> 'day_of_week')::integer,
      (seg ->> 'start_time')::time,
      (seg ->> 'end_time')::time,
      COALESCE(
        NULLIF(seg ->> 'crosses_midnight', '')::boolean,
        (seg ->> 'end_time')::time < (seg ->> 'start_time')::time
      ),
      COALESCE((seg ->> 'display_order')::integer, ord::integer)
    FROM jsonb_array_elements(p_segments) WITH ORDINALITY AS t(seg, ord);
  END IF;

  RETURN v_pos_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_position_with_schedule(uuid, uuid, uuid, text, text, integer, text, numeric, numeric, numeric, integer, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_position_with_schedule(uuid, uuid, uuid, text, text, integer, text, numeric, numeric, numeric, integer, text, jsonb, text) TO authenticated, service_role;

-- 4. RPC dedicada para actualizar Funciones / contenido de trabajo en el Puesto
CREATE OR REPLACE FUNCTION public.update_position_work_content(
  p_position_id uuid,
  p_work_content text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos public.organization_positions%ROWTYPE;
  v_clean text := nullif(btrim(coalesce(p_work_content, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF to_regprocedure('public.assert_password_change_allowed()') IS NOT NULL THEN
    PERFORM public.assert_password_change_allowed();
  END IF;

  SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El Puesto no existe';
  END IF;

  IF NOT public.can_access_entity(v_pos.organization_entity_id, 'staffing.manage') THEN
    RAISE EXCEPTION 'No tiene permiso para modificar el Puesto';
  END IF;

  UPDATE public.organization_positions
     SET work_content = v_clean,
         updated_at = now()
   WHERE id = p_position_id;

  RETURN jsonb_build_object(
    'status', 'SAVED',
    'position_id', p_position_id,
    'work_content', v_clean
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.update_position_work_content(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_position_work_content(uuid, text) TO authenticated, service_role;

-- 5. `resolution_worker_context`: lee work_content desde Puesto (y lo expone en position y job)
CREATE OR REPLACE FUNCTION public.resolution_worker_context(
  p_worker_id uuid DEFAULT NULL::uuid,
  p_position_id uuid DEFAULT NULL::uuid,
  p_resolution_date date DEFAULT NULL::date,
  p_representative_assignment_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos public.organization_positions%ROWTYPE;
  v_job public.organization_jobs%ROWTYPE;
  v_entity public.organization_entities%ROWTYPE;
  v_parent public.organization_entities%ROWTYPE;
  v_worker public.workers%ROWTYPE;
  v_group_sequence integer;
  v_amount numeric;
  v_currency text;
  v_reps jsonb;
  v_rep jsonb;
  v_can_edit boolean;
  v_pos_work_content text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El puesto seleccionado no existe';
  END IF;

  v_entity := NULL;
  SELECT * INTO v_entity FROM public.organization_entities WHERE id = v_pos.organization_entity_id;

  IF NOT (public.can_access_entity(v_pos.organization_entity_id, 'workers.view')
          OR public.can_access_entity(v_pos.organization_entity_id, 'workers.manage')) THEN
    RAISE EXCEPTION 'No tiene permiso para consultar datos de esta entidad';
  END IF;

  SELECT * INTO v_job FROM public.organization_jobs WHERE id = v_pos.job_id;
  IF v_job.salary_group_id IS NOT NULL THEN
    SELECT sequence_number INTO v_group_sequence FROM public.salary_groups WHERE id = v_job.salary_group_id;
  END IF;

  SELECT ctx.amount, ctx.currency_code INTO v_amount, v_currency
  FROM public.position_salary_context(p_position_id, coalesce(p_resolution_date, public.cuba_current_date())) ctx;

  IF v_entity.entity_type = 'ueb' AND v_entity.parent_id IS NOT NULL THEN
    SELECT * INTO v_parent FROM public.organization_entities WHERE id = v_entity.parent_id;
  END IF;

  IF p_worker_id IS NOT NULL THEN
    SELECT * INTO v_worker FROM public.workers WHERE id = p_worker_id;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'assignment_id', r.assignment_id,
    'person_name', r.person_name,
    'position_title', r.position_title
  ) ORDER BY r.display_order), '[]'::jsonb)
  INTO v_reps
  FROM public.resolve_entity_representatives(v_pos.organization_entity_id, coalesce(p_resolution_date, public.cuba_current_date())) r;

  v_rep := NULL;
  IF p_representative_assignment_id IS NOT NULL THEN
    SELECT jsonb_build_object('assignment_id', r.assignment_id, 'person_name', r.person_name, 'position_title', r.position_title)
    INTO v_rep
    FROM public.resolve_entity_representatives(v_pos.organization_entity_id, coalesce(p_resolution_date, public.cuba_current_date())) r
    WHERE r.assignment_id = p_representative_assignment_id
    LIMIT 1;
  END IF;

  v_can_edit := public.can_access_entity(v_pos.organization_entity_id, 'staffing.manage');
  v_pos_work_content := nullif(btrim(coalesce(v_pos.work_content, '')), '');

  RETURN jsonb_build_object(
    'worker_id', p_worker_id,
    'position_id', p_position_id,
    'resolution_date', coalesce(p_resolution_date, public.cuba_current_date()),
    'worker', CASE WHEN v_worker.id IS NULL THEN NULL ELSE jsonb_build_object(
      'full_name', nullif(btrim(concat_ws(' ', v_worker.first_name, v_worker.first_surname, v_worker.second_surname)), ''),
      'identification', nullif(btrim(coalesce(v_worker.identification, '')), '')
    ) END,
    'job', jsonb_build_object(
      'id', v_job.id,
      'name', nullif(btrim(coalesce(v_job.name, '')), ''),
      'is_principal_specialist', coalesce(v_job.is_principal_specialist, false),
      'work_content', v_pos_work_content,
      'salary_group_sequence', v_group_sequence,
      'salary_amount', v_amount,
      'currency_code', v_currency
    ),
    'position', jsonb_build_object(
      'id', v_pos.id,
      'name', v_pos.name,
      'work_content', v_pos_work_content
    ),
    'entity', jsonb_build_object(
      'id', v_entity.id,
      'name', nullif(btrim(coalesce(v_entity.name, '')), ''),
      'entity_type', v_entity.entity_type,
      'municipality', nullif(btrim(coalesce(v_entity.municipality, '')), ''),
      'revolution_year', nullif(btrim(coalesce(v_entity.revolution_year, '')), ''),
      'can_edit_contract_data', public.can_access_entity(v_pos.organization_entity_id, 'contract_data.manage')
    ),
    'parent_company', jsonb_build_object(
      'name', CASE WHEN v_parent.id IS NULL THEN NULL ELSE nullif(btrim(coalesce(v_parent.name, '')), '') END
    ),
    'representative', v_rep,
    'representatives', v_reps,
    'can_edit_job', v_can_edit
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.resolution_worker_context(uuid, uuid, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolution_worker_context(uuid, uuid, date, uuid) TO authenticated, service_role;

-- 6. `create_worker_resolution`: fuente de verdad de work_content = PUESTO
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
AS $function$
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

  IF NOT public.can_access_entity(v_worker.organization_entity_id, 'workers.manage') THEN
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

  -- Funciones / contenido de trabajo: fuente de verdad = PUESTO.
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

  v_event := CASE WHEN upper(btrim(coalesce(p_event_type, ''))) = 'MOVEMENT' THEN 'MOVEMENT' ELSE 'HIRE' END;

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
$function$;

REVOKE ALL ON FUNCTION public.create_worker_resolution(uuid, uuid, uuid, date, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_worker_resolution(uuid, uuid, uuid, date, uuid, text, text) TO authenticated, service_role;

-- 7. `get_resolution_document_data`: incluir `entity_type` para que r.emp sea opcional fuera de UEB
CREATE OR REPLACE FUNCTION public.get_resolution_document_data(p_resolution_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v public.worker_resolutions%ROWTYPE;
  v_entity_type text;
BEGIN
  IF auth.uid() IS NULL AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT * INTO v FROM public.worker_resolutions WHERE id = p_resolution_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Resolución no encontrada';
  END IF;

  IF coalesce(auth.role(), '') <> 'service_role'
     AND NOT (public.can_access_entity(v.organization_entity_id, 'workers.view')
              OR public.can_access_entity(v.organization_entity_id, 'workers.manage')) THEN
    RAISE EXCEPTION 'No tiene permiso para consultar esta Resolución';
  END IF;

  SELECT e.entity_type INTO v_entity_type
    FROM public.organization_entities e
   WHERE e.id = v.organization_entity_id;

  RETURN jsonb_build_object(
    'document_type', 'RESOLUTION',
    'resolution_id', v.id,
    'entity', jsonb_build_object(
      'name', v.entity_name_snapshot,
      'entity_type', v_entity_type,
      'municipality', v.municipality_snapshot,
      'revolution_year', v.revolution_year_snapshot
    ),
    'parent_company', jsonb_build_object('name', v.parent_company_name_snapshot),
    'representative', jsonb_build_object(
      'name', v.representative_name_snapshot,
      'position', v.representative_position_snapshot
    ),
    'worker', jsonb_build_object(
      'full_name', v.worker_name_snapshot,
      'identification', v.worker_identification_snapshot
    ),
    'job', jsonb_build_object(
      'name', v.job_name_snapshot,
      'salary_group_sequence', v.salary_group_sequence_snapshot,
      'salary_amount', v.salary_amount_snapshot,
      'currency_code', v.salary_currency_snapshot,
      'work_content', v.work_content_snapshot
    ),
    'resolution', jsonb_build_object('date', v.resolution_date)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_resolution_document_data(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_resolution_document_data(uuid) TO authenticated, service_role;
