-- =============================================================================
-- MIGRATION: 20261202000001_retribution_desc_anexo14b_tenure_half_saturday.sql
-- 1. Contract retribution components: description-only across all contract operations & manual addendums.
-- 2. Anexo 14B (entity_staffing_export): column 14 = worker's applicable tenure scale monetary amount; column 9 (Total) sums [salary, cla_amount, tenure_amount, academic_amount].
-- 3. Saturday <= 4h counts as 0.5 day for prenomina and vacations (accrual & consumption).
-- =============================================================================

BEGIN;

-------------------------------------------------------------------------------
-- 1. HELPERS DE SÁBADO MEDIA JORNADA (<= 4 HORAS)
-------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.position_saturday_duration_minutes(p_position_id uuid)
RETURNS integer
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
  SELECT COALESCE(sum(
    CASE
      WHEN end_time < start_time THEN ((extract(epoch FROM (end_time - start_time))/60)::integer + 1440)
      ELSE (extract(epoch FROM (end_time - start_time))/60)::integer
    END
  ), 0)::integer
  FROM public.position_schedule_segments
  WHERE position_id = p_position_id
    AND day_of_week = 6;
$$;

CREATE OR REPLACE FUNCTION public.position_saturday_is_half_day(p_position_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
  SELECT (public.position_saturday_duration_minutes(p_position_id) > 0
          AND public.position_saturday_duration_minutes(p_position_id) <= 240);
$$;

CREATE OR REPLACE FUNCTION public.position_weekday_day_weight(
  p_position_id uuid,
  p_day_of_week integer,
  p_default_mon_fri boolean DEFAULT true
)
RETURNS numeric(4,2)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = p_position_id) THEN
      CASE
        WHEN EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = p_position_id AND s.day_of_week = p_day_of_week) THEN
          CASE
            WHEN p_day_of_week = 6 AND public.position_saturday_is_half_day(p_position_id) THEN 0.5::numeric(4,2)
            ELSE 1.0::numeric(4,2)
          END
        ELSE 0::numeric(4,2)
      END
    ELSE
      CASE
        WHEN p_day_of_week BETWEEN 1 AND 5 THEN 1.0::numeric(4,2)
        WHEN p_day_of_week = 6 AND p_default_mon_fri THEN 0::numeric(4,2)
        ELSE 0::numeric(4,2)
      END
  END;
$$;

