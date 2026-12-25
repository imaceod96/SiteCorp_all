-- =============================================================================
-- Fase 1 (Turnos rotativos e irregulares):
--   1. Columnas y restricciones en `public.organization_positions` para modalidad
--      de horario ('REGULAR', 'ROTATIVO', 'IRREGULAR').
--   2. Versionado en el repositorio de funciones previas sin migración en historial:
--      - public.format_position_schedule_text(uuid) [actualizada para ROTATIVO/IRREGULAR]
--      - public.position_working_weekdays(uuid)     [sin cambios en Fase 1]
--      - public.prenomina_night_overlap(time, time) [sin cambios en Fase 1]
--      - public.prenomina_save_night(...)           [sin cambios en Fase 1]
--   3. Actualización de `public.save_position_with_schedule` y
--      `public.validate_position_contract_readiness` para soportar los modos
--      ROTATIVO e IRREGULAR manteniendo intacto el comportamiento REGULAR.
-- =============================================================================

-- 1. Nuevas columnas en `public.organization_positions`
ALTER TABLE public.organization_positions
  ADD COLUMN IF NOT EXISTS schedule_mode text NOT NULL DEFAULT 'REGULAR',
  ADD COLUMN IF NOT EXISTS shift_hours numeric,
  ADD COLUMN IF NOT EXISTS shift_start_time time,
  ADD COLUMN IF NOT EXISTS shift_end_time time,
  ADD COLUMN IF NOT EXISTS rotation_start_date date;

ALTER TABLE public.organization_positions
  DROP CONSTRAINT IF EXISTS organization_positions_schedule_mode_check;
ALTER TABLE public.organization_positions
  ADD CONSTRAINT organization_positions_schedule_mode_check
  CHECK (schedule_mode IN ('REGULAR', 'ROTATIVO', 'IRREGULAR'));

ALTER TABLE public.organization_positions
  DROP CONSTRAINT IF EXISTS organization_positions_shift_hours_check;
ALTER TABLE public.organization_positions
  ADD CONSTRAINT organization_positions_shift_hours_check
  CHECK (shift_hours IS NULL OR shift_hours > 0);

ALTER TABLE public.organization_positions
  DROP CONSTRAINT IF EXISTS organization_positions_shift_fields_check;
ALTER TABLE public.organization_positions
  ADD CONSTRAINT organization_positions_shift_fields_check
  CHECK (
    schedule_mode = 'REGULAR'
    OR (
      schedule_mode = 'ROTATIVO'
      AND shift_hours IS NOT NULL AND shift_hours > 0
      AND shift_start_time IS NOT NULL
      AND shift_end_time IS NOT NULL
      AND rotation_start_date IS NOT NULL
    )
    OR (
      schedule_mode = 'IRREGULAR'
      AND shift_hours IS NOT NULL AND shift_hours > 0
      AND shift_start_time IS NOT NULL
      AND shift_end_time IS NOT NULL
    )
  );

-- 2. Versionado de funciones previas y actualización de `format_position_schedule_text`
CREATE OR REPLACE FUNCTION public.position_working_weekdays(p_position_id uuid)
 RETURNS integer[]
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(array_agg(distinct day_of_week order by day_of_week), array[]::integer[])
  from public.position_schedule_segments
  where position_id = p_position_id
$function$;

