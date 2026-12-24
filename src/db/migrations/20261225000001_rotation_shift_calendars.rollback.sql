-- =============================================================================
-- 20261225000001_rotation_shift_calendars.rollback.sql
-- Revierte por completo Fase B (calendarios de turnos rotativos)
-- Deja la base de datos exactamente como tras 20261224000001 (Fase A).
-- =============================================================================

BEGIN;

-- 1. Eliminar triggers de recálculo automático
DROP TRIGGER IF EXISTS trg_worker_medical_certificates_recalc_shifts ON public.worker_medical_certificates;
DROP TRIGGER IF EXISTS trg_worker_vacations_recalc_shifts ON public.worker_vacations;
DROP TRIGGER IF EXISTS trg_worker_assignments_recalc_shifts ON public.worker_position_assignments;
DROP TRIGGER IF EXISTS trg_position_rotation_versions_recalc_shifts ON public.position_rotation_versions;

-- 2. Restaurar register_worker_vacation previo (20261202000001)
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

REVOKE ALL ON FUNCTION public.register_worker_vacation(uuid, date, date, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_worker_vacation(uuid, date, date, text, uuid, uuid) TO authenticated, service_role;

-- 3. Eliminar RPCs públicas de Fase B
DROP FUNCTION IF EXISTS public.revert_position_shift_to_auto(uuid, date);
DROP FUNCTION IF EXISTS public.swap_position_shifts(uuid, uuid, text, boolean);
DROP FUNCTION IF EXISTS public.assign_position_shift_manual(uuid, date, uuid, timestamp without time zone, timestamp without time zone, text, boolean);
DROP FUNCTION IF EXISTS public.get_position_rotation_calendar(uuid, integer, integer);

-- 4. Eliminar funciones trigger y helpers internos de Fase B
DROP FUNCTION IF EXISTS public.trg_recalc_shifts_on_medical_certificate();
DROP FUNCTION IF EXISTS public.trg_recalc_shifts_on_vacation();
DROP FUNCTION IF EXISTS public.trg_recalc_shifts_on_assignment();
DROP FUNCTION IF EXISTS public.trg_recalc_shifts_on_rotation_version();
DROP FUNCTION IF EXISTS public.compute_position_month_hours(uuid, integer, integer);
DROP FUNCTION IF EXISTS public.recalculate_position_shifts_from(uuid, date, text, date);
DROP FUNCTION IF EXISTS public.generate_position_shifts(uuid, date, date, text);
DROP FUNCTION IF EXISTS public.compute_rotation_horizon(uuid, date);
DROP FUNCTION IF EXISTS public.is_worker_absent_for_shift(uuid, date, boolean, uuid);
DROP FUNCTION IF EXISTS public.is_worker_absent_for_shift(uuid, date, boolean);
DROP FUNCTION IF EXISTS public.rotation_shift_bounds_for_day(uuid, date, public.position_rotation_versions, time without time zone);
DROP FUNCTION IF EXISTS public.rotation_shift_bounds(date, time without time zone, time without time zone, time without time zone);
DROP FUNCTION IF EXISTS public.get_rotation_version_on(uuid, date);
DROP FUNCTION IF EXISTS public.write_rotation_audit_event(uuid, uuid, text, text, text, jsonb, jsonb);
DROP FUNCTION IF EXISTS public.is_rotation_shift_locked(uuid, timestamp without time zone, timestamp without time zone);

-- 5. Eliminar tabla position_shifts y su trigger
DROP TRIGGER IF EXISTS trg_position_shifts_before_write ON public.position_shifts;
DROP TABLE IF EXISTS public.position_shifts;
DROP FUNCTION IF EXISTS public.position_shifts_before_write();

COMMIT;