CREATE OR REPLACE FUNCTION public.worker_vacation_saturday_is_half_day(
  p_worker_id uuid,
  p_date date,
  p_assignment_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_pos uuid;
  v_start date;
BEGIN
  v_pos := public.worker_position_on(p_worker_id, p_date, p_assignment_id);
  IF v_pos IS NULL THEN
    v_start := public.worker_vacation_accrual_start(p_worker_id);
    IF v_start IS NOT NULL AND p_date < v_start THEN
      SELECT position_id INTO v_pos FROM public.worker_position_assignments
      WHERE worker_id = p_worker_id AND (p_assignment_id IS NULL OR id = p_assignment_id)
      ORDER BY start_date ASC LIMIT 1;
    ELSE
      SELECT position_id INTO v_pos FROM public.worker_position_assignments
      WHERE worker_id = p_worker_id AND (p_assignment_id IS NULL OR id = p_assignment_id)
      ORDER BY end_date DESC NULLS LAST LIMIT 1;
    END IF;
  END IF;
  IF v_pos IS NULL THEN RETURN false; END IF;
  RETURN public.position_saturday_is_half_day(v_pos);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.position_saturday_duration_minutes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.position_saturday_duration_minutes(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.position_saturday_is_half_day(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.position_saturday_is_half_day(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.position_weekday_day_weight(uuid, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.position_weekday_day_weight(uuid, integer, boolean) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.worker_vacation_saturday_is_half_day(uuid, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.worker_vacation_saturday_is_half_day(uuid, date, uuid) TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 2. VACACIONES: DECIMAL WORKING DAYS & HALF-DAY SATURDAYS
-------------------------------------------------------------------------------

ALTER TABLE public.worker_vacation_movements
  ALTER COLUMN working_days_month TYPE numeric(10,2) USING working_days_month::numeric(10,2),
  ALTER COLUMN working_days_year TYPE numeric(10,2) USING working_days_year::numeric(10,2);

DROP FUNCTION IF EXISTS public.vacation_count_working_days(uuid, date, date, boolean, uuid);
CREATE OR REPLACE FUNCTION public.vacation_count_working_days(
  p_worker_id uuid,
  p_from date,
  p_to date,
  p_require_employment boolean,
  p_assignment_id uuid DEFAULT NULL
)
RETURNS numeric(10,2)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
  SELECT COALESCE(sum(
    CASE
      WHEN extract(isodow from g.d)::int = 6 AND public.worker_vacation_saturday_is_half_day(p_worker_id, g.d::date, p_assignment_id) THEN 0.5
      ELSE 1.0
    END
  ), 0)::numeric(10,2)
  FROM generate_series(p_from, p_to, interval '1 day') g(d)
  WHERE extract(isodow from g.d)::int = any(public.worker_vacation_weekdays_on(p_worker_id, g.d::date, p_assignment_id))
    AND (not p_require_employment or public.worker_vacation_is_employed_on(p_worker_id, g.d::date))
$$;

DROP FUNCTION IF EXISTS public.vacation_target_annual(uuid, integer, uuid);
CREATE OR REPLACE FUNCTION public.vacation_target_annual(
  p_worker_id uuid,
  p_year integer,
  p_assignment_id uuid DEFAULT NULL
)
RETURNS numeric(10,4)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
declare
  v_employed numeric(10,2);
  v_calendar numeric(10,2);
begin
  v_employed := public.vacation_count_working_days(p_worker_id, make_date(p_year,1,1), make_date(p_year,12,31), true, p_assignment_id);
  v_calendar := public.vacation_count_working_days(p_worker_id, make_date(p_year,1,1), make_date(p_year,12,31), false, p_assignment_id);
  if coalesce(v_calendar, 0) = 0 then return 0; end if;
  return round(24 * v_employed::numeric / v_calendar::numeric, 4);
end;
$$;

DROP FUNCTION IF EXISTS public.calculate_worker_vacation_accrual(uuid, integer, integer, uuid);
CREATE OR REPLACE FUNCTION public.calculate_worker_vacation_accrual(
  p_worker_id uuid,
  p_year integer,
  p_month integer,
  p_assignment_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
declare
  v_month_start date := make_date(p_year, p_month, 1);
  v_month_end date := (make_date(p_year, p_month, 1) + interval '1 month - 1 day')::date;
  v_wd_month numeric(10,2);
  v_wd_year numeric(10,2);
  v_wd_after numeric(10,2);
  v_target numeric(10,4);
  v_calculated numeric(10,4);
  v_prev numeric(10,4);
  v_pos uuid;
  v_weekdays integer[];
begin
  v_wd_year := public.vacation_count_working_days(p_worker_id, make_date(p_year,1,1), make_date(p_year,12,31), false, p_assignment_id);
  v_wd_month := public.vacation_count_working_days(p_worker_id, v_month_start, v_month_end, true, p_assignment_id);
  v_pos := public.worker_position_on(p_worker_id, v_month_end, p_assignment_id);
  v_weekdays := public.worker_vacation_weekdays_on(p_worker_id, v_month_end, p_assignment_id);

  if coalesce(v_wd_year,0) = 0 then
    v_calculated := 0;
  else
    v_wd_after := public.vacation_count_working_days(p_worker_id, (v_month_start + interval '1 month')::date, make_date(p_year,12,31), true, p_assignment_id);
    if coalesce(v_wd_after,0) = 0 then
      v_target := public.vacation_target_annual(p_worker_id, p_year, p_assignment_id);
      select coalesce(sum(calculated_amount), 0) into v_prev
      from public.worker_vacation_movements m
      where m.worker_id = p_worker_id and m.movement_type = 'ACCRUAL'
        and m.accrual_year = p_year and m.accrual_month < p_month
        and public.worker_vacation_row_in_contract(p_worker_id, p_assignment_id, m.assignment_id);
      v_calculated := greatest(0, round(v_target - v_prev, 4));
    else
      v_calculated := round(24 * v_wd_month::numeric / v_wd_year::numeric, 4);
    end if;
  end if;

  return jsonb_build_object(
    'calculated', v_calculated,
    'working_days_month', v_wd_month,
    'working_days_year', v_wd_year,
    'position_id', v_pos,
    'weekdays', to_jsonb(coalesce(v_weekdays, array[]::integer[]))
  );
end;
$$;

DROP FUNCTION IF EXISTS public.vacation_post_accrual_internal(uuid, integer, integer, uuid);
CREATE OR REPLACE FUNCTION public.vacation_post_accrual_internal(
  p_worker_id uuid,
  p_year integer,
  p_month integer,
  p_assignment_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
declare
  v_worker public.workers%ROWTYPE;
  v_existing public.worker_vacation_movements%ROWTYPE;
  v_calc jsonb;
  v_calculated numeric(10,4);
  v_balance numeric(10,4);
  v_credited numeric(10,4);
  v_id uuid;
  v_effective date;
  v_assignment uuid;
begin
  select * into v_worker from public.workers where id = p_worker_id;
  if not found then raise exception 'Worker was not found'; end if;

  v_assignment := public.resolve_vacation_assignment(p_worker_id, p_assignment_id);

  perform pg_advisory_xact_lock(hashtextextended('worker_vacation_accrual:' || p_worker_id::text || ':' || coalesce(v_assignment::text, 'null'), 0));

  select * into v_existing from public.worker_vacation_movements
  where worker_id = p_worker_id and movement_type = 'ACCRUAL'
    and accrual_year = p_year and accrual_month = p_month
    and assignment_id is not distinct from v_assignment;
  if found then
    return jsonb_build_object('status','exists','movement_id',v_existing.id,'amount',v_existing.amount,'calculated',v_existing.calculated_amount);
  end if;

  v_calc := public.calculate_worker_vacation_accrual(p_worker_id, p_year, p_month, v_assignment);
  v_calculated := (v_calc->>'calculated')::numeric;
  v_effective := (make_date(p_year, p_month, 1) + interval '1 month - 1 day')::date;

  v_balance := public.worker_vacation_balance(p_worker_id, v_assignment);
  v_credited := round(least(v_calculated, greatest(0, 24 - v_balance)), 4);

  insert into public.worker_vacation_movements (
    company_client_id, organization_entity_id, worker_id, assignment_id, movement_type, amount, calculated_amount,
    effective_date, accrual_year, accrual_month, working_days_month, working_days_year,
    position_id, schedule_weekdays, description, created_by
  ) values (
    v_worker.company_client_id, v_worker.organization_entity_id, p_worker_id, v_assignment, 'ACCRUAL', v_credited, v_calculated,
    v_effective, p_year, p_month,
    nullif(v_calc->>'working_days_month','')::numeric(10,2), nullif(v_calc->>'working_days_year','')::numeric(10,2),
    nullif(v_calc->>'position_id','')::uuid,
    (select array_agg(x::int order by x::int) from jsonb_array_elements_text(v_calc->'weekdays') x),
    format('Devengo %s/%s', lpad(p_month::text, 2, '0'), p_year), auth.uid()
  ) returning id into v_id;

  return jsonb_build_object('status','posted','movement_id',v_id,'amount',v_credited,'calculated',v_calculated,'balance', round(v_balance + v_credited, 4));
end;
$$;

DROP FUNCTION IF EXISTS public.worker_vacation_summary(uuid, uuid);
CREATE OR REPLACE FUNCTION public.worker_vacation_summary(
  p_worker_id uuid,
  p_assignment_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_worker public.workers%ROWTYPE;
  v_today date := public.cuba_current_date();
  v_is_pending_hire boolean := false;
  v_balance numeric(10,4);
  v_accrued_this numeric(10,4);
  v_consumed_this numeric(10,4);
  v_next numeric(10,4);
  v_calc jsonb;
  v_projected numeric(10,4);
  v_status text;
  v_current public.worker_vacations%ROWTYPE;
  v_next_vac public.worker_vacations%ROWTYPE;
  v_scheduled numeric(10,4);
  v_year int := extract(year FROM v_today)::int;
  v_weekdays integer[];
  v_cutoff date;
  v_assignment uuid;
  v_current_assignments integer;
  v_unassigned_movements integer;
  v_unassigned_days numeric(10,4);
  v_reconciliation boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO v_worker FROM public.workers WHERE id = p_worker_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Worker was not found'; END IF;
  IF NOT public.can_access_entity(v_worker.organization_entity_id, 'vacations.view') THEN
    RAISE EXCEPTION 'Permission denied: vacations.view is required in this entity';
  END IF;

  v_is_pending_hire := (v_worker.hire_date IS NOT NULL AND v_worker.hire_date > v_today);
  v_assignment := public.resolve_vacation_assignment(p_worker_id, p_assignment_id);

  v_balance := public.worker_vacation_balance(p_worker_id, v_assignment);

  SELECT coalesce(sum(amount), 0) INTO v_accrued_this
  FROM public.worker_vacation_movements m
  WHERE m.worker_id = p_worker_id AND m.movement_type = 'ACCRUAL' AND m.accrual_year = v_year
    AND public.worker_vacation_row_in_contract(p_worker_id, v_assignment, m.assignment_id);

  SELECT coalesce(-sum(amount), 0) INTO v_consumed_this
  FROM public.worker_vacation_movements m
  WHERE m.worker_id = p_worker_id AND m.movement_type IN ('VACATION_USAGE','REVERSAL')
    AND extract(year FROM m.effective_date)::int = v_year
    AND public.worker_vacation_row_in_contract(p_worker_id, v_assignment, m.assignment_id);

  IF v_is_pending_hire THEN
    v_calc := jsonb_build_object('calculated', 0, 'working_days_month', 0);
    v_next := 0;
    v_projected := least(24, v_balance);
  ELSE
    v_calc := public.calculate_worker_vacation_accrual(p_worker_id, v_year, extract(month FROM v_today)::int, v_assignment);
    v_next := (v_calc->>'calculated')::numeric;
    v_projected := least(24, v_balance + v_next);
  END IF;

  v_status := CASE
    WHEN v_balance >= 24 THEN 'LIMIT_REACHED'
    WHEN v_balance + v_next > 24 THEN 'NEAR_LIMIT'
    ELSE 'NORMAL'
  END;

  SELECT * INTO v_current FROM public.worker_vacations v
    WHERE v.worker_id = p_worker_id AND v.status <> 'CANCELLED'
      AND v.start_date <= v_today AND v.end_date >= v_today
      AND public.worker_vacation_row_in_contract(p_worker_id, v_assignment, v.assignment_id)
    ORDER BY v.start_date DESC LIMIT 1;

  SELECT * INTO v_next_vac FROM public.worker_vacations v
    WHERE v.worker_id = p_worker_id AND v.status <> 'CANCELLED' AND v.start_date > v_today
      AND public.worker_vacation_row_in_contract(p_worker_id, v_assignment, v.assignment_id)
    ORDER BY v.start_date ASC LIMIT 1;

  SELECT coalesce(sum(v.charged_days), 0) INTO v_scheduled FROM public.worker_vacations v
    WHERE v.worker_id = p_worker_id AND v.status <> 'CANCELLED' AND v.start_date > v_today
      AND public.worker_vacation_row_in_contract(p_worker_id, v_assignment, v.assignment_id);

  v_weekdays := public.worker_vacation_weekdays_on(p_worker_id, v_today, v_assignment);
  SELECT max(m.effective_date) INTO v_cutoff FROM public.worker_vacation_movements m
    WHERE m.worker_id = p_worker_id AND m.movement_type = 'INITIAL_BALANCE'
      AND public.worker_vacation_row_in_contract(p_worker_id, v_assignment, m.assignment_id);

  SELECT count(*) INTO v_current_assignments
  FROM public.worker_position_assignments a
  WHERE a.worker_id = p_worker_id AND a.is_current = true AND a.end_date IS NULL;

  SELECT count(*), coalesce(sum(m.amount), 0)
  INTO v_unassigned_movements, v_unassigned_days
  FROM public.worker_vacation_movements m
  WHERE m.worker_id = p_worker_id AND m.assignment_id IS NULL;

  v_reconciliation := v_current_assignments > 1 AND v_unassigned_movements > 0;

  RETURN jsonb_build_object(
    'worker_id', p_worker_id,
    'assignment_id', v_assignment,
    'is_pending_hire', v_is_pending_hire,
    'hire_date', v_worker.hire_date,
    'reconciliation_required', v_reconciliation,
    'unassigned_movements', v_unassigned_movements,
    'unassigned_days', round(v_unassigned_days, 4),
    'balance', v_balance,
    'accrued_this_year', v_accrued_this,
    'consumed_this_year', v_consumed_this,
    'next_accrual', v_next,
    'next_accrual_working_days', nullif(v_calc->>'working_days_month','')::numeric(10,2),
    'projected_balance', v_projected,
    'unaccredited_projection', greatest(0, round(v_balance + v_next - 24, 4)),
    'status', v_status,
    'scheduled_future_days', v_scheduled,
    'free_balance', v_balance,
    'current_vacation_end', v_current.end_date,
    'current_vacation_return', CASE WHEN v_current.id IS NOT NULL THEN v_current.end_date + 1 ELSE NULL END,
    'next_vacation_start', v_next_vac.start_date,
    'next_vacation_end', v_next_vac.end_date,
    'opening_cutoff', v_cutoff,
    'has_schedule', v_weekdays IS NOT NULL AND coalesce(array_length(v_weekdays,1),0) > 0,
    'has_half_day_saturday', public.worker_vacation_saturday_is_half_day(p_worker_id, v_today, v_assignment)
  );
END;
$$;

DROP FUNCTION IF EXISTS public.register_worker_vacation(uuid, date, date, text, uuid, uuid);
CREATE OR REPLACE FUNCTION public.register_worker_vacation(
  p_worker_id uuid,
  p_start_date date,
  p_end_date date,
  p_notes text DEFAULT NULL,
  p_request_id uuid DEFAULT NULL,
  p_assignment_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_worker public.workers%ROWTYPE;
  v_today date := public.cuba_current_date();
  v_natural int;
  v_charged numeric(10,4);
  v_balance numeric(10,4);
  v_existing public.worker_vacations%ROWTYPE;
  v_id uuid;
  v_status text;
  v_assignment uuid;
  v_d date;
  v_dow int;
  v_weekdays integer[];
  v_is_employed boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL THEN RAISE EXCEPTION 'Las fechas de inicio y fin son obligatorias'; END IF;

  SELECT * INTO v_worker FROM public.workers WHERE id = p_worker_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Worker was not found'; END IF;
  IF NOT public.can_access_entity(v_worker.organization_entity_id, 'vacations.manage') THEN
    RAISE EXCEPTION 'Permission denied: vacations.manage is required in this entity';
  END IF;

  IF v_worker.hire_date IS NOT NULL AND v_worker.hire_date > v_today THEN
    RAISE EXCEPTION 'No se pueden registrar vacaciones hasta la fecha de incorporación del trabajador (%).',
      to_char(v_worker.hire_date, 'DD/MM/YYYY');
  END IF;

  v_assignment := public.resolve_vacation_assignment(p_worker_id, p_assignment_id);

  PERFORM pg_advisory_xact_lock(hashtextextended('worker_vacation:' || p_worker_id::text || ':' || coalesce(v_assignment::text, 'null'), 0));

  IF p_request_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.worker_vacations
    WHERE worker_id = p_worker_id AND request_id = p_request_id;
    IF FOUND THEN
      RETURN jsonb_build_object('status','exists','vacation_id',v_existing.id,'charged_days',v_existing.charged_days);
    END IF;
  END IF;

  IF p_end_date < p_start_date THEN RAISE EXCEPTION 'La fecha final no puede ser anterior a la inicial'; END IF;
  v_natural := (p_end_date - p_start_date) + 1;
  IF v_natural > 15 THEN RAISE EXCEPTION 'El período no puede superar 15 días naturales'; END IF;

  v_charged := 0;
  FOR v_d IN SELECT * FROM generate_series(p_start_date, p_end_date, interval '1 day') LOOP
    v_dow := extract(isodow FROM v_d)::int;
    IF v_dow = 7 THEN
      CONTINUE;
    END IF;
    v_weekdays := public.worker_vacation_weekdays_on(p_worker_id, v_d, v_assignment);
    v_is_employed := public.worker_vacation_is_employed_on(p_worker_id, v_d);
    IF v_dow = any(v_weekdays) AND v_is_employed THEN
      IF v_dow = 6 AND public.worker_vacation_saturday_is_half_day(p_worker_id, v_d, v_assignment) THEN
        v_charged := v_charged + 0.5;
      ELSE
        v_charged := v_charged + 1.0;
      END IF;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM public.worker_vacations v
    WHERE v.worker_id = p_worker_id AND v.status <> 'CANCELLED'
      AND public.worker_vacation_row_in_contract(p_worker_id, v_assignment, v.assignment_id)
      AND p_start_date <= v.end_date AND p_end_date >= v.start_date
  ) THEN
    RAISE EXCEPTION 'El período se solapa con vacaciones ya registradas para este contrato' USING errcode = '23505';
  END IF;

  IF coalesce(v_worker.employment_status, '') <> 'active' AND p_start_date > v_today THEN
    RAISE EXCEPTION 'No se pueden registrar vacaciones futuras para un trabajador inactivo';
  END IF;

  v_balance := public.worker_vacation_balance(p_worker_id, v_assignment);
  IF v_charged > v_balance THEN
    RAISE EXCEPTION 'Saldo insuficiente: el contrato dispone de % días y el período consumiría % días',
      to_char(v_balance, 'FM999990.00'), v_charged USING errcode = '23514';
  END IF;

  v_status := CASE WHEN p_start_date <= v_today THEN 'TAKEN' ELSE 'SCHEDULED' END;

  INSERT INTO public.worker_vacations (
    company_client_id, organization_entity_id, worker_id, assignment_id, start_date, end_date,
    natural_days, sundays_count, charged_days, status, notes, request_id, created_by
  ) VALUES (
    v_worker.company_client_id, v_worker.organization_entity_id, p_worker_id, v_assignment, p_start_date, p_end_date,
    v_natural, (SELECT count(*) FROM generate_series(p_start_date, p_end_date, interval '1 day') g(d) WHERE extract(isodow FROM g.d)::int = 7),
    v_charged, v_status, nullif(btrim(coalesce(p_notes, '')), ''), p_request_id, auth.uid()
  ) RETURNING id INTO v_id;

  INSERT INTO public.worker_vacation_movements (
    company_client_id, organization_entity_id, worker_id, assignment_id, movement_type, amount, calculated_amount,
    effective_date, vacation_id, description, created_by
  ) VALUES (
    v_worker.company_client_id, v_worker.organization_entity_id, p_worker_id, v_assignment, 'VACATION_USAGE', -v_charged, -v_charged,
    p_start_date, v_id,
    format('Vacaciones %s a %s (%s días descontados)', to_char(p_start_date, 'DD/MM/YYYY'), to_char(p_end_date, 'DD/MM/YYYY'), v_charged),
    auth.uid()
  );

  RETURN jsonb_build_object('status','created','vacation_id',v_id,'assignment_id',v_assignment,'natural_days',v_natural,'charged_days',v_charged,'balance', round(v_balance - v_charged, 4));
END;
$$;

DROP FUNCTION IF EXISTS public.entity_vacation_overview(uuid);
CREATE OR REPLACE FUNCTION public.entity_vacation_overview(p_entity_id uuid)
RETURNS TABLE(
  worker_id uuid,
  assignment_id uuid,
  full_name text,
  area_name text,
  job_name text,
  position_name text,
  balance numeric,
  next_accrual numeric,
  projected_balance numeric,
  status text,
  scheduled_future_days numeric,
  current_vacation_end date,
  next_vacation_start date,
  has_schedule boolean,
  active_vacation boolean,
  reconciliation_required boolean,
  has_half_day_saturday boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_today date := public.cuba_current_date();
  w record;
  a record;
  s jsonb;
  v_weekdays integer[];
  v_has_assignment boolean;
  v_reconciliation boolean;
  v_half_sat boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (
    public.can_access_entity(p_entity_id, 'vacations.view')
    OR public.can_access_entity(p_entity_id, 'vacations.manage')
  ) THEN
    RAISE EXCEPTION 'Permission denied: vacations.view is required in this entity';
  END IF;

  FOR w IN
    SELECT wk.*
    FROM public.workers wk
    WHERE wk.organization_entity_id = p_entity_id
      AND wk.employment_status = 'active'
      AND (wk.hire_date IS NULL OR wk.hire_date <= v_today)
    ORDER BY wk.first_surname, wk.first_name
  LOOP
    BEGIN
      v_has_assignment := false;
      FOR a IN
        SELECT a2.id AS assignment_id, a2.position_id AS position_id
        FROM public.worker_position_assignments a2
        WHERE a2.worker_id = w.id
          AND a2.is_current = true
          AND a2.start_date <= v_today
          AND (a2.end_date IS NULL OR a2.end_date >= v_today)
        ORDER BY a2.start_date
      LOOP
        v_has_assignment := true;
        PERFORM public.run_worker_vacation_catchup(w.id, a.assignment_id);
        s := public.worker_vacation_summary(w.id, a.assignment_id);
        worker_id := w.id;
        assignment_id := a.assignment_id;
        full_name := btrim(w.first_name || ' ' || w.first_surname || ' ' || coalesce(w.second_surname, ''));
        SELECT ar.name INTO area_name
        FROM public.organization_positions p
        JOIN public.organization_jobs j ON j.id = p.job_id
        JOIN public.organization_areas ar ON ar.id = j.area_id
        WHERE p.id = a.position_id;
        SELECT j.name INTO job_name
        FROM public.organization_positions p
        JOIN public.organization_jobs j ON j.id = p.job_id
        WHERE p.id = a.position_id;
        SELECT p.name INTO position_name
        FROM public.organization_positions p WHERE p.id = a.position_id;
        balance := (s->>'balance')::numeric;
        next_accrual := (s->>'next_accrual')::numeric;
        projected_balance := (s->>'projected_balance')::numeric;
        status := s->>'status';
        scheduled_future_days := (s->>'scheduled_future_days')::numeric;
        current_vacation_end := (s->>'current_vacation_end')::date;
        next_vacation_start := (s->>'next_vacation_start')::date;
        v_weekdays := public.worker_vacation_weekdays_on(w.id, v_today, a.assignment_id);
        has_schedule := v_weekdays IS NOT NULL AND coalesce(array_length(v_weekdays, 1), 0) > 0;
        active_vacation := current_vacation_end IS NOT NULL;
        v_reconciliation := coalesce((s->>'reconciliation_required')::boolean, false);
        reconciliation_required := v_reconciliation;
        v_half_sat := public.position_saturday_is_half_day(a.position_id);
        has_half_day_saturday := v_half_sat;
        RETURN NEXT;
      END LOOP;

      IF NOT v_has_assignment THEN
        PERFORM public.run_worker_vacation_catchup(w.id, NULL);
        s := public.worker_vacation_summary(w.id, NULL);
        worker_id := w.id;
        assignment_id := NULL;
        full_name := btrim(w.first_name || ' ' || w.first_surname || ' ' || coalesce(w.second_surname, ''));
        area_name := NULL; job_name := NULL; position_name := NULL;
        balance := (s->>'balance')::numeric;
        next_accrual := (s->>'next_accrual')::numeric;
        projected_balance := (s->>'projected_balance')::numeric;
        status := s->>'status';
        scheduled_future_days := (s->>'scheduled_future_days')::numeric;
        current_vacation_end := (s->>'current_vacation_end')::date;
        next_vacation_start := (s->>'next_vacation_start')::date;
        v_weekdays := public.worker_vacation_weekdays_on(w.id, v_today, NULL);
        has_schedule := v_weekdays IS NOT NULL AND coalesce(array_length(v_weekdays, 1), 0) > 0;
        active_vacation := current_vacation_end IS NOT NULL;
        v_reconciliation := coalesce((s->>'reconciliation_required')::boolean, false);
        reconciliation_required := v_reconciliation;
        has_half_day_saturday := false;
        RETURN NEXT;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      worker_id := w.id;
      assignment_id := NULL;
      full_name := btrim(w.first_name || ' ' || w.first_surname || ' ' || coalesce(w.second_surname, ''));
      area_name := NULL; job_name := NULL; position_name := NULL;
      balance := 0; next_accrual := 0; projected_balance := 0;
      status := 'ERROR: ' || SQLERRM;
      scheduled_future_days := 0; current_vacation_end := NULL; next_vacation_start := NULL;
      has_schedule := false; active_vacation := false; reconciliation_required := false;
      has_half_day_saturday := false;
      RETURN NEXT;
    END;
  END LOOP;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.vacation_count_working_days(uuid, date, date, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vacation_count_working_days(uuid, date, date, boolean, uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.vacation_target_annual(uuid, integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vacation_target_annual(uuid, integer, uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.calculate_worker_vacation_accrual(uuid, integer, integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calculate_worker_vacation_accrual(uuid, integer, integer, uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.vacation_post_accrual_internal(uuid, integer, integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vacation_post_accrual_internal(uuid, integer, integer, uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.worker_vacation_summary(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.worker_vacation_summary(uuid, uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.register_worker_vacation(uuid, date, date, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_worker_vacation(uuid, date, date, text, uuid, uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.entity_vacation_overview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.entity_vacation_overview(uuid) TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 3. PRENÓMINA: SÁBADO <= 4h = 0.5 DÍA (MAX WORKED DAYS & ABSENCES)
-------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prenomina_refresh_workers(p_period_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
    v_period public.prenomina_periods%ROWTYPE;
    v_month_start date;
    v_month_end date;
    v_added integer := 0;
BEGIN
    SELECT * INTO v_period FROM public.prenomina_periods WHERE id = p_period_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Período de prenómina no encontrado'; END IF;
    IF NOT public.can_access_entity(v_period.organization_entity_id, 'prenomina.manage') THEN
        RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
    END IF;
    IF v_period.status <> 'BORRADOR' THEN
        RAISE EXCEPTION 'La prenómina está cerrada y no puede actualizarse';
    END IF;

    v_month_start := make_date(v_period.period_year, v_period.period_month, 1);
    v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;

    UPDATE public.prenomina_worker_entries e
    SET
        salary_scale_amount = COALESCE(
            CASE WHEN sg.id IS NOT NULL
                 THEN (
                   SELECT pr.eff_scale_amount
                   FROM public.prenomina_prorated_scale_salary(
                     sg.id,
                     win.eff_start,
                     win.eff_end,
                     calc.proposed_days,
                     COALESCE(p.daily_hours, 8)
                   ) pr
                 )
                 ELSE NULL END,
            c.salary_amount
        ),
        salary_currency = COALESCE(
            CASE WHEN sg.id IS NOT NULL
                 THEN (SELECT r.currency_code FROM public.resolve_salary_group_value(sg.id, win.eff_end) r)
                 ELSE NULL END,
            c.salary_currency_code,
            'CUP'
        ),
        workday_hours = p.daily_hours,
        employment_start_date_snapshot = tn.start_date,
        tenure_reference_date = v_month_end,
        tenure_years = tn.years,
        tenure_months = tn.months_rem,
        tenure_total_months = CASE WHEN tn.years IS NULL THEN NULL ELSE (tn.years * 12 + tn.months_rem)::numeric(10,2) END,
        tenure_band_id = band.id,
        tenure_band_label = CASE
            WHEN band.id IS NOT NULL THEN
              CASE
                WHEN band.to_months IS NULL THEN 'Desde ' || trim(to_char(band.from_months, 'FM999999990')) || ' meses'
                ELSE trim(to_char(band.from_months, 'FM999999990')) || '–' || trim(to_char(band.to_months, 'FM999999990')) || ' meses'
              END
            WHEN tn.start_date IS NOT NULL AND (COALESCE(tn.years, 0) * 12 + COALESCE(tn.months_rem, 0)) < COALESCE((
              SELECT min(tmin.from_months) FROM public.tenure_payment_scales tmin
              WHERE tmin.organization_entity_id = v_period.organization_entity_id AND tmin.is_active = true
            ), 0) THEN 'Menos del tramo inicial (0 CUP)'
            ELSE NULL
        END,
        tenure_base_amount = COALESCE(band.amount, 0),
        tenure_status = CASE
            WHEN tn.start_date IS NULL THEN 'NO_START_DATE'
            WHEN band.id IS NOT NULL THEN 'OK'
            WHEN (COALESCE(tn.years, 0) * 12 + COALESCE(tn.months_rem, 0)) < COALESCE((
              SELECT min(tmin.from_months) FROM public.tenure_payment_scales tmin
              WHERE tmin.organization_entity_id = v_period.organization_entity_id AND tmin.is_active = true
            ), 0) THEN 'OK'
            ELSE 'NO_BAND'
        END,
        has_masters_degree_snapshot = coalesce(w.has_masters_degree, false),
        has_doctorate_degree_snapshot = coalesce(w.has_doctorate_degree, false),
        academic_category = ac.res->>'category',
        academic_monthly_amount = CASE WHEN ac.res->>'amount' IS NULL THEN NULL ELSE (ac.res->>'amount')::numeric END,
        academic_status = CASE
            WHEN ac.res->>'category' IS NULL THEN 'OK'
            WHEN ac.res->>'amount' IS NULL THEN 'NOT_CONFIGURED'
            ELSE 'OK' END,
        cla_day_enabled = CASE WHEN coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_day_enabled, false) ELSE false END,
        cla_day_hourly_rate = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_day_enabled, false) THEN j.cla_day_hourly_rate ELSE NULL END,
        cla_night_enabled = CASE WHEN coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_night_enabled, false) ELSE false END,
        cla_night1_start = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        cla_night1_end = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        cla_night1_hourly_rate = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        cla_night2_start = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        cla_night2_end = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        cla_night2_hourly_rate = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        period_active_start = win.eff_start,
        period_active_end = win.eff_end,
        max_worked_days = win.max_active_days,
        absence_days_in_period = calc.absence_days,
        proposed_worked_days = calc.proposed_days,
        worked_days = CASE
            WHEN NOT e.worked_days_manual THEN calc.proposed_days
            ELSE LEAST(e.worked_days, win.max_active_days)
        END,
        updated_at = now()
    FROM public.workers w
    JOIN public.worker_position_assignments a ON a.id = e.assignment_id
    JOIN public.organization_positions p ON p.id = a.position_id AND p.organization_entity_id = w.organization_entity_id
    LEFT JOIN public.organization_jobs j ON j.id = p.job_id
    LEFT JOIN public.salary_groups sg ON sg.id = j.salary_group_id
    LEFT JOIN LATERAL (
        SELECT
            c1.id,
            c1.salary_amount,
            c1.salary_currency_code,
            c1.is_current,
            c1.end_date,
            c1.actual_end_date,
            ct.code AS contract_type_code
        FROM public.employment_contracts c1
        JOIN public.employment_contract_types ct ON ct.id = c1.contract_type_id
        WHERE (
            c1.assignment_id = a.id
            OR (c1.assignment_id IS NULL AND c1.worker_id = a.worker_id AND a.is_current = true)
        )
        ORDER BY
            CASE WHEN c1.assignment_id = a.id THEN 0 ELSE 1 END ASC,
            c1.is_current DESC,
            c1.start_date DESC,
            c1.created_at DESC
        LIMIT 1
    ) c ON true
    LEFT JOIN LATERAL (
        SELECT ep.hire_date, ep.separation_date
        FROM public.worker_employment_periods ep
        WHERE ep.worker_id = w.id
          AND ep.hire_date <= v_month_end
          AND (ep.separation_date IS NULL OR ep.separation_date >= GREATEST(v_month_start, a.start_date))
        ORDER BY ep.hire_date DESC
        LIMIT 1
    ) ep ON true
    CROSS JOIN LATERAL (
        SELECT
            GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)) AS eff_start,
            LEAST(
                v_month_end,
                COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_month_end),
                COALESCE(c.actual_end_date, v_month_end),
                CASE
                    WHEN c.id IS NOT NULL
                     AND COALESCE(c.is_current, false) = true
                     AND upper(btrim(COALESCE(c.contract_type_code, ''))) = 'DETERMINADO'
                     AND c.end_date IS NOT NULL
                    THEN c.end_date
                    ELSE v_month_end
                END
            ) AS eff_end,
            GREATEST(
                0,
                (
                    SELECT COALESCE(SUM(public.position_weekday_day_weight(a.position_id, extract(isodow from g.d)::int, true)), 0)
                    FROM generate_series(
                        GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)),
                        LEAST(
                            v_month_end,
                            COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_month_end),
                            COALESCE(c.actual_end_date, v_month_end),
                            CASE
                                WHEN c.id IS NOT NULL
                                 AND COALESCE(c.is_current, false) = true
                                 AND upper(btrim(COALESCE(c.contract_type_code, ''))) = 'DETERMINADO'
                                 AND c.end_date IS NOT NULL
                                THEN c.end_date
                                ELSE v_month_end
                            END
                        ),
                        interval '1 day'
                    ) AS g(d)
                    WHERE GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)) <= LEAST(
                            v_month_end,
                            COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_month_end),
                            COALESCE(c.actual_end_date, v_month_end),
                            CASE
                                WHEN c.id IS NOT NULL
                                 AND COALESCE(c.is_current, false) = true
                                 AND upper(btrim(COALESCE(c.contract_type_code, ''))) = 'DETERMINADO'
                                 AND c.end_date IS NOT NULL
                                THEN c.end_date
                                ELSE v_month_end
                            END
                        )
                )
            )::numeric(10,2) AS max_active_days
    ) win
    CROSS JOIN LATERAL (
        SELECT
            coalesce(ab.cnt, 0)::numeric(10,2) AS absence_days,
            GREATEST(0, win.max_active_days - coalesce(ab.cnt, 0))::numeric(10,2) AS proposed_days
        FROM (
            SELECT COALESCE(SUM(public.position_weekday_day_weight(a.position_id, extract(isodow from g.d)::int, true)), 0) AS cnt
            FROM generate_series(win.eff_start, win.eff_end, interval '1 day') AS g(d)
            WHERE win.eff_start <= win.eff_end
              AND (
                EXISTS (
                    SELECT 1 FROM public.worker_medical_certificates mc
                    WHERE mc.worker_id = w.id
                      AND g.d::date >= mc.start_date
                      AND g.d::date <= GREATEST(mc.start_date, (mc.return_date - 1))
                )
                OR EXISTS (
                    SELECT 1 FROM public.worker_vacations vv
                    WHERE vv.worker_id = w.id
                      AND vv.status <> 'CANCELLED'
                      AND g.d::date >= vv.start_date
                      AND g.d::date <= vv.end_date
                )
              )
        ) ab
    ) calc
    LEFT JOIN LATERAL (
        SELECT s.sd AS start_date,
               CASE WHEN s.sd IS NOT NULL AND s.sd <= v_month_end THEN date_part('year', age(v_month_end, s.sd))::int END AS years,
               CASE WHEN s.sd IS NOT NULL AND s.sd <= v_month_end THEN date_part('month', age(v_month_end, s.sd))::int END AS months_rem
        FROM (SELECT COALESCE(w.employment_start_date, ep.hire_date, w.hire_date) AS sd) s
    ) tn ON true
    LEFT JOIN LATERAL (
        SELECT t.* FROM public.tenure_payment_scales t
        WHERE tn.years IS NOT NULL AND t.organization_entity_id = v_period.organization_entity_id AND t.is_active = true
          AND (tn.years * 12 + tn.months_rem) >= t.from_months
          AND (t.to_months IS NULL OR (tn.years * 12 + tn.months_rem) < t.to_months)
        ORDER BY t.from_months DESC LIMIT 1
    ) band ON true
    LEFT JOIN LATERAL (
        SELECT public.resolve_academic_category_payment_for_flags(
            v_period.organization_entity_id,
            coalesce(w.has_masters_degree, false),
            coalesce(w.has_doctorate_degree, false)
        ) AS res
    ) ac ON true
    WHERE e.period_id = v_period.id
      AND e.worker_id = w.id;

    DELETE FROM public.prenomina_worker_entries e
    WHERE e.period_id = v_period.id
      AND (
        (e.assignment_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.worker_position_assignments va
            JOIN public.organization_positions vp ON vp.id = va.position_id
            JOIN public.workers vw ON vw.id = va.worker_id
            LEFT JOIN LATERAL (
                SELECT
                    c1.id,
                    c1.is_current,
                    c1.end_date,
                    c1.actual_end_date,
                    ct.code AS contract_type_code
                FROM public.employment_contracts c1
                JOIN public.employment_contract_types ct ON ct.id = c1.contract_type_id
                WHERE (
                    c1.assignment_id = va.id
                    OR (c1.assignment_id IS NULL AND c1.worker_id = va.worker_id AND va.is_current = true)
                )
                ORDER BY
                    CASE WHEN c1.assignment_id = va.id THEN 0 ELSE 1 END ASC,
                    c1.is_current DESC,
                    c1.start_date DESC,
                    c1.created_at DESC
                LIMIT 1
            ) vc ON true
            WHERE va.id = e.assignment_id
              AND vp.organization_entity_id = e.organization_entity_id
              AND (vw.hire_date IS NULL OR vw.hire_date <= v_month_end)
              AND va.start_date <= v_month_end
              AND (COALESCE(va.end_date, va.scheduled_separation_date) IS NULL OR COALESCE(va.end_date, va.scheduled_separation_date) >= v_month_start)
              AND NOT (
                vc.id IS NOT NULL
                AND public.prenomina_contract_is_expired(
                    vc.contract_type_code,
                    vc.is_current,
                    vc.end_date,
                    vc.actual_end_date,
                    COALESCE(va.end_date, va.scheduled_separation_date),
                    v_month_start,
                    v_month_end
                )
              )
        ))
        OR
        (e.assignment_id IS NULL AND NOT EXISTS (
            SELECT 1 FROM public.worker_position_assignments va
            JOIN public.organization_positions vp ON vp.id = va.position_id
            JOIN public.workers vw ON vw.id = va.worker_id
            LEFT JOIN LATERAL (
                SELECT
                    c1.id,
                    c1.is_current,
                    c1.end_date,
                    c1.actual_end_date,
                    ct.code AS contract_type_code
                FROM public.employment_contracts c1
                JOIN public.employment_contract_types ct ON ct.id = c1.contract_type_id
                WHERE (
                    c1.assignment_id = va.id
                    OR (c1.assignment_id IS NULL AND c1.worker_id = va.worker_id AND va.is_current = true)
                )
                ORDER BY
                    CASE WHEN c1.assignment_id = va.id THEN 0 ELSE 1 END ASC,
                    c1.is_current DESC,
                    c1.start_date DESC,
                    c1.created_at DESC
                LIMIT 1
            ) vc ON true
            WHERE va.worker_id = e.worker_id
              AND vp.organization_entity_id = e.organization_entity_id
              AND (vw.hire_date IS NULL OR vw.hire_date <= v_month_end)
              AND va.start_date <= v_month_end
              AND (COALESCE(va.end_date, va.scheduled_separation_date) IS NULL OR COALESCE(va.end_date, va.scheduled_separation_date) >= v_month_start)
              AND NOT (
                vc.id IS NOT NULL
                AND public.prenomina_contract_is_expired(
                    vc.contract_type_code,
                    vc.is_current,
                    vc.end_date,
                    vc.actual_end_date,
                    COALESCE(va.end_date, va.scheduled_separation_date),
                    v_month_start,
                    v_month_end
                )
              )
        ))
      );

    INSERT INTO public.prenomina_worker_entries (
        period_id, organization_entity_id, worker_id, assignment_id, employment_contract_id,
        worker_name_snapshot, identification_snapshot, area_name_snapshot, job_name_snapshot, position_name_snapshot,
        salary_group_id, salary_group_sequence, salary_scale_id, salary_scale_amount, salary_currency, workday_hours,
        worked_days, period_active_start, period_active_end, max_worked_days, absence_days_in_period, proposed_worked_days, worked_days_manual,
        employment_start_date_snapshot, tenure_reference_date, tenure_years, tenure_months, tenure_total_months,
        tenure_band_id, tenure_band_label, tenure_base_amount, tenure_status,
        has_masters_degree_snapshot, has_doctorate_degree_snapshot, academic_category,
        academic_status, academic_monthly_amount,
        cla_day_enabled, cla_day_hourly_rate, cla_night_enabled,
        cla_night1_start, cla_night1_end, cla_night1_hourly_rate,
        cla_night2_start, cla_night2_end, cla_night2_hourly_rate
    )
    SELECT v_period.id, v_period.organization_entity_id, w.id, a.id, c.id,
        trim(concat_ws(' ', w.first_name, w.first_surname, w.second_surname)), w.identification,
        ar.name, j.name, p.name, sg.id, sg.sequence_number, sg.salary_scale_id,
        COALESCE(
            CASE WHEN sg.id IS NOT NULL
                 THEN (
                   SELECT pr.eff_scale_amount
                   FROM public.prenomina_prorated_scale_salary(
                     sg.id,
                     win.eff_start,
                     win.eff_end,
                     calc.proposed_days,
                     COALESCE(p.daily_hours, 8)
                   ) pr
                 )
                 ELSE NULL END,
            c.salary_amount
        ),
        COALESCE(
            CASE WHEN sg.id IS NOT NULL
                 THEN (SELECT r.currency_code FROM public.resolve_salary_group_value(sg.id, win.eff_end) r)
                 ELSE NULL END,
            c.salary_currency_code,
            'CUP'
        ),
        p.daily_hours,
        calc.proposed_days, win.eff_start, win.eff_end, win.max_active_days, calc.absence_days, calc.proposed_days, false,
        tn.start_date, v_month_end, tn.years, tn.months_rem,
        CASE WHEN tn.years IS NULL THEN NULL ELSE (tn.years * 12 + tn.months_rem)::numeric(10,2) END,
        band.id,
        CASE
            WHEN band.id IS NOT NULL THEN
              CASE
                WHEN band.to_months IS NULL THEN 'Desde ' || trim(to_char(band.from_months, 'FM999999990')) || ' meses'
                ELSE trim(to_char(band.from_months, 'FM999999990')) || '–' || trim(to_char(band.to_months, 'FM999999990')) || ' meses'
              END
            WHEN tn.start_date IS NOT NULL AND (COALESCE(tn.years, 0) * 12 + COALESCE(tn.months_rem, 0)) < COALESCE((
              SELECT min(tmin.from_months) FROM public.tenure_payment_scales tmin
              WHERE tmin.organization_entity_id = v_period.organization_entity_id AND tmin.is_active = true
            ), 0) THEN 'Menos del tramo inicial (0 CUP)'
            ELSE NULL
        END,
        COALESCE(band.amount, 0),
        CASE
            WHEN tn.start_date IS NULL THEN 'NO_START_DATE'
            WHEN band.id IS NOT NULL THEN 'OK'
            WHEN (COALESCE(tn.years, 0) * 12 + COALESCE(tn.months_rem, 0)) < COALESCE((
              SELECT min(tmin.from_months) FROM public.tenure_payment_scales tmin
              WHERE tmin.organization_entity_id = v_period.organization_entity_id AND tmin.is_active = true
            ), 0) THEN 'OK'
            ELSE 'NO_BAND'
        END,
        coalesce(w.has_masters_degree, false), coalesce(w.has_doctorate_degree, false),
        ac.res->>'category',
        CASE WHEN ac.res->>'category' IS NULL THEN 'OK'
             WHEN ac.res->>'amount' IS NULL THEN 'NOT_CONFIGURED'
             ELSE 'OK' END,
        CASE WHEN ac.res->>'amount' IS NULL THEN NULL ELSE (ac.res->>'amount')::numeric END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_day_enabled, false) ELSE false END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_day_enabled, false) THEN j.cla_day_hourly_rate ELSE NULL END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_night_enabled, false) ELSE false END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END
    FROM public.workers w
    JOIN public.worker_position_assignments a ON a.worker_id = w.id
    JOIN public.organization_positions p ON p.id = a.position_id AND p.organization_entity_id = w.organization_entity_id
    LEFT JOIN public.organization_jobs j ON j.id = p.job_id
    LEFT JOIN public.organization_areas ar ON ar.id = j.area_id
    LEFT JOIN public.salary_groups sg ON sg.id = j.salary_group_id
    LEFT JOIN LATERAL (
        SELECT
            c1.id,
            c1.salary_amount,
            c1.salary_currency_code,
            c1.is_current,
            c1.end_date,
            c1.actual_end_date,
            ct.code AS contract_type_code
        FROM public.employment_contracts c1
        JOIN public.employment_contract_types ct ON ct.id = c1.contract_type_id
        WHERE (
            c1.assignment_id = a.id
            OR (c1.assignment_id IS NULL AND c1.worker_id = a.worker_id AND a.is_current = true)
        )
        ORDER BY
            CASE WHEN c1.assignment_id = a.id THEN 0 ELSE 1 END ASC,
            c1.is_current DESC,
            c1.start_date DESC,
            c1.created_at DESC
        LIMIT 1
    ) c ON true
    LEFT JOIN LATERAL (
        SELECT ep.hire_date, ep.separation_date
        FROM public.worker_employment_periods ep
        WHERE ep.worker_id = w.id
          AND ep.hire_date <= v_month_end
          AND (ep.separation_date IS NULL OR ep.separation_date >= GREATEST(v_month_start, a.start_date))
        ORDER BY ep.hire_date DESC
        LIMIT 1
    ) ep ON true
    CROSS JOIN LATERAL (
        SELECT
            GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)) AS eff_start,
            LEAST(
                v_month_end,
                COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_month_end),
                COALESCE(c.actual_end_date, v_month_end),
                CASE
                    WHEN c.id IS NOT NULL
                     AND COALESCE(c.is_current, false) = true
                     AND upper(btrim(COALESCE(c.contract_type_code, ''))) = 'DETERMINADO'
                     AND c.end_date IS NOT NULL
                    THEN c.end_date
                    ELSE v_month_end
                END
            ) AS eff_end,
            GREATEST(
                0,
                (
                    SELECT COALESCE(SUM(public.position_weekday_day_weight(a.position_id, extract(isodow from g.d)::int, true)), 0)
                    FROM generate_series(
                        GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)),
                        LEAST(
                            v_month_end,
                            COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_month_end),
                            COALESCE(c.actual_end_date, v_month_end),
                            CASE
                                WHEN c.id IS NOT NULL
                                 AND COALESCE(c.is_current, false) = true
                                 AND upper(btrim(COALESCE(c.contract_type_code, ''))) = 'DETERMINADO'
                                 AND c.end_date IS NOT NULL
                                THEN c.end_date
                                ELSE v_month_end
                            END
                        ),
                        interval '1 day'
                    ) AS g(d)
                    WHERE GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)) <= LEAST(
                            v_month_end,
                            COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_month_end),
                            COALESCE(c.actual_end_date, v_month_end),
                            CASE
                                WHEN c.id IS NOT NULL
                                 AND COALESCE(c.is_current, false) = true
                                 AND upper(btrim(COALESCE(c.contract_type_code, ''))) = 'DETERMINADO'
                                 AND c.end_date IS NOT NULL
                                THEN c.end_date
                                ELSE v_month_end
                            END
                        )
                )
            )::numeric(10,2) AS max_active_days
    ) win
    CROSS JOIN LATERAL (
        SELECT
            coalesce(ab.cnt, 0)::numeric(10,2) AS absence_days,
            GREATEST(0, win.max_active_days - coalesce(ab.cnt, 0))::numeric(10,2) AS proposed_days
        FROM (
            SELECT COALESCE(SUM(public.position_weekday_day_weight(a.position_id, extract(isodow from g.d)::int, true)), 0) AS cnt
            FROM generate_series(win.eff_start, win.eff_end, interval '1 day') AS g(d)
            WHERE win.eff_start <= win.eff_end
              AND (
                EXISTS (
                    SELECT 1 FROM public.worker_medical_certificates mc
                    WHERE mc.worker_id = w.id
                      AND g.d::date >= mc.start_date
                      AND g.d::date <= GREATEST(mc.start_date, (mc.return_date - 1))
                )
                OR EXISTS (
                    SELECT 1 FROM public.worker_vacations vv
                    WHERE vv.worker_id = w.id
                      AND vv.status <> 'CANCELLED'
                      AND g.d::date >= vv.start_date
                      AND g.d::date <= vv.end_date
                )
              )
        ) ab
    ) calc
    LEFT JOIN LATERAL (
        SELECT s.sd AS start_date,
               CASE WHEN s.sd IS NOT NULL AND s.sd <= v_month_end THEN date_part('year', age(v_month_end, s.sd))::int END AS years,
               CASE WHEN s.sd IS NOT NULL AND s.sd <= v_month_end THEN date_part('month', age(v_month_end, s.sd))::int END AS months_rem
        FROM (SELECT COALESCE(w.employment_start_date, ep.hire_date, w.hire_date) AS sd) s
    ) tn ON true
    LEFT JOIN LATERAL (
        SELECT t.* FROM public.tenure_payment_scales t
        WHERE tn.years IS NOT NULL AND t.organization_entity_id = v_period.organization_entity_id AND t.is_active = true
          AND (tn.years * 12 + tn.months_rem) >= t.from_months
          AND (t.to_months IS NULL OR (tn.years * 12 + tn.months_rem) < t.to_months)
        ORDER BY t.from_months DESC LIMIT 1
    ) band ON true
    LEFT JOIN LATERAL (
        SELECT public.resolve_academic_category_payment_for_flags(
            v_period.organization_entity_id,
            coalesce(w.has_masters_degree, false),
            coalesce(w.has_doctorate_degree, false)
        ) AS res
    ) ac ON true
    WHERE w.organization_entity_id = v_period.organization_entity_id
      AND (w.hire_date IS NULL OR w.hire_date <= v_month_end)
      AND (ep.hire_date IS NULL OR ep.hire_date <= v_month_end)
      AND a.start_date <= v_month_end
      AND (COALESCE(a.end_date, a.scheduled_separation_date) IS NULL OR COALESCE(a.end_date, a.scheduled_separation_date) >= v_month_start)
      AND NOT (
        c.id IS NOT NULL
        AND public.prenomina_contract_is_expired(
            c.contract_type_code,
            c.is_current,
            c.end_date,
            c.actual_end_date,
            COALESCE(a.end_date, a.scheduled_separation_date),
            v_month_start,
            v_month_end
        )
      )
      AND win.eff_start <= win.eff_end
      AND NOT EXISTS (
        SELECT 1 FROM public.prenomina_worker_entries x
        WHERE x.period_id = v_period.id AND x.assignment_id = a.id
      );

    GET DIAGNOSTICS v_added = ROW_COUNT;
    PERFORM public.prenomina_recalc_entry(e.id) FROM public.prenomina_worker_entries e WHERE e.period_id = v_period.id;
    RETURN v_added;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prenomina_upsert_inputs(
  p_entry_id uuid,
  p_worked_days numeric,
  p_salary_scale_amount numeric,
  p_workday_hours numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entry public.prenomina_worker_entries%ROWTYPE;
  v_period public.prenomina_periods%ROWTYPE;
  v_month_start date;
  v_month_end date;
  v_days_in_month numeric;
  v_max_active_days numeric;
  v_asgn_start date;
  v_asgn_end date;
  v_hire_date date;
  v_sep_date date;
  v_eff_start date;
  v_eff_end date;
  v_position_id uuid;
BEGIN
  SELECT * INTO v_entry FROM public.prenomina_worker_entries WHERE id = p_entry_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registro de prenómina no encontrado'; END IF;
  SELECT * INTO v_period FROM public.prenomina_periods WHERE id = v_entry.period_id;
  IF NOT public.can_access_entity(v_period.organization_entity_id, 'prenomina.manage') THEN
    RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
  END IF;
  IF v_period.status <> 'BORRADOR' THEN
    RAISE EXCEPTION 'La prenómina está cerrada y no puede editarse';
  END IF;
  IF coalesce(p_worked_days, 0) < 0 THEN
    RAISE EXCEPTION 'Los días trabajados no pueden ser negativos';
  END IF;

  v_month_start := make_date(v_period.period_year, v_period.period_month, 1);
  v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;
  v_days_in_month := extract(day from v_month_end)::numeric;

  IF coalesce(p_worked_days, 0) > v_days_in_month THEN
    RAISE EXCEPTION 'Los días trabajados (%) no pueden superar los días del mes (%)',
      p_worked_days, v_days_in_month;
  END IF;

  IF v_entry.assignment_id IS NOT NULL THEN
    SELECT a.start_date, COALESCE(a.end_date, a.scheduled_separation_date), a.position_id
      INTO v_asgn_start, v_asgn_end, v_position_id
    FROM public.worker_position_assignments a
    WHERE a.id = v_entry.assignment_id;
  END IF;

  SELECT ep.hire_date, ep.separation_date
    INTO v_hire_date, v_sep_date
  FROM public.worker_employment_periods ep
  WHERE ep.worker_id = v_entry.worker_id
    AND ep.hire_date <= coalesce(v_asgn_end, v_month_end)
    AND (ep.separation_date IS NULL OR ep.separation_date >= coalesce(v_asgn_start, v_month_start))
  ORDER BY ep.hire_date DESC
  LIMIT 1;

  IF v_hire_date IS NULL THEN
    SELECT w.hire_date INTO v_hire_date FROM public.workers w WHERE w.id = v_entry.worker_id;
  END IF;

  v_eff_start := greatest(v_month_start, coalesce(v_asgn_start, v_hire_date, v_month_start));
  v_eff_end := least(v_month_end, coalesce(v_asgn_end, v_sep_date, v_month_end));
  
  IF v_eff_start > v_eff_end THEN
    v_max_active_days := 0;
  ELSE
    SELECT COALESCE(SUM(public.position_weekday_day_weight(v_position_id, extract(isodow from g.d)::int, true)), 0)::numeric(10,2)
    INTO v_max_active_days
    FROM generate_series(v_eff_start, v_eff_end, interval '1 day') g(d);
  END IF;

  IF coalesce(p_worked_days, 0) > v_max_active_days THEN
    RAISE EXCEPTION 'Los días trabajados (%) no pueden superar los días de alta del trabajador en el período (%)',
      p_worked_days, v_max_active_days;
  END IF;

  IF p_salary_scale_amount IS NOT NULL AND p_salary_scale_amount < 0 THEN
    RAISE EXCEPTION 'El salario escala no puede ser negativo';
  END IF;
  IF p_workday_hours IS NOT NULL AND p_workday_hours <= 0 THEN
    RAISE EXCEPTION 'La jornada debe ser mayor que cero';
  END IF;

  UPDATE public.prenomina_worker_entries SET
    worked_days = coalesce(p_worked_days, 0),
    worked_days_manual = (coalesce(p_worked_days, 0) <> coalesce(proposed_worked_days, -1)),
    max_worked_days = v_max_active_days,
    period_active_start = v_eff_start,
    period_active_end = v_eff_end,
    salary_scale_amount = p_salary_scale_amount,
    workday_hours = p_workday_hours,
    updated_at = now()
  WHERE id = p_entry_id;

  PERFORM public.prenomina_recalc_entry(p_entry_id);
END;
$function$;


-------------------------------------------------------------------------------
-- 4. ANEXO 14B (entity_staffing_export): TENURE SCALE AMOUNT & TOTAL COLUMN
-------------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.entity_staffing_export(uuid);
CREATE OR REPLACE FUNCTION public.entity_staffing_export(p_entity_id uuid)
 RETURNS TABLE(
   area_id uuid, area_name text, job_id uuid, job_name text,
   position_id uuid, position_name text, occupational_category text,
   worker_id uuid, worker_name text, gender_code text, identification text,
   preparation_level text, salary_group_sequence integer, salary numeric,
   cla_amount numeric, tenure_amount numeric, academic_amount numeric,
   academic_category text, service_start date, has_masters_degree boolean, has_doctorate_degree boolean
 )
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
 AS $function$
begin
  if not public.can_access_entity(p_entity_id, 'workers.view')
     and not public.can_access_entity(p_entity_id, 'workers.manage') then
    raise exception 'No tiene permiso para exportar la plantilla de esta entidad';
  end if;

  return query
  with occ as (
    select
      p.id as position_id,
      w.id as worker_id,
      nullif(btrim(concat_ws(' ', w.first_name, w.first_surname, w.second_surname)), '') as worker_name,
      w.identification,
      case
        when g.code = 'male' then 'M'
        when g.code = 'female' then 'F'
        else g.code
      end as gender_code,
      el.name as preparation_level,
      w.hire_date,
      coalesce(w.employment_start_date, w.hire_date) as service_start_date,
      coalesce(w.has_masters_degree, false) as has_masters_degree,
      coalesce(w.has_doctorate_degree, false) as has_doctorate_degree,
      ac.res->>'category' as academic_category,
      case
        when ac.res->>'category' is null then null
        else (ac.res->>'amount')::numeric
      end as academic_amount,
      row_number() over (
        partition by p.id
        order by w.first_surname nulls last, w.second_surname nulls last,
                 w.first_name nulls last, w.id
      ) as rn
    from public.organization_positions p
    join public.worker_position_assignments a
      on a.position_id = p.id
     AND a.is_current = true AND a.start_date <= public.cuba_current_date() AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
    join public.workers w
      on w.id = a.worker_id
     and w.employment_status = 'active'
    left join public.genders g          on g.id  = w.gender_id
    left join public.education_levels el on el.id = w.education_level_id
    left join lateral (
      select public.resolve_academic_category_payment_for_flags(
        p_entity_id,
        coalesce(w.has_masters_degree, false),
        coalesce(w.has_doctorate_degree, false)
      ) as res
    ) ac on true
    where p.organization_entity_id = p_entity_id
      and p.is_active = true
  ),
  occ_count as (
    select oc.position_id, count(*)::int as c
    from occ oc
    group by oc.position_id
  ),
  applicable_scale as (
    select public.resolve_salary_scale_for_entity(p_entity_id) as scale_id
  )
  select
    a.id    as area_id,
    a.name  as area_name,
    j.id    as job_id,
    j.name  as job_name,
    p.id    as position_id,
    p.name  as position_name,
    oc.name as occupational_category,
    o.worker_id,
    o.worker_name,
    o.gender_code,
    o.identification,
    o.preparation_level,
    sg.sequence_number as salary_group_sequence,
    case
      when sg.salary_scale_id is not null
           and sg.salary_scale_id = (select scale_id from applicable_scale)
        then (select v.amount from public.resolve_salary_group_value(sg.id) v)
      else null
    end as salary,
    null::numeric as cla_amount,
    CASE
      WHEN o.worker_id IS NOT NULL
           AND o.service_start_date IS NOT NULL
           AND o.service_start_date <= public.cuba_current_date()
           AND EXISTS (
             SELECT 1
             FROM public.tenure_payment_scales t0
             WHERE t0.organization_entity_id = p_entity_id
               AND t0.is_active = true
           ) THEN
        COALESCE((
          SELECT t.amount
          FROM public.tenure_payment_scales t
          WHERE t.organization_entity_id = p_entity_id
            AND t.is_active = true
            AND (date_part('year', age(public.cuba_current_date(), o.service_start_date)) * 12 + date_part('month', age(public.cuba_current_date(), o.service_start_date))) >= t.from_months
            AND (t.to_months IS NULL OR (date_part('year', age(public.cuba_current_date(), o.service_start_date)) * 12 + date_part('month', age(public.cuba_current_date(), o.service_start_date))) < t.to_months)
          ORDER BY t.from_months DESC
          LIMIT 1
        ), 0::numeric)
      ELSE NULL::numeric
    END as tenure_amount,
    o.academic_amount,
    o.academic_category,
    o.service_start_date as service_start,
    coalesce(o.has_masters_degree, false) as has_masters_degree,
    coalesce(o.has_doctorate_degree, false) as has_doctorate_degree
  from public.organization_positions p
  join public.organization_jobs j on j.id = p.job_id
  left join public.organization_areas a on a.id = j.area_id
  left join public.occupational_categories oc on oc.id = j.occupational_category_id
  left join public.salary_groups sg on sg.id = j.salary_group_id
  left join occ_count cc on cc.position_id = p.id
  cross join lateral generate_series(
    1, greatest(coalesce(p.authorized_quantity, 0), coalesce(cc.c, 0))
  ) as i
  left join occ o on o.position_id = p.id and o.rn = i
  where p.organization_entity_id = p_entity_id
    and p.is_active = true
  order by
    coalesce(a.hierarchy_order, 2147483647), a.name,
    coalesce(j.hierarchy_order, 2147483647), j.name,
    coalesce(p.position_order, 2147483647), p.name,
    (o.worker_id is null),
    o.worker_name,
    p.id, i;
end;
$function$
;

REVOKE EXECUTE ON FUNCTION public.entity_staffing_export(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.entity_staffing_export(uuid) TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 5. CONTRACT RETRIBUTION COMPONENTS & FORMALIZED CONDITIONS (DESCRIPTION-ONLY)
-------------------------------------------------------------------------------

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
        v_amount := COALESCE(nullif(v_item.value->>'amount', '')::numeric, 0);
      EXCEPTION WHEN others THEN
        v_amount := 0;
      END;

      INSERT INTO public.employment_contract_compensation_components (
        employment_contract_id, component_type, description, amount, display_order
      ) VALUES (
        p_contract_id, v_type, v_desc, round(v_amount, 2), v_item.ordinality
      );
      v_count := v_count + 1;
    END LOOP;
  END IF;

  v_total := COALESCE(v_contract.salary_amount, 0);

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
    'components_total', 0,
    'total_compensation_snapshot', v_total
  );
END $$;


CREATE OR REPLACE FUNCTION public.create_contract_addendum(
  p_worker_id uuid,
  p_changes jsonb,
  p_reason_code text default null,
  p_reason text default null,
  p_effective_date date default null,
  p_notes text default null,
  p_source_type text default null,
  p_source_id uuid default null,
  p_salary_history_id uuid default null,
  p_addendum_type text default null,
  p_signature_date date default null,
  p_signature_place text default null,
  p_representative_assignment_id uuid default null,
  p_require_formalized boolean default false,
  p_components jsonb default null,
  p_total_before numeric default null,
  p_total_after numeric default null,
  p_target_contract_id uuid default null
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_worker public.workers%ROWTYPE;
  v_contract public.employment_contracts%ROWTYPE;
  v_conditions jsonb;
  v_existing public.contract_addendums%ROWTYPE;
  v_addendum_id uuid;
  v_item jsonb;
  v_field text;
  v_code text;
  v_before numeric;
  v_after numeric;
  v_salary numeric;
  v_prev_additional text;
  v_prev_abnormal text;
  v_prev_other text;
  v_new_additional text;
  v_new_abnormal text;
  v_new_other text;
  v_components_count integer := 0;
  v_checklist jsonb;
  v_blocking text[];
  v_status text;
  v_type text;
  v_number integer;
  v_prev_payment uuid;
  v_currency text;
  v_today date := public.cuba_current_date();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  IF p_worker_id IS NULL THEN
    RAISE EXCEPTION 'El trabajador es obligatorio';
  END IF;

  SELECT * INTO v_worker FROM public.workers WHERE id = p_worker_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trabajador no encontrado';
  END IF;

  IF NOT public.can_access_entity(v_worker.organization_entity_id, 'workers.manage') THEN
    RAISE EXCEPTION 'No tiene permiso para gestionar anexos de esta entidad';
  END IF;

  IF p_target_contract_id IS NOT NULL THEN
    SELECT * INTO v_contract FROM public.employment_contracts
    WHERE id = public.resolve_worker_target_contract(p_worker_id, p_target_contract_id)
    FOR UPDATE;
  ELSE
    SELECT * INTO v_contract FROM public.employment_contracts
    WHERE worker_id = p_worker_id AND is_current = true
    ORDER BY start_date DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El trabajador no tiene un contrato vigente sobre el que formalizar el anexo';
  END IF;

  IF p_source_type IS NOT NULL AND p_source_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.contract_addendums
    WHERE employment_contract_id = v_contract.id
      AND source_type = p_source_type
      AND source_id = p_source_id;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'status', 'ALREADY_EXISTS',
        'addendum_id', v_existing.id,
        'addendum_number', v_existing.addendum_number,
        'addendum_status', v_existing.status,
        'total_after', v_existing.total_after
      );
    END IF;
  END IF;

  IF p_changes IS NULL OR jsonb_typeof(p_changes) <> 'array' OR jsonb_array_length(p_changes) = 0 THEN
    RAISE EXCEPTION 'Un anexo debe contener al menos un cambio de condiciones';
  END IF;

  v_code := nullif(btrim(coalesce(p_reason_code, '')), '');

  IF p_source_type IN ('MANUAL', 'MANUAL_COMPENSATION_CHANGE') THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_changes)
    LOOP
      v_field := upper(btrim(coalesce(v_item->>'field_code', '')));
      IF v_field IN ('AREA', 'JOB', 'POSITION', 'SALARY_GROUP', 'SALARY', 'OCCUPATIONAL_CATEGORY') THEN
        RAISE EXCEPTION 'El campo % no puede modificarse desde un anexo manual: use Cambiar de puesto o la escala salarial', v_field;
      END IF;
    END LOOP;
  END IF;

  v_type := CASE
    WHEN p_addendum_type IS NOT NULL THEN p_addendum_type
    WHEN v_code = 'SALARY_CHANGE' THEN 'SALARY_CHANGE_ADDENDUM'
    ELSE 'CONTRACT_VARIATION_ADDENDUM'
  END;

  IF v_type NOT IN ('SALARY_CHANGE_ADDENDUM', 'CONTRACT_VARIATION_ADDENDUM') THEN
    RAISE EXCEPTION 'El tipo de anexo no es válido';
  END IF;

  v_conditions := public.contract_formalized_conditions(v_contract.id);
  v_salary := nullif(v_conditions->>'salary_amount', '')::numeric;
  v_prev_additional := COALESCE(nullif(btrim(v_conditions->>'additional_payment'), ''), 'No aplica');
  v_prev_abnormal := COALESCE(nullif(btrim(v_conditions->>'abnormal_conditions'), ''), 'No aplica');
  v_prev_other := COALESCE(nullif(btrim(v_conditions->>'other_payment'), ''), 'No aplica');
  v_prev_payment := nullif(v_conditions->>'payment_method_id', '')::uuid;
  v_currency := COALESCE(nullif(v_conditions->>'currency_code', ''), 'CUP');

  IF p_components IS NOT NULL AND jsonb_typeof(p_components) = 'array' THEN
    SELECT 
      COALESCE(NULLIF(string_agg(btrim(value->>'description'), ', ' ORDER BY (value->>'display_order')::int, value->>'description') FILTER (WHERE upper(btrim(value->>'component_type')) = 'ADDITIONAL_PAYMENT'), ''), 'No aplica'),
      COALESCE(NULLIF(string_agg(btrim(value->>'description'), ', ' ORDER BY (value->>'display_order')::int, value->>'description') FILTER (WHERE upper(btrim(value->>'component_type')) = 'ABNORMAL_CONDITIONS'), ''), 'No aplica'),
      COALESCE(NULLIF(string_agg(btrim(value->>'description'), ', ' ORDER BY (value->>'display_order')::int, value->>'description') FILTER (WHERE upper(btrim(value->>'component_type')) = 'OTHER'), ''), 'No aplica')
    INTO v_new_additional, v_new_abnormal, v_new_other
    FROM jsonb_array_elements(p_components);

    v_before := COALESCE(v_salary, 0);
    v_after := COALESCE(v_salary, 0);
  ELSE
    v_before := p_total_before;
    v_after := p_total_after;
  END IF;

  INSERT INTO public.contract_addendums (
    company_client_id, organization_entity_id, worker_id, employment_contract_id,
    addendum_type, document_type_id, status, effective_date,
    reason_code, reason, notes, source_type, source_id, salary_history_id,
    total_before, total_after, currency_code, created_by
  ) VALUES (
    v_worker.company_client_id, v_worker.organization_entity_id, p_worker_id, v_contract.id,
    v_type, 'CONTRACT_ADDENDUM', 'PENDING_TEMPLATE',
    COALESCE(p_effective_date, v_today),
    v_code,
    nullif(btrim(coalesce(p_reason, '')), ''),
    nullif(btrim(coalesce(p_notes, '')), ''),
    nullif(btrim(coalesce(p_source_type, '')), ''),
    p_source_id,
    p_salary_history_id,
    v_before,
    v_after,
    v_currency,
    auth.uid()
  ) RETURNING id INTO v_addendum_id;

  v_number := public.assign_addendum_number(v_addendum_id);

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_changes)
  LOOP
    v_field := upper(btrim(coalesce(v_item->>'field_code', '')));
    IF v_field = '' THEN
      RAISE EXCEPTION 'Cada cambio del anexo necesita un código de campo';
    END IF;

    INSERT INTO public.employment_contract_addendum_changes (
      company_client_id, organization_entity_id, addendum_id, field_code,
      old_value, new_value, old_display_value, new_display_value,
      old_reference_id, new_reference_id, display_order
    ) VALUES (
      v_worker.company_client_id, v_worker.organization_entity_id, v_addendum_id, v_field,
      v_item->>'old_value',
      v_item->>'new_value',
      COALESCE(nullif(btrim(coalesce(v_item->>'old_display_value','')), ''), v_item->>'old_value'),
      COALESCE(nullif(btrim(coalesce(v_item->>'new_display_value','')), ''), v_item->>'new_value'),
      nullif(v_item->>'old_reference_id','')::uuid,
      nullif(v_item->>'new_reference_id','')::uuid,
      COALESCE((v_item->>'display_order')::integer, 0) + 1
    );
  END LOOP;

  IF p_components IS NOT NULL AND jsonb_typeof(p_components) = 'array' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_components)
    LOOP
      v_field := upper(btrim(coalesce(v_item->>'component_type', '')));
      IF v_field NOT IN ('ADDITIONAL_PAYMENT', 'ABNORMAL_CONDITIONS', 'OTHER') THEN
        RAISE EXCEPTION 'El tipo del concepto retributivo no es válido';
      END IF;
      IF btrim(coalesce(v_item->>'description', '')) = '' THEN
        RAISE EXCEPTION 'Cada concepto retributivo necesita una descripción';
      END IF;

      v_components_count := v_components_count + 1;

      INSERT INTO public.employment_contract_compensation_components (
        employment_contract_id, addendum_id, component_type, description, amount, display_order
      ) VALUES (
        v_contract.id, v_addendum_id, v_field,
        btrim(v_item->>'description'),
        0,
        COALESCE((v_item->>'display_order')::integer, v_components_count)
      );
    END LOOP;

    DELETE FROM public.employment_contract_addendum_changes
    WHERE addendum_id = v_addendum_id
      AND field_code IN ('ADDITIONAL_PAYMENT', 'ABNORMAL_CONDITIONS', 'OTHER_PAYMENT', 'TOTAL_COMPENSATION');

    IF v_prev_additional IS DISTINCT FROM v_new_additional THEN
      INSERT INTO public.employment_contract_addendum_changes (
        company_client_id, organization_entity_id, addendum_id, field_code,
        old_value, new_value, old_display_value, new_display_value, display_order
      ) VALUES (
        v_worker.company_client_id, v_worker.organization_entity_id, v_addendum_id, 'ADDITIONAL_PAYMENT',
        v_prev_additional, v_new_additional, v_prev_additional, v_new_additional, 13
      );
    END IF;

    IF v_prev_abnormal IS DISTINCT FROM v_new_abnormal THEN
      INSERT INTO public.employment_contract_addendum_changes (
        company_client_id, organization_entity_id, addendum_id, field_code,
        old_value, new_value, old_display_value, new_display_value, display_order
      ) VALUES (
        v_worker.company_client_id, v_worker.organization_entity_id, v_addendum_id, 'ABNORMAL_CONDITIONS',
        v_prev_abnormal, v_new_abnormal, v_prev_abnormal, v_new_abnormal, 14
      );
    END IF;

    IF v_prev_other IS DISTINCT FROM v_new_other THEN
      INSERT INTO public.employment_contract_addendum_changes (
        company_client_id, organization_entity_id, addendum_id, field_code,
        old_value, new_value, old_display_value, new_display_value, display_order
      ) VALUES (
        v_worker.company_client_id, v_worker.organization_entity_id, v_addendum_id, 'OTHER_PAYMENT',
        v_prev_other, v_new_other, v_prev_other, v_new_other, 15
      );
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.employment_contract_addendum_changes WHERE addendum_id = v_addendum_id) THEN
    RAISE EXCEPTION 'El anexo no contiene cambios reales de condiciones';
  END IF;

  UPDATE public.contract_addendums SET
    signature_date = p_signature_date,
    signature_place = nullif(btrim(coalesce(p_signature_place, '')), ''),
    updated_at = now()
  WHERE id = v_addendum_id;

  PERFORM public.capture_addendum_party_snapshot(
    v_addendum_id,
    p_representative_assignment_id,
    COALESCE(p_signature_date, COALESCE(p_effective_date, v_today))
  );

  UPDATE public.contract_addendums SET
    payment_method_id = (
      SELECT c.new_reference_id FROM public.employment_contract_addendum_changes c
      WHERE c.addendum_id = v_addendum_id AND c.field_code = 'PAYMENT_METHOD'
    ),
    previous_payment_method_id = CASE
      WHEN EXISTS (SELECT 1 FROM public.employment_contract_addendum_changes c
                   WHERE c.addendum_id = v_addendum_id AND c.field_code = 'PAYMENT_METHOD')
      THEN v_prev_payment
      ELSE NULL
    END,
    updated_at = now()
  WHERE id = v_addendum_id;

  v_checklist := public.pending_addendum_checklist(v_addendum_id);
  v_blocking := ARRAY(SELECT jsonb_array_elements_text(v_checklist->'blocking'));
  v_blocking := array_remove(v_blocking, NULL);

  IF array_length(v_blocking, 1) IS NULL THEN
    UPDATE public.contract_addendums
    SET status = 'FORMALIZED', formalized_by = auth.uid(), formalized_at = now(), updated_at = now()
    WHERE id = v_addendum_id;
    v_status := 'FORMALIZED';
  ELSE
    IF p_require_formalized THEN
      RAISE EXCEPTION 'No se puede formalizar el anexo. Datos pendientes: %',
        array_to_string(v_blocking, ' · ');
    END IF;
    v_status := 'PENDING_TEMPLATE';
  END IF;

  RETURN jsonb_build_object(
    'status', 'CREATED',
    'addendum_id', v_addendum_id,
    'addendum_number', v_number,
    'addendum_status', v_status,
    'employment_contract_id', v_contract.id,
    'changes', (SELECT count(*) FROM public.employment_contract_addendum_changes WHERE addendum_id = v_addendum_id),
    'components', v_components_count,
    'total_before', v_before,
    'total_after', v_after,
    'pending', to_jsonb(v_blocking)
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.contract_formalized_conditions(p_contract_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_contract public.employment_contracts%ROWTYPE;
  v_addendum record;
  v_change record;
  v_area_name text;
  v_job_name text;
  v_position_name text;
  v_position_code text;
  v_category text;
  v_work_location text;
  v_daily_hours numeric;
  v_weekly_hours numeric;
  v_monthly_hours numeric;
  v_break_minutes integer;
  v_work_schedule text;
  v_jornada text;
  v_group_id uuid;
  v_group_sequence integer;
  v_salary numeric;
  v_currency text;
  v_payment_id uuid;
  v_payment_name text;
  v_payment_schedule text;
  v_additional text := 'No aplica';
  v_abnormal text := 'No aplica';
  v_other text := 'No aplica';
  v_total numeric;
  v_components jsonb;
  v_applied jsonb := '[]'::jsonb;
  v_last_number integer;
  v_changed boolean := false;
  v_override_code text;
  v_override_break integer;
BEGIN
  IF auth.uid() IS NULL AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT * INTO v_contract FROM public.employment_contracts WHERE id = p_contract_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contrato no encontrado';
  END IF;

  IF coalesce(auth.role(), '') <> 'service_role' AND NOT (
    public.can_access_entity(v_contract.organization_entity_id, 'workers.view')
          OR public.can_access_entity(v_contract.organization_entity_id, 'workers.manage')) THEN
    RAISE EXCEPTION 'No tiene permiso para consultar este contrato';
  END IF;

  v_area_name := v_contract.area_name_snapshot;
  v_job_name := v_contract.job_name_snapshot;
  v_position_name := v_contract.position_name_snapshot;
  v_position_code := v_contract.position_code_snapshot;
  v_category := v_contract.occupational_category_snapshot;
  v_work_location := v_contract.work_location_snapshot;
  v_work_schedule := v_contract.work_schedule_snapshot;
  v_daily_hours := v_contract.daily_hours_snapshot;
  v_weekly_hours := v_contract.weekly_hours_snapshot;
  v_monthly_hours := v_contract.monthly_hours_snapshot;
  v_break_minutes := v_contract.break_minutes_snapshot;

  v_jornada := COALESCE(
    v_contract.work_jornada_snapshot,
    concat_ws(' · ',
      CASE WHEN v_daily_hours IS NOT NULL THEN public.format_hours_text(v_daily_hours) || ' h/día' END,
      CASE WHEN v_weekly_hours IS NOT NULL THEN public.format_hours_text(v_weekly_hours) || ' h/semana' END,
      CASE WHEN v_monthly_hours IS NOT NULL THEN public.format_hours_text(v_monthly_hours) || ' h/mes' END
    )
  );

  v_group_id := v_contract.salary_group_id;
  SELECT sequence_number INTO v_group_sequence FROM public.salary_groups WHERE id = v_group_id;
  v_salary := v_contract.salary_amount;
  v_currency := COALESCE(v_contract.salary_currency_code, 'CUP');

  v_payment_id := v_contract.payment_method_id;
  IF v_payment_id IS NOT NULL THEN
    SELECT name INTO v_payment_name FROM public.payment_methods WHERE id = v_payment_id;
  END IF;

  v_payment_schedule := nullif(btrim(coalesce(v_contract.payment_schedule_text, '')), '');

  v_components := public.contract_retribution_components(p_contract_id);
  SELECT 
    COALESCE(NULLIF(string_agg(btrim(value->>'description'), ', ' ORDER BY (value->>'display_order')::int, value->>'description') FILTER (WHERE upper(btrim(value->>'component_type')) = 'ADDITIONAL_PAYMENT'), ''), 'No aplica'),
    COALESCE(NULLIF(string_agg(btrim(value->>'description'), ', ' ORDER BY (value->>'display_order')::int, value->>'description') FILTER (WHERE upper(btrim(value->>'component_type')) = 'ABNORMAL_CONDITIONS'), ''), 'No aplica'),
    COALESCE(NULLIF(string_agg(btrim(value->>'description'), ', ' ORDER BY (value->>'display_order')::int, value->>'description') FILTER (WHERE upper(btrim(value->>'component_type')) = 'OTHER'), ''), 'No aplica')
  INTO v_additional, v_abnormal, v_other
  FROM jsonb_array_elements(v_components);

  v_total := COALESCE(v_contract.salary_amount, 0);

  FOR v_addendum IN
    SELECT a.id, a.addendum_number, a.effective_date
    FROM public.contract_addendums a
    WHERE a.employment_contract_id = p_contract_id
      AND a.status = 'FORMALIZED'
    ORDER BY a.effective_date, a.addendum_number NULLS FIRST, a.created_at
  LOOP
    v_changed := true;
    v_last_number := v_addendum.addendum_number;
    v_applied := v_applied || jsonb_build_array(jsonb_build_object(
      'addendum_id', v_addendum.id,
      'addendum_number', v_addendum.addendum_number,
      'effective_date', v_addendum.effective_date
    ));

    IF EXISTS (SELECT 1 FROM public.employment_contract_compensation_components cc WHERE cc.addendum_id = v_addendum.id) THEN
      SELECT 
        COALESCE(NULLIF(string_agg(btrim(cc.description), ', ' ORDER BY cc.display_order, cc.description) FILTER (WHERE upper(btrim(cc.component_type)) = 'ADDITIONAL_PAYMENT'), ''), 'No aplica'),
        COALESCE(NULLIF(string_agg(btrim(cc.description), ', ' ORDER BY cc.display_order, cc.description) FILTER (WHERE upper(btrim(cc.component_type)) = 'ABNORMAL_CONDITIONS'), ''), 'No aplica'),
        COALESCE(NULLIF(string_agg(btrim(cc.description), ', ' ORDER BY cc.display_order, cc.description) FILTER (WHERE upper(btrim(cc.component_type)) = 'OTHER'), ''), 'No aplica')
      INTO v_additional, v_abnormal, v_other
      FROM public.employment_contract_compensation_components cc
      WHERE cc.addendum_id = v_addendum.id;
    END IF;

    FOR v_change IN
      SELECT c.field_code, c.new_value, c.new_display_value, c.new_reference_id
      FROM public.employment_contract_addendum_changes c
      WHERE c.addendum_id = v_addendum.id
      ORDER BY c.display_order
    LOOP
      CASE v_change.field_code
        WHEN 'AREA' THEN v_area_name := v_change.new_value;
        WHEN 'JOB' THEN v_job_name := v_change.new_value;
        WHEN 'POSITION' THEN v_position_name := v_change.new_value;
        WHEN 'OCCUPATIONAL_CATEGORY' THEN v_category := v_change.new_value;
        WHEN 'SALARY_GROUP' THEN
          v_group_sequence := nullif(v_change.new_value, '')::integer;
          v_group_id := COALESCE(v_change.new_reference_id, v_group_id);
        WHEN 'SALARY' THEN
          v_salary := nullif(v_change.new_value, '')::numeric;
          IF v_change.new_display_value ~ ' [A-Z]{3}$' THEN
            v_currency := right(v_change.new_display_value, 3);
          END IF;
        WHEN 'WORK_LOCATION' THEN v_work_location := v_change.new_value;
        WHEN 'DAILY_HOURS' THEN v_daily_hours := nullif(v_change.new_value, '')::numeric;
        WHEN 'WEEKLY_HOURS' THEN v_weekly_hours := nullif(v_change.new_value, '')::numeric;
        WHEN 'MONTHLY_HOURS' THEN v_monthly_hours := nullif(v_change.new_value, '')::numeric;
        WHEN 'WORK_SCHEDULE' THEN v_work_schedule := v_change.new_value;
        WHEN 'PAYMENT_METHOD' THEN
          v_payment_id := v_change.new_reference_id;
          SELECT name INTO v_payment_name FROM public.payment_methods WHERE id = v_payment_id;
        WHEN 'PAYMENT_SCHEDULE' THEN
          v_payment_schedule := nullif(btrim(coalesce(v_change.new_value, '')), '');
        WHEN 'ADDITIONAL_PAYMENT' THEN 
          IF v_change.new_value IS NOT NULL AND v_change.new_value !~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_additional := v_change.new_value;
          END IF;
        WHEN 'ABNORMAL_CONDITIONS' THEN 
          IF v_change.new_value IS NOT NULL AND v_change.new_value !~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_abnormal := v_change.new_value;
          END IF;
        WHEN 'OTHER_PAYMENT' THEN 
          IF v_change.new_value IS NOT NULL AND v_change.new_value !~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_other := v_change.new_value;
          END IF;
        WHEN 'TOTAL_COMPENSATION' THEN NULL;
        ELSE NULL;
      END CASE;
    END LOOP;

    v_jornada := concat_ws(' · ',
      CASE WHEN v_daily_hours IS NOT NULL THEN public.format_hours_text(v_daily_hours) || ' h/día' END,
      CASE WHEN v_weekly_hours IS NOT NULL THEN public.format_hours_text(v_weekly_hours) || ' h/semana' END,
      CASE WHEN v_monthly_hours IS NOT NULL THEN public.format_hours_text(v_monthly_hours) || ' h/mes' END
    );
  END LOOP;

  SELECT NULL::text, pos.break_minutes INTO v_override_code, v_override_break
  FROM public.contract_addendums a
  JOIN public.employment_contract_addendum_changes c ON c.addendum_id = a.id
  JOIN public.organization_positions pos ON pos.id = c.new_reference_id
  WHERE a.employment_contract_id = p_contract_id
    AND a.status = 'FORMALIZED'
    AND c.field_code = 'POSITION'
    AND c.new_reference_id IS NOT NULL
  ORDER BY a.effective_date DESC, a.addendum_number DESC NULLS LAST, a.created_at DESC
  LIMIT 1;

  IF FOUND THEN
    v_position_code := v_override_code;
    v_break_minutes := v_override_break;
  END IF;

  RETURN jsonb_build_object(
    'employment_contract_id', p_contract_id,
    'worker_id', v_contract.worker_id,
    'organization_entity_id', v_contract.organization_entity_id,
    'contract_start_date', v_contract.start_date,
    'contract_end_date', v_contract.end_date,
    'contract_type_id', v_contract.contract_type_id,
    'has_formalized_addendums', v_changed,
    'applied_addendums', v_applied,
    'last_addendum_number', v_last_number,
    'area_name', v_area_name,
    'job_name', v_job_name,
    'position_name', v_position_name,
    'position_code', v_position_code,
    'occupational_category', v_category,
    'work_location', v_work_location,
    'work_schedule', v_work_schedule,
    'daily_hours', v_daily_hours,
    'weekly_hours', v_weekly_hours,
    'monthly_hours', v_monthly_hours,
    'break_minutes', v_break_minutes,
    'jornada', nullif(v_jornada, ''),
    'salary_group_id', v_group_id,
    'salary_group_sequence', v_group_sequence,
    'salary_amount', v_salary,
    'currency_code', v_currency,
    'payment_method_id', v_payment_id,
    'payment_method_name', v_payment_name,
    'payment_schedule', v_payment_schedule,
    'additional_payment', v_additional,
    'abnormal_conditions', v_abnormal,
    'other_payment', v_other,
    'total_compensation', v_salary,
    'components', v_components
  );
END $function$;

REVOKE EXECUTE ON FUNCTION public.contract_formalized_conditions(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.contract_formalized_conditions(uuid) TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 6. DOCUMENT VARIABLES DATA TYPE UPDATE
-------------------------------------------------------------------------------

UPDATE public.document_variables
SET data_type = 'text',
    description = 'Lista de conceptos adicionales formalizados (descripciones).'
WHERE key IN ('compensation.additional_payments', 'c.pagos_adic');

UPDATE public.document_variables
SET data_type = 'text',
    description = 'Lista de conceptos por condiciones anormales formalizados (descripciones).'
WHERE key IN ('compensation.abnormal_conditions_payments', 'c.cond_anorm');

UPDATE public.document_variables
SET data_type = 'text',
    description = 'Lista de otros pagos formalizados (descripciones).'
WHERE key IN ('compensation.other_payments', 'c.otros_pagos', 'addendum.new.other_payments', 'a.nue_otros');

COMMIT;