REVOKE ALL ON FUNCTION public.position_working_weekdays(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.position_working_weekdays(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prenomina_night_overlap(p_start time without time zone, p_end time without time zone)
 RETURNS TABLE(h19 numeric, h23 numeric)
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare
  s numeric;
  e numeric;
  k integer;
  m1 numeric := 0;
  m2 numeric := 0;
begin
  s := extract(epoch from p_start) / 60.0;
  e := extract(epoch from p_end) / 60.0;
  -- Horario que cruza medianoche: el fin pertenece al día siguiente.
  if e <= s then e := e + 1440; end if;
  foreach k in array array[-1440, 0, 1440] loop
    -- Tramo 19:00–23:00
    m1 := m1 + greatest(0, least(e, 1380 + k) - greatest(s, 1140 + k));
    -- Tramo 23:00–07:00 (cruza medianoche)
    m2 := m2 + greatest(0, least(e, 1860 + k) - greatest(s, 1380 + k));
  end loop;
  return query select round(m1 / 60.0, 2), round(m2 / 60.0, 2);
end;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_night_overlap(time without time zone, time without time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_night_overlap(time without time zone, time without time zone) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prenomina_save_night(p_entry_id uuid, p_night_id uuid, p_start time without time zone, p_end time without time zone, p_nights integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_entry public.prenomina_worker_entries%rowtype;
  v_period public.prenomina_periods%rowtype;
  v_id uuid := p_night_id;
  v_h1 numeric;
  v_h2 numeric;
  v_p1 numeric;
  v_p2 numeric;
begin
  select * into v_entry from public.prenomina_worker_entries where id = p_entry_id;
  if not found then raise exception 'Registro de prenómina no encontrado'; end if;
  select * into v_period from public.prenomina_periods where id = v_entry.period_id;
  if not public.can_access_entity(v_period.organization_entity_id, 'prenomina.manage') then
    raise exception 'Sin permiso para gestionar la prenómina';
  end if;
  if v_period.status <> 'BORRADOR' then
    raise exception 'La prenómina está cerrada y no puede editarse';
  end if;
  if p_start is null or p_end is null then
    raise exception 'Debe indicar hora de inicio y hora de fin';
  end if;
  if coalesce(p_nights, 0) <= 0 then
    raise exception 'Las noches trabajadas deben ser mayores que cero';
  end if;

  select h19, h23 into v_h1, v_h2 from public.prenomina_night_overlap(p_start, p_end);
  v_p1 := round(v_h1 * public.prenomina_night_rate_19_23() * p_nights, 2);
  v_p2 := round(v_h2 * public.prenomina_night_rate_23_07() * p_nights, 2);

  if v_id is null then
    insert into public.prenomina_night_entries (
      worker_entry_id, organization_entity_id, start_time, end_time, nights_worked,
      hours_19_23_per_night, hours_23_07_per_night, payment_19_23, payment_23_07, total_payment
    ) values (
      p_entry_id, v_entry.organization_entity_id, p_start, p_end, p_nights,
      v_h1, v_h2, v_p1, v_p2, round(v_p1 + v_p2, 2)
    ) returning id into v_id;
  else
    update public.prenomina_night_entries set
      start_time = p_start,
      end_time = p_end,
      nights_worked = p_nights,
      hours_19_23_per_night = v_h1,
      hours_23_07_per_night = v_h2,
      payment_19_23 = v_p1,
      payment_23_07 = v_p2,
      total_payment = round(v_p1 + v_p2, 2),
      updated_at = now()
    where id = v_id and worker_entry_id = p_entry_id;
  end if;

  perform public.prenomina_recalc_entry(p_entry_id);
  return v_id;
end;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_save_night(uuid, uuid, time without time zone, time without time zone, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_save_night(uuid, uuid, time without time zone, time without time zone, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.format_position_schedule_text(p_position_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pos public.organization_positions%ROWTYPE;
  v_mode text;
  v_hours_num numeric;
  v_hours_text text;
  v_start_label text;
  v_end_label text;
  v_next_day text;
  v_mode_label text;
  v_result text := NULL;
  v_part text;
  r record;
BEGIN
  SELECT * INTO v_pos
  FROM public.organization_positions
  WHERE id = p_position_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_mode := COALESCE(v_pos.schedule_mode, 'REGULAR');

  IF v_mode IN ('ROTATIVO', 'IRREGULAR') THEN
    IF v_pos.shift_start_time IS NULL OR v_pos.shift_end_time IS NULL THEN
      RETURN NULL;
    END IF;

    v_mode_label := CASE WHEN v_mode = 'ROTATIVO' THEN 'Turno rotativo' ELSE 'Turno irregular' END;
    v_hours_num := COALESCE(v_pos.shift_hours, v_pos.daily_hours);
    v_hours_text := CASE
      WHEN v_hours_num IS NOT NULL
        THEN ' de ' || public.format_hours_text(v_hours_num) ||
             CASE WHEN v_hours_num = 1 THEN ' hora' ELSE ' horas' END || ','
      ELSE ''
    END;
    v_start_label := to_char(v_pos.shift_start_time, 'HH24:MI');
    v_end_label := to_char(v_pos.shift_end_time, 'HH24:MI');
    v_next_day := CASE WHEN v_pos.shift_end_time <= v_pos.shift_start_time THEN ' del día siguiente' ELSE '' END;

    RETURN v_mode_label || v_hours_text || ' de ' || v_start_label || ' a ' || v_end_label || v_next_day || ', según calendario de turnos';
  END IF;

  FOR r IN
    SELECT to_char(min(a.start_time), 'HH24:MI') AS start_label,
           to_char(min(a.end_time), 'HH24:MI') AS end_label,
           array_agg(DISTINCT a.day_of_week) AS days,
           bool_or(COALESCE(a.crosses_midnight, false)) AS crosses,
           min(a.day_of_week) AS first_day
    FROM public.position_schedule_segments a
    WHERE a.position_id = p_position_id
    GROUP BY a.start_time, a.end_time
    ORDER BY min(a.day_of_week), min(a.start_time)
  LOOP
    v_part := public.format_day_set(r.days) || ' ' || r.start_label || '–' || r.end_label ||
              CASE WHEN r.crosses THEN ' (+1 día)' ELSE '' END;
    v_result := concat_ws(' · ', v_result, v_part);
  END LOOP;

  RETURN nullif(v_result, '');
END;
$function$;

REVOKE ALL ON FUNCTION public.format_position_schedule_text(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.format_position_schedule_text(uuid) TO authenticated, service_role;

-- 3. Reemplazar `public.save_position_with_schedule` aceptando modalidad de horario y campos de turno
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
  p_work_content text DEFAULT NULL,
  p_schedule_mode text DEFAULT 'REGULAR',
  p_shift_hours numeric DEFAULT NULL,
  p_shift_start_time time DEFAULT NULL,
  p_shift_end_time time DEFAULT NULL,
  p_rotation_start_date date DEFAULT NULL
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
  v_mode text := upper(btrim(coalesce(p_schedule_mode, 'REGULAR')));
  v_shift_hours numeric := p_shift_hours;
  v_shift_start time := p_shift_start_time;
  v_shift_end time := p_shift_end_time;
  v_rotation_start date := p_rotation_start_date;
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

  IF v_mode NOT IN ('REGULAR', 'ROTATIVO', 'IRREGULAR') THEN
    RAISE EXCEPTION 'La modalidad de horario no es válida';
  END IF;

  IF p_segments IS NOT NULL AND jsonb_typeof(p_segments) = 'array' THEN
    v_seg_count := jsonb_array_length(p_segments);
  END IF;

  IF v_mode = 'REGULAR' THEN
    IF v_seg_count = 0 AND v_notes IS NULL THEN
      RAISE EXCEPTION 'El horario es obligatorio: añade segmentos de horario o una descripción';
    END IF;
    v_shift_hours := NULL;
    v_shift_start := NULL;
    v_shift_end := NULL;
    v_rotation_start := NULL;
  ELSE
    IF v_shift_hours IS NULL OR v_shift_hours <= 0 THEN
      RAISE EXCEPTION 'Las horas del turno son obligatorias y deben ser mayores que 0';
    END IF;
    IF v_shift_start IS NULL OR v_shift_end IS NULL THEN
      RAISE EXCEPTION 'La hora de inicio y la hora de fin del turno son obligatorias';
    END IF;
    IF v_mode = 'ROTATIVO' AND v_rotation_start IS NULL THEN
      RAISE EXCEPTION 'La fecha de inicio de rotación es obligatoria para turnos rotativos';
    END IF;
    IF v_mode = 'IRREGULAR' THEN
      v_rotation_start := NULL;
    END IF;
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
        schedule_mode = v_mode,
        shift_hours = v_shift_hours,
        shift_start_time = v_shift_start,
        shift_end_time = v_shift_end,
        rotation_start_date = v_rotation_start,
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
      schedule_mode,
      shift_hours,
      shift_start_time,
      shift_end_time,
      rotation_start_date,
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
      v_mode,
      v_shift_hours,
      v_shift_start,
      v_shift_end,
      v_rotation_start,
      true
    )
    RETURNING id INTO v_pos_id;
  END IF;

  DELETE FROM public.position_schedule_segments
  WHERE position_id = v_pos_id;

  IF v_mode = 'REGULAR' AND v_seg_count > 0 THEN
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

REVOKE ALL ON FUNCTION public.save_position_with_schedule(uuid, uuid, uuid, text, text, integer, text, numeric, numeric, numeric, integer, text, jsonb, text, text, numeric, time, time, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_position_with_schedule(uuid, uuid, uuid, text, text, integer, text, numeric, numeric, numeric, integer, text, jsonb, text, text, numeric, time, time, date) TO authenticated, service_role;

-- 4. Actualizar `public.validate_position_contract_readiness`
CREATE OR REPLACE FUNCTION public.validate_position_contract_readiness(p_position_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos public.organization_positions%ROWTYPE;
  v_missing jsonb := '[]'::jsonb;
  v_section text := 'Puesto';
  v_job jsonb;
  v_has_schedule boolean;
  v_mode text;
BEGIN
  IF auth.uid() IS NULL AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ready', false, 'missing', jsonb_build_array(
      jsonb_build_object('code','position','label','Puesto','source','position','sourceId',p_position_id,'section',v_section)));
  END IF;

  IF coalesce(auth.role(), '') <> 'service_role' AND NOT (
    public.can_access_entity(v_pos.organization_entity_id,'staffing.view')
          OR public.can_access_entity(v_pos.organization_entity_id,'staffing.manage')
          OR public.can_access_entity(v_pos.organization_entity_id,'workers.view')
          OR public.can_access_entity(v_pos.organization_entity_id,'workers.manage')) THEN
    RAISE EXCEPTION 'No tiene permiso para consultar este puesto';
  END IF;

  v_job := public.validate_job_contract_readiness(v_pos.job_id);
  v_missing := v_missing || (v_job->'missing');

  IF nullif(btrim(coalesce(v_pos.name,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','position.name','label','Nombre del puesto','source','position','sourceId',p_position_id,'section',v_section);
  END IF;
  IF v_pos.authorized_quantity IS NULL OR v_pos.authorized_quantity < 1 THEN
    v_missing := v_missing || jsonb_build_object('code','position.authorized_quantity','label','Cantidad autorizada','source','position','sourceId',p_position_id,'section',v_section);
  END IF;
  IF nullif(btrim(coalesce(v_pos.work_location,'')),'') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','position.work_location','label','Lugar de trabajo','source','position','sourceId',p_position_id,'section',v_section);
  END IF;
  IF v_pos.daily_hours IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','schedule.daily_hours','label','Horas diarias','source','position','sourceId',p_position_id,'section',v_section);
  END IF;
  IF v_pos.weekly_hours IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','schedule.weekly_hours','label','Horas semanales','source','position','sourceId',p_position_id,'section',v_section);
  END IF;
  IF v_pos.monthly_hours IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','schedule.monthly_hours','label','Horas mensuales','source','position','sourceId',p_position_id,'section',v_section);
  END IF;
  IF v_pos.break_minutes IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','schedule.break','label','Descanso','source','position','sourceId',p_position_id,'section',v_section);
  END IF;

  v_mode := COALESCE(v_pos.schedule_mode, 'REGULAR');
  IF v_mode = 'ROTATIVO' THEN
    v_has_schedule := v_pos.shift_start_time IS NOT NULL
      AND v_pos.shift_end_time IS NOT NULL
      AND v_pos.shift_hours IS NOT NULL AND v_pos.shift_hours > 0
      AND v_pos.rotation_start_date IS NOT NULL;
  ELSIF v_mode = 'IRREGULAR' THEN
    v_has_schedule := v_pos.shift_start_time IS NOT NULL
      AND v_pos.shift_end_time IS NOT NULL
      AND v_pos.shift_hours IS NOT NULL AND v_pos.shift_hours > 0;
  ELSE
    v_has_schedule := EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = p_position_id)
                      OR nullif(btrim(coalesce(v_pos.schedule_notes,'')),'') IS NOT NULL;
  END IF;

  IF NOT v_has_schedule THEN
    v_missing := v_missing || jsonb_build_object('code','schedule.text','label','Horario','source','position','sourceId',p_position_id,'section',v_section);
  END IF;

  RETURN jsonb_build_object('ready', jsonb_array_length(v_missing) = 0, 'missing', v_missing);
END $function$;

REVOKE ALL ON FUNCTION public.validate_position_contract_readiness(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_position_contract_readiness(uuid) TO authenticated, service_role;
