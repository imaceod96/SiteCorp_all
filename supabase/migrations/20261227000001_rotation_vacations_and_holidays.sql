-- =============================================================================
-- MIGRATION: 20261227000001_rotation_vacations_and_holidays.sql
-- Fase D — Vacaciones y prenómina de días feriados para puestos ROTATIVO:
--   D1. En puestos ROTATIVO: lunes a sábado laborables completos (sábado = 1.0,
--       domingo = 0.0), sin exigir position_schedule_segments (has_schedule = true).
--       Puestos REGULAR 100% intactos.
--   D2. En prenómina HOLIDAY para puestos ROTATIVO: las horas salen de los turnos
--       reales en position_shifts (incluso domingos, independiente de day_weight);
--       0h => worked=false, pay_if_not_worked=false, sin pago (fila visible);
--       payable_days = 0; se respeta daily_hours_manual.
--   D3. Al cambiar el calendario se refrescan borradores ROTATION y HOLIDAY del
--       mes (respetando daily_hours_manual) y se emite advertencia si existe una
--       prenómina HOLIDAY CERRADA afectada.
--   Mantiene is_rotativo_schedule_enabled() = false.
-- =============================================================================
BEGIN;

-- =============================================================================
-- D1. Días laborables y sábados completos para puestos ROTATIVO
-- =============================================================================
CREATE OR REPLACE FUNCTION public.position_working_weekdays(p_position_id uuid)
 RETURNS integer[]
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM public.organization_positions op
      WHERE op.id = p_position_id
        AND COALESCE(op.schedule_mode, 'REGULAR') = 'ROTATIVO'
    ) THEN ARRAY[1, 2, 3, 4, 5, 6]
    ELSE (
      SELECT COALESCE(array_agg(DISTINCT day_of_week ORDER BY day_of_week), ARRAY[]::integer[])
      FROM public.position_schedule_segments
      WHERE position_id = p_position_id
    )
  END
$function$;

REVOKE ALL ON FUNCTION public.position_working_weekdays(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.position_working_weekdays(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.position_saturday_is_half_day(p_position_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM public.organization_positions op
      WHERE op.id = p_position_id
        AND COALESCE(op.schedule_mode, 'REGULAR') = 'ROTATIVO'
    ) THEN false
    ELSE (
      public.position_saturday_duration_minutes(p_position_id) > 0
      AND public.position_saturday_duration_minutes(p_position_id) <= 270
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.position_saturday_is_half_day(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.position_saturday_is_half_day(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.position_weekday_day_weight(
  p_position_id uuid,
  p_day_of_week integer,
  p_default_mon_fri boolean DEFAULT true
)
 RETURNS numeric(4,2)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM public.organization_positions op
      WHERE op.id = p_position_id
        AND COALESCE(op.schedule_mode, 'REGULAR') = 'ROTATIVO'
    ) THEN
      CASE
        WHEN p_day_of_week BETWEEN 1 AND 6 THEN 1.0::numeric(4,2)
        ELSE 0::numeric(4,2)
      END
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
$function$;

REVOKE ALL ON FUNCTION public.position_weekday_day_weight(uuid, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.position_weekday_day_weight(uuid, integer, boolean) TO authenticated, service_role;

-- =============================================================================
-- D2/D3. Helpers internos (SIN EXECUTE para PUBLIC/anon/authenticated)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.compute_assignment_holiday_shift_hours(
  p_position_id uuid,
  p_assignment_id uuid,
  p_holiday_date date
)
 RETURNS numeric(6,2)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT round(
    COALESCE(
      SUM(
        GREATEST(
          0,
          EXTRACT(
            EPOCH FROM (
              LEAST(ps.end_at, (p_holiday_date + 1)::timestamp)
              - GREATEST(ps.start_at, p_holiday_date::timestamp)
            )
          ) / 3600.0
        )
      ),
      0
    ),
    2
  )::numeric(6,2)
  FROM public.position_shifts ps
  WHERE ps.position_id = p_position_id
    AND ps.assignment_id = p_assignment_id
    AND ps.start_at < (p_holiday_date + 1)::timestamp
    AND ps.end_at > p_holiday_date::timestamp;
$function$;

REVOKE ALL ON FUNCTION public.compute_assignment_holiday_shift_hours(uuid, uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_assignment_holiday_shift_hours(uuid, uuid, date) TO service_role;

CREATE OR REPLACE FUNCTION public.closed_holiday_prenomina_warnings_for_position_dates(
  p_position_id uuid,
  p_dates date[]
)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'code', 'CLOSED_HOLIDAY_PRENOMINA',
        'message', format(
          'El feriado %s (%s) pertenece a una prenómina de feriados cerrada (%s). Revísala si el cambio afecta el pago.',
          to_char(q.holiday_date, 'DD/MM/YYYY'),
          q.holiday_name,
          q.period_name
        )
      )
      ORDER BY q.holiday_date ASC
    ),
    '[]'::jsonb
  )
  FROM (
    SELECT DISTINCT
      h.holiday_date,
      h.name AS holiday_name,
      p.name AS period_name
    FROM public.organization_positions op
    JOIN public.entity_annual_holidays h
      ON h.organization_entity_id = op.organization_entity_id
     AND h.holiday_date = ANY(COALESCE(p_dates, ARRAY[]::date[]))
    JOIN public.prenomina_periods p
      ON p.organization_entity_id = op.organization_entity_id
     AND p.period_type = 'HOLIDAY'
     AND p.status = 'CERRADA'
     AND p.period_year = h.holiday_year
     AND p.period_month = extract(month FROM h.holiday_date)::int
     AND (p.holiday_ids IS NULL OR h.id = ANY(p.holiday_ids))
    WHERE op.id = p_position_id
  ) q;
$function$;

REVOKE ALL ON FUNCTION public.closed_holiday_prenomina_warnings_for_position_dates(uuid, date[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.closed_holiday_prenomina_warnings_for_position_dates(uuid, date[]) TO service_role;

CREATE OR REPLACE FUNCTION public.closed_holiday_prenomina_warning_for_range(
  p_position_id uuid,
  p_from_date date,
  p_to_date date
)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'code', 'CLOSED_HOLIDAY_PRENOMINA',
        'message', format(
          'El feriado %s (%s) pertenece a una prenómina de feriados cerrada (%s). Revísala si el cambio afecta el pago.',
          to_char(q.holiday_date, 'DD/MM/YYYY'),
          q.holiday_name,
          q.period_name
        )
      )
      ORDER BY q.holiday_date ASC
    ),
    '[]'::jsonb
  )
  FROM (
    SELECT DISTINCT
      h.holiday_date,
      h.name AS holiday_name,
      p.name AS period_name
    FROM public.organization_positions op
    JOIN public.entity_annual_holidays h
      ON h.organization_entity_id = op.organization_entity_id
     AND h.holiday_date BETWEEN p_from_date AND (p_to_date + 1)
    JOIN public.prenomina_periods p
      ON p.organization_entity_id = op.organization_entity_id
     AND p.period_type = 'HOLIDAY'
     AND p.status = 'CERRADA'
     AND p.period_year = h.holiday_year
     AND p.period_month = extract(month FROM h.holiday_date)::int
     AND (p.holiday_ids IS NULL OR h.id = ANY(p.holiday_ids))
    WHERE op.id = p_position_id
      AND p_from_date IS NOT NULL
      AND p_to_date IS NOT NULL
  ) q;
$function$;

REVOKE ALL ON FUNCTION public.closed_holiday_prenomina_warning_for_range(uuid, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.closed_holiday_prenomina_warning_for_range(uuid, date, date) TO service_role;

-- =============================================================================
-- D2. Prenómina de feriados para puestos ROTATIVO (REGULAR intacto)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.prenomina_recalc_entry(p_entry_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entry public.prenomina_worker_entries%ROWTYPE;
  v_period public.prenomina_periods%ROWTYPE;
  v_divisor numeric := public.prenomina_monthly_hours_divisor();
  v_entity_scale_id uuid;
  v_seg_count integer := 0;
  v_prorated_scale numeric(14,2);
  v_eff_scale numeric(14,2);
  v_eff_currency text;
  v_hourly numeric(14,6);
  v_hours numeric(12,4);
  v_pay numeric(14,2);
  v_tenure_hourly numeric(14,6);
  v_tenure_pay numeric(14,2);
  v_acad_hourly numeric(14,6);
  v_acad_pay numeric(14,2);
  v_cla_day_hours numeric := 0;
  v_cla_day_pay numeric := 0;
  v_cla_n1_hours numeric := 0;
  v_cla_n1_pay numeric := 0;
  v_cla_n2_hours numeric := 0;
  v_cla_n2_pay numeric := 0;
  v_cla_total numeric := 0;
  v_p19 numeric := 0;
  v_p23 numeric := 0;
  v_total numeric(14,2);
  v_position_id uuid;
  v_is_rotativo_pos boolean := false;
  v_base_workday_hours numeric(6,2);
  v_sum_days numeric(10,2);
  v_sum_hours numeric(12,4);
  v_sum_scale numeric(14,2);
  v_sum_tenure numeric(14,2);
  v_sum_total numeric(14,2);
  -- ROTATION
  v_tn numeric(10,2);
  v_rn numeric(10,2);
  v_norm numeric(10,2);
  v_exc numeric(10,2);
  v_pct numeric(6,2);
  v_exc_pay numeric(14,2);
BEGIN
  SELECT * INTO v_entry FROM public.prenomina_worker_entries WHERE id = p_entry_id;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT * INTO v_period FROM public.prenomina_periods WHERE id = v_entry.period_id;

  IF COALESCE(v_period.period_type, 'REGULAR') = 'HOLIDAY' THEN
    IF v_entry.assignment_id IS NOT NULL THEN
      SELECT a.position_id, COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO'
      INTO v_position_id, v_is_rotativo_pos
      FROM public.worker_position_assignments a
      LEFT JOIN public.organization_positions p ON p.id = a.position_id
      WHERE a.id = v_entry.assignment_id;
    END IF;

    IF NOT COALESCE(v_is_rotativo_pos, false)
       AND NOT COALESCE(v_entry.holiday_worked, false)
       AND NOT COALESCE(v_entry.holiday_pay_if_not_worked, true) THEN
      DELETE FROM public.prenomina_worker_entries WHERE id = p_entry_id;
      RETURN;
    END IF;

    v_eff_scale := v_entry.salary_scale_amount;
    v_base_workday_hours := COALESCE(v_entry.workday_hours, 8);
    v_hourly := CASE
      WHEN COALESCE(v_eff_scale, 0) > 0 AND COALESCE(v_divisor, 0) > 0
        THEN round(v_eff_scale / v_divisor, 6)
      ELSE 0
    END;
    v_tenure_hourly := CASE
      WHEN COALESCE(v_entry.tenure_base_amount, 0) > 0 AND COALESCE(v_divisor, 0) > 0
        THEN round(v_entry.tenure_base_amount / v_divisor, 6)
      ELSE 0
    END;

    IF v_entry.assignment_id IS NOT NULL THEN
      SELECT a.position_id INTO v_position_id
      FROM public.worker_position_assignments a
      WHERE a.id = v_entry.assignment_id;
    END IF;

    UPDATE public.prenomina_holiday_entries he SET
      day_weight = calc.eff_weight,
      daily_hours = calc.eff_hours,
      payment_multiplier = CASE
        WHEN calc.is_worked THEN 2
        ELSE 1
      END,
      pay_if_not_worked = CASE
        WHEN calc.is_worked THEN true
        ELSE calc.pay_not_worked
      END,
      pay_tenure = CASE
        WHEN calc.is_worked THEN (v_entry.tenure_status = 'OK')
        ELSE false
      END,
      tenure_multiplier = CASE
        WHEN calc.is_worked AND v_entry.tenure_status = 'OK' THEN 2
        ELSE 1
      END,
      payable_days = CASE
        WHEN COALESCE(v_is_rotativo_pos, false) THEN 0::numeric(6,2)
        WHEN NOT calc.is_worked AND NOT calc.pay_not_worked THEN 0::numeric(6,2)
        WHEN calc.eff_hours <= 0 THEN 0::numeric(6,2)
        WHEN calc.is_manual AND v_base_workday_hours > 0 THEN
          round((calc.eff_hours / v_base_workday_hours) * (CASE WHEN calc.is_worked THEN 2 ELSE 1 END), 2)::numeric(6,2)
        WHEN NOT calc.is_worked AND calc.pay_not_worked THEN calc.eff_weight::numeric(6,2)
        ELSE (calc.eff_weight * 2)::numeric(6,2)
      END,
      payable_hours = CASE
        WHEN NOT calc.is_worked AND NOT calc.pay_not_worked THEN 0::numeric(10,4)
        WHEN NOT calc.is_worked AND calc.pay_not_worked THEN round(calc.eff_hours, 4)
        ELSE round(calc.eff_hours * 2, 4)
      END,
      scale_salary_payment = CASE
        WHEN NOT calc.is_worked AND NOT calc.pay_not_worked THEN 0::numeric(14,2)
        WHEN NOT calc.is_worked AND calc.pay_not_worked THEN round(round(calc.eff_hours, 4) * v_hourly, 2)
        ELSE round(round(calc.eff_hours * 2, 4) * v_hourly, 2)
      END,
      tenure_hours = CASE
        WHEN calc.is_worked AND v_entry.tenure_status = 'OK'
          THEN round(calc.eff_hours * 2, 4)
        ELSE 0::numeric(10,4)
      END,
      tenure_payment = CASE
        WHEN calc.is_worked AND v_entry.tenure_status = 'OK'
          THEN round(round(calc.eff_hours * 2, 4) * v_tenure_hourly, 2)
        ELSE 0::numeric(14,2)
      END,
      total_payment = round(
        (CASE
          WHEN NOT calc.is_worked AND NOT calc.pay_not_worked THEN 0::numeric(14,2)
          WHEN NOT calc.is_worked AND calc.pay_not_worked THEN round(round(calc.eff_hours, 4) * v_hourly, 2)
          ELSE round(round(calc.eff_hours * 2, 4) * v_hourly, 2)
        END)
        +
        (CASE
          WHEN calc.is_worked AND v_entry.tenure_status = 'OK'
            THEN round(round(calc.eff_hours * 2, 4) * v_tenure_hourly, 2)
          ELSE 0::numeric(14,2)
        END),
        2
      ),
      updated_at = now()
    FROM (
      SELECT
        h0.id,
        COALESCE(h0.worked, false) AS is_worked,
        COALESCE(h0.pay_if_not_worked, true) AS pay_not_worked,
        COALESCE(h0.daily_hours_manual, false) AS is_manual,
        CASE
          WHEN v_position_id IS NULL THEN
            CASE WHEN extract(isodow from h0.holiday_date)::int BETWEEN 1 AND 5 THEN 1.0::numeric(4,2) ELSE 0::numeric(4,2) END
          ELSE
            public.position_weekday_day_weight(v_position_id, extract(isodow from h0.holiday_date)::int, true)
        END AS eff_weight,
        CASE
          WHEN COALESCE(h0.daily_hours_manual, false) THEN GREATEST(0, COALESCE(h0.daily_hours, 0))::numeric(6,2)
          WHEN COALESCE(v_is_rotativo_pos, false) THEN
            public.compute_assignment_holiday_shift_hours(v_position_id, v_entry.assignment_id, h0.holiday_date)
          ELSE public.position_date_scheduled_hours(v_position_id, h0.holiday_date, v_base_workday_hours)
        END AS eff_hours
      FROM public.prenomina_holiday_entries h0
      WHERE h0.worker_entry_id = p_entry_id
    ) calc
    WHERE he.id = calc.id;

    SELECT
      COALESCE(sum(payable_days), 0),
      COALESCE(sum(payable_hours), 0),
      COALESCE(sum(scale_salary_payment), 0),
      COALESCE(sum(tenure_payment), 0),
      COALESCE(sum(total_payment), 0)
    INTO v_sum_days, v_sum_hours, v_sum_scale, v_sum_tenure, v_sum_total
    FROM public.prenomina_holiday_entries
    WHERE worker_entry_id = p_entry_id;

    UPDATE public.prenomina_worker_entries SET
      worked_days = v_sum_days,
      hourly_scale_rate = v_hourly,
      worked_hours = v_sum_hours,
      scale_salary_payment = v_sum_scale,
      tenure_hourly_rate = v_tenure_hourly,
      tenure_payment = v_sum_tenure,
      academic_hourly_rate = 0,
      academic_payment = 0,
      cla_day_hours = 0,
      cla_day_payment = 0,
      cla_night1_hours = 0,
      cla_night1_payment = 0,
      cla_night2_hours = 0,
      cla_night2_payment = 0,
      cla_total_payment = 0,
      night_payment_19_23 = 0,
      night_payment_23_07 = 0,
      total_night_payment = 0,
      total_payment = v_sum_total,
      updated_at = now()
    WHERE id = p_entry_id;

    RETURN;
  END IF;

  -- =========================================================================
  -- ROTATION period calculation (C4, C5, C6, C7)
  -- =========================================================================
  IF COALESCE(v_period.period_type, 'REGULAR') = 'ROTATION' THEN
    v_eff_scale := v_entry.salary_scale_amount;
    v_eff_currency := COALESCE(v_entry.salary_currency, 'CUP');

    IF v_entry.salary_group_id IS NOT NULL THEN
      SELECT ws.eff_scale_amount, ws.currency_code
      INTO v_prorated_scale, v_eff_currency
      FROM public.prenomina_rotation_weighted_scale_salary(
        v_entry.salary_group_id,
        v_entry.assignment_id,
        v_period.period_year,
        v_period.period_month,
        v_entry.salary_scale_amount,
        v_entry.salary_currency
      ) ws;
      IF v_prorated_scale IS NOT NULL THEN
        v_eff_scale := v_prorated_scale;
      END IF;
    END IF;

    v_tn := round(GREATEST(0, COALESCE(v_entry.theoretical_hours, 0) - COALESCE(v_entry.theoretical_holiday_hours, 0)), 2);
    v_rn := CASE
      WHEN v_entry.real_net_hours_override IS NOT NULL THEN round(GREATEST(0, v_entry.real_net_hours_override), 2)
      ELSE round(GREATEST(0, COALESCE(v_entry.real_hours, 0) - COALESCE(v_entry.real_holiday_hours, 0)), 2)
    END;
    v_norm := round(LEAST(v_rn, v_tn), 2);
    v_exc := round(GREATEST(0, v_rn - v_tn), 2);
    v_pct := COALESCE(v_entry.excess_percent_override, v_entry.excess_percent_default, 25);

    v_hourly := CASE
      WHEN COALESCE(v_eff_scale, 0) > 0 AND COALESCE(v_divisor, 0) > 0
        THEN round(v_eff_scale / v_divisor, 6)
      ELSE 0
    END;

    v_pay := round(v_norm * v_hourly, 2);
    v_exc_pay := round(v_exc * v_hourly * (1 + v_pct / 100.0), 2);

    -- Antigüedad y categoría académica se pagan SOLO sobre horas normales (no exceso)
    v_tenure_hourly := CASE
      WHEN COALESCE(v_entry.tenure_base_amount, 0) > 0 AND COALESCE(v_divisor, 0) > 0
        THEN round(v_entry.tenure_base_amount / v_divisor, 6)
      ELSE 0
    END;
    v_tenure_pay := round(v_norm * v_tenure_hourly, 2);

    v_acad_hourly := CASE
      WHEN COALESCE(v_entry.academic_monthly_amount, 0) > 0 AND COALESCE(v_divisor, 0) > 0
        THEN round(v_entry.academic_monthly_amount / v_divisor, 6)
      ELSE 0
    END;
    v_acad_pay := round(v_norm * v_acad_hourly, 2);

    IF COALESCE(v_entry.cla_applied, false)
       AND COALESCE(v_entry.cla_day_enabled, false)
       AND COALESCE(v_entry.cla_day_used, false)
       AND v_entry.cla_day_hourly_rate IS NOT NULL THEN
      v_cla_day_hours := round(COALESCE(v_entry.cla_day_minutes, 0) / 60.0, 4);
      v_cla_day_pay := round((COALESCE(v_entry.cla_day_minutes, 0) / 60.0) * v_entry.cla_day_hourly_rate, 2);
    END IF;
    IF COALESCE(v_entry.cla_applied, false)
       AND COALESCE(v_entry.cla_night_enabled, false)
       AND COALESCE(v_entry.cla_night_used, false) THEN
      IF v_entry.cla_night1_hourly_rate IS NOT NULL THEN
        v_cla_n1_hours := round(COALESCE(v_entry.cla_night1_minutes, 0) / 60.0, 4);
        v_cla_n1_pay := round((COALESCE(v_entry.cla_night1_minutes, 0) / 60.0) * v_entry.cla_night1_hourly_rate, 2);
      END IF;
      IF v_entry.cla_night2_hourly_rate IS NOT NULL THEN
        v_cla_n2_hours := round(COALESCE(v_entry.cla_night2_minutes, 0) / 60.0, 4);
        v_cla_n2_pay := round((COALESCE(v_entry.cla_night2_minutes, 0) / 60.0) * v_entry.cla_night2_hourly_rate, 2);
      END IF;
    END IF;
    v_cla_total := round(v_cla_day_pay + v_cla_n1_pay + v_cla_n2_pay, 2);

    SELECT COALESCE(sum(payment_19_23), 0), COALESCE(sum(payment_23_07), 0)
      INTO v_p19, v_p23
    FROM public.prenomina_night_entries
    WHERE worker_entry_id = p_entry_id;

    v_total := round(
      v_pay
      + v_exc_pay
      + v_tenure_pay
      + v_acad_pay
      + v_cla_total
      + round(v_p19, 2)
      + round(v_p23, 2),
      2
    );

    UPDATE public.prenomina_worker_entries SET
      salary_scale_amount = v_eff_scale,
      salary_currency = COALESCE(v_eff_currency, salary_currency),
      hourly_scale_rate = v_hourly,
      net_theoretical_hours = v_tn,
      net_real_hours = v_rn,
      normal_hours = v_norm,
      excess_hours = v_exc,
      excess_percent_applied = v_pct,
      excess_payment = v_exc_pay,
      worked_hours = v_norm,
      scale_salary_payment = v_pay,
      tenure_hourly_rate = v_tenure_hourly,
      tenure_payment = v_tenure_pay,
      academic_hourly_rate = v_acad_hourly,
      academic_payment = v_acad_pay,
      cla_day_hours = v_cla_day_hours,
      cla_day_payment = v_cla_day_pay,
      cla_night1_hours = v_cla_n1_hours,
      cla_night1_payment = v_cla_n1_pay,
      cla_night2_hours = v_cla_n2_hours,
      cla_night2_payment = v_cla_n2_pay,
      cla_total_payment = v_cla_total,
      night_payment_19_23 = round(v_p19, 2),
      night_payment_23_07 = round(v_p23, 2),
      total_night_payment = round(v_p19 + v_p23, 2),
      total_payment = v_total,
      updated_at = now()
    WHERE id = p_entry_id;

    RETURN;
  END IF;

  -- =========================================================================
  -- REGULAR period calculation (sin cambios — idéntico al centavo, P1)
  -- =========================================================================
  v_eff_scale := v_entry.salary_scale_amount;
  IF v_entry.salary_group_id IS NOT NULL
     AND v_entry.period_active_start IS NOT NULL
     AND v_entry.period_active_end IS NOT NULL THEN
    v_entity_scale_id := public.resolve_salary_scale_for_entity(v_entry.organization_entity_id);
    IF v_entry.salary_scale_id IS NOT DISTINCT FROM v_entity_scale_id THEN
      SELECT count(DISTINCT effective_from)::int
        INTO v_seg_count
      FROM public.salary_group_values
      WHERE salary_group_id = v_entry.salary_group_id
        AND is_active = true
        AND effective_from <= v_entry.period_active_end
        AND (effective_to IS NULL OR effective_to >= v_entry.period_active_start);
      IF v_seg_count > 1 THEN
        SELECT p.eff_scale_amount
          INTO v_prorated_scale
        FROM public.prenomina_prorated_scale_salary(
          v_entry.salary_group_id,
          v_entry.period_active_start,
          v_entry.period_active_end,
          v_entry.worked_days,
          COALESCE(v_entry.workday_hours, 8)
        ) p;
        IF v_prorated_scale IS NOT NULL THEN
          v_eff_scale := v_prorated_scale;
        END IF;
      END IF;
    END IF;
  END IF;

  v_hours := round(COALESCE(v_entry.worked_days, 0) * COALESCE(v_entry.workday_hours, 0), 4);
  v_hourly := CASE
    WHEN COALESCE(v_eff_scale, 0) > 0
      THEN round(v_eff_scale / v_divisor, 6)
    ELSE 0
  END;
  v_pay := round(v_hours * v_hourly, 2);

  v_tenure_hourly := CASE
    WHEN COALESCE(v_entry.tenure_base_amount, 0) > 0
      THEN round(v_entry.tenure_base_amount / v_divisor, 6)
    ELSE 0
  END;
  v_tenure_pay := round(v_hours * v_tenure_hourly, 2);

  v_acad_hourly := CASE
    WHEN COALESCE(v_entry.academic_monthly_amount, 0) > 0
      THEN round(v_entry.academic_monthly_amount / v_divisor, 6)
    ELSE 0
  END;
  v_acad_pay := round(v_hours * v_acad_hourly, 2);

  IF COALESCE(v_entry.cla_applied, false)
     AND COALESCE(v_entry.cla_day_enabled, false)
     AND COALESCE(v_entry.cla_day_used, false)
     AND v_entry.cla_day_hourly_rate IS NOT NULL THEN
    v_cla_day_hours := round(COALESCE(v_entry.cla_day_minutes, 0) / 60.0, 4);
    v_cla_day_pay := round((COALESCE(v_entry.cla_day_minutes, 0) / 60.0) * v_entry.cla_day_hourly_rate, 2);
  END IF;
  IF COALESCE(v_entry.cla_applied, false)
     AND COALESCE(v_entry.cla_night_enabled, false)
     AND COALESCE(v_entry.cla_night_used, false) THEN
    IF v_entry.cla_night1_hourly_rate IS NOT NULL THEN
      v_cla_n1_hours := round(COALESCE(v_entry.cla_night1_minutes, 0) / 60.0, 4);
      v_cla_n1_pay := round((COALESCE(v_entry.cla_night1_minutes, 0) / 60.0) * v_entry.cla_night1_hourly_rate, 2);
    END IF;
    IF v_entry.cla_night2_hourly_rate IS NOT NULL THEN
      v_cla_n2_hours := round(COALESCE(v_entry.cla_night2_minutes, 0) / 60.0, 4);
      v_cla_n2_pay := round((COALESCE(v_entry.cla_night2_minutes, 0) / 60.0) * v_entry.cla_night2_hourly_rate, 2);
    END IF;
  END IF;
  v_cla_total := round(v_cla_day_pay + v_cla_n1_pay + v_cla_n2_pay, 2);

  SELECT COALESCE(sum(payment_19_23), 0), COALESCE(sum(payment_23_07), 0)
    INTO v_p19, v_p23
  FROM public.prenomina_night_entries
  WHERE worker_entry_id = p_entry_id;

  v_total := round(
    v_pay
    + v_tenure_pay
    + v_acad_pay
    + v_cla_total
    + round(v_p19, 2)
    + round(v_p23, 2),
    2
  );

  UPDATE public.prenomina_worker_entries SET
    salary_scale_amount = v_eff_scale,
    hourly_scale_rate = v_hourly,
    worked_hours = v_hours,
    scale_salary_payment = v_pay,
    tenure_hourly_rate = v_tenure_hourly,
    tenure_payment = v_tenure_pay,
    academic_hourly_rate = v_acad_hourly,
    academic_payment = v_acad_pay,
    cla_day_hours = v_cla_day_hours,
    cla_day_payment = v_cla_day_pay,
    cla_night1_hours = v_cla_n1_hours,
    cla_night1_payment = v_cla_n1_pay,
    cla_night2_hours = v_cla_n2_hours,
    cla_night2_payment = v_cla_n2_pay,
    cla_total_payment = v_cla_total,
    night_payment_19_23 = round(v_p19, 2),
    night_payment_23_07 = round(v_p23, 2),
    total_night_payment = round(v_p19 + v_p23, 2),
    total_payment = v_total,
    updated_at = now()
  WHERE id = p_entry_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_recalc_entry(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_recalc_entry(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prenomina_refresh_workers_internal(p_period_id uuid)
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
  v_is_holiday_period boolean := false;
  v_is_rotation_period boolean := false;
  v_pos record;
  v_plazas jsonb;
  v_row jsonb;
  v_asg_id uuid;
  v_entry_id uuid;
  v_keep_asg_ids uuid[] := ARRAY[]::uuid[];
  v_th numeric(10,2);
  v_th_hol numeric(10,2);
  v_th_shifts integer;
  v_rh numeric(10,2);
  v_rh_hol numeric(10,2);
  v_tn numeric(10,2);
  v_rn numeric(10,2);
  v_exc numeric(10,2);
  v_diff numeric(10,2);
  v_asg record;
  v_worker record;
  v_contract record;
  v_ep record;
  v_job record;
  v_area_name text;
  v_sg record;
  v_tn_start date;
  v_tn_years integer;
  v_tn_months integer;
  v_band record;
  v_band_label text;
  v_tenure_status text;
  v_ac_res jsonb;
  v_min_from_months integer;
  v_is_expired boolean;
  v_entry_rec record;
  v_scale_amt numeric;
  v_scale_cur text;
  v_prev_ensure text;
BEGIN
  SELECT * INTO v_period FROM public.prenomina_periods WHERE id = p_period_id;
  IF NOT FOUND THEN RETURN 0; END IF;
  IF v_period.status <> 'BORRADOR' THEN RETURN 0; END IF;

  v_is_holiday_period := (COALESCE(v_period.period_type, 'REGULAR') = 'HOLIDAY');
  v_is_rotation_period := (COALESCE(v_period.period_type, 'REGULAR') = 'ROTATION');
  v_month_start := make_date(v_period.period_year, v_period.period_month, 1);
  v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;

  -- =========================================================================
  -- Rama ROTATION (C2, C3, C4, C6, C7, C8)
  -- =========================================================================
  IF v_is_rotation_period THEN
    DELETE FROM public.prenomina_rotation_seats
    WHERE period_id = v_period.id;

    SELECT min(tmin.from_months) INTO v_min_from_months
    FROM public.tenure_payment_scales tmin
    WHERE tmin.organization_entity_id = v_period.organization_entity_id
      AND tmin.is_active = true;
    v_min_from_months := COALESCE(v_min_from_months, 0);

    FOR v_pos IN
      SELECT op.id, op.name, op.job_id, op.excess_percent
      FROM public.organization_positions op
      WHERE op.organization_entity_id = v_period.organization_entity_id
        AND op.schedule_mode = 'ROTATIVO'
      ORDER BY op.name ASC, op.id ASC
    LOOP
      -- Asegurar turnos generados hasta fin del mes solicitado (meses futuros) sin recursión
      IF COALESCE(current_setting('app.in_rotation_ensure_horizon', true), '0') <> '1'
         AND EXISTS (
           SELECT 1 FROM public.position_rotation_versions rv
           WHERE rv.position_id = v_pos.id
             AND rv.effective_from <= v_month_end
         )
         AND COALESCE((
           SELECT MAX(ps.shift_date)
           FROM public.position_shifts ps
           WHERE ps.position_id = v_pos.id
         ), DATE '1900-01-01') < v_month_end THEN
        v_prev_ensure := COALESCE(current_setting('app.in_rotation_ensure_horizon', true), '0');
        PERFORM set_config('app.in_rotation_ensure_horizon', '1', true);
        PERFORM public.recalculate_position_shifts_from(
          v_pos.id,
          NULL,
          'prenomina_rotation_ensure_horizon',
          v_month_end
        );
        PERFORM set_config('app.in_rotation_ensure_horizon', v_prev_ensure, true);
      END IF;

      -- C3: única fuente de verdad compartida con el calendario
      v_plazas := public.compute_position_month_hours(v_pos.id, v_period.period_year, v_period.period_month);

      FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(v_plazas, '[]'::jsonb)) LOOP
        v_th := round(COALESCE((v_row->>'horas_teoricas')::numeric, 0), 2);
        v_th_hol := round(COALESCE((v_row->>'horas_teoricas_feriado')::numeric, 0), 2);
        v_th_shifts := COALESCE((v_row->>'theoretical_shifts')::integer, 0);
        v_rh := round(COALESCE((v_row->>'horas_reales')::numeric, 0), 2);
        v_rh_hol := round(COALESCE((v_row->>'horas_reales_feriado')::numeric, 0), 2);
        v_tn := round(GREATEST(0, v_th - v_th_hol), 2);
        v_rn := round(GREATEST(0, v_rh - v_rh_hol), 2);
        v_exc := round(GREATEST(0, v_rn - v_tn), 2);
        v_diff := round(v_rn - v_tn, 2);

        IF COALESCE((v_row->>'is_vacant')::boolean, false) THEN
          -- C8: plaza vacante (sin fila en prenomina_worker_entries)
          INSERT INTO public.prenomina_rotation_seats (
            period_id, organization_entity_id, position_id, position_name_snapshot,
            plaza_number, worker_entry_id, assignment_id, worker_id, worker_name_snapshot,
            is_vacant, theoretical_shifts, theoretical_hours, theoretical_holiday_hours,
            real_hours, real_holiday_hours, net_theoretical_hours, net_real_hours,
            excess_hours, difference_hours
          ) VALUES (
            v_period.id, v_period.organization_entity_id, v_pos.id, v_pos.name,
            COALESCE((v_row->>'plaza_number')::integer, 0), NULL, NULL, NULL, NULL,
            true, v_th_shifts, v_th, v_th_hol,
            0, 0, v_tn, 0,
            0, round(-v_tn, 2)
          );
          CONTINUE;
        END IF;

        v_asg_id := NULLIF(v_row->>'assignment_id', '')::uuid;
        IF v_asg_id IS NULL THEN CONTINUE; END IF;

        SELECT * INTO v_asg FROM public.worker_position_assignments WHERE id = v_asg_id;
        IF NOT FOUND THEN CONTINUE; END IF;

        SELECT * INTO v_worker FROM public.workers WHERE id = v_asg.worker_id;
        IF NOT FOUND THEN CONTINUE; END IF;

        SELECT c1.id, c1.salary_amount, c1.salary_currency_code, c1.is_current,
               c1.end_date, c1.actual_end_date, ct.code AS contract_type_code
        INTO v_contract
        FROM public.employment_contracts c1
        JOIN public.employment_contract_types ct ON ct.id = c1.contract_type_id
        WHERE (
          c1.assignment_id = v_asg.id
          OR (c1.assignment_id IS NULL AND c1.worker_id = v_asg.worker_id AND v_asg.is_current = true)
        )
        ORDER BY
          CASE WHEN c1.assignment_id = v_asg.id THEN 0 ELSE 1 END ASC,
          c1.is_current DESC, c1.start_date DESC, c1.created_at DESC
        LIMIT 1;

        -- Excluir contratos determinados vencidos (misma regla que REGULAR)
        v_is_expired := (
          v_contract.id IS NOT NULL
          AND public.prenomina_contract_is_expired(
            v_contract.contract_type_code,
            v_contract.is_current,
            v_contract.end_date,
            v_contract.actual_end_date,
            COALESCE(v_asg.end_date, v_asg.scheduled_separation_date),
            v_month_start,
            v_month_end
          )
        );
        IF v_is_expired THEN
          CONTINUE;
        END IF;

        -- Si no tiene horas reales ni teóricas ni solapamiento en el mes, omitir
        IF v_th = 0 AND v_rh = 0 AND NOT (
          v_asg.start_date <= v_month_end
          AND (COALESCE(v_asg.end_date, v_asg.scheduled_separation_date) IS NULL
               OR COALESCE(v_asg.end_date, v_asg.scheduled_separation_date) >= v_month_start)
        ) THEN
          CONTINUE;
        END IF;

        v_keep_asg_ids := array_append(v_keep_asg_ids, v_asg.id);

        SELECT ep.hire_date, ep.separation_date INTO v_ep
        FROM public.worker_employment_periods ep
        WHERE ep.worker_id = v_worker.id
          AND ep.hire_date <= v_month_end
          AND (ep.separation_date IS NULL OR ep.separation_date >= GREATEST(v_month_start, v_asg.start_date))
        ORDER BY ep.hire_date DESC
        LIMIT 1;

        SELECT * INTO v_job FROM public.organization_jobs WHERE id = v_pos.job_id;
        SELECT name INTO v_area_name FROM public.organization_areas WHERE id = v_job.area_id;
        SELECT * INTO v_sg FROM public.salary_groups WHERE id = v_job.salary_group_id;

        v_tn_start := COALESCE(v_worker.employment_start_date, v_ep.hire_date, v_worker.hire_date);
        IF v_tn_start IS NOT NULL AND v_tn_start <= v_month_end THEN
          v_tn_years := date_part('year', age(v_month_end, v_tn_start))::int;
          v_tn_months := date_part('month', age(v_month_end, v_tn_start))::int;
        ELSE
          v_tn_years := NULL;
          v_tn_months := NULL;
        END IF;

        SELECT t.* INTO v_band
        FROM public.tenure_payment_scales t
        WHERE v_tn_years IS NOT NULL
          AND t.organization_entity_id = v_period.organization_entity_id
          AND t.is_active = true
          AND (v_tn_years * 12 + v_tn_months) >= t.from_months
          AND (t.to_months IS NULL OR (v_tn_years * 12 + v_tn_months) < t.to_months)
        ORDER BY t.from_months DESC
        LIMIT 1;

        IF v_band.id IS NOT NULL THEN
          IF v_band.to_months IS NULL THEN
            v_band_label := 'Desde ' || trim(to_char(v_band.from_months, 'FM999999990')) || ' meses';
          ELSE
            v_band_label := trim(to_char(v_band.from_months, 'FM999999990')) || '–' || trim(to_char(v_band.to_months, 'FM999999990')) || ' meses';
          END IF;
          v_tenure_status := 'OK';
        ELSIF v_tn_start IS NULL THEN
          v_band_label := NULL;
          v_tenure_status := 'NO_START_DATE';
        ELSIF (COALESCE(v_tn_years, 0) * 12 + COALESCE(v_tn_months, 0)) < v_min_from_months THEN
          v_band_label := 'Menos del tramo inicial (0 CUP)';
          v_tenure_status := 'OK';
        ELSE
          v_band_label := NULL;
          v_tenure_status := 'NO_BAND';
        END IF;

        v_ac_res := public.resolve_academic_category_payment_for_flags(
          v_period.organization_entity_id,
          COALESCE(v_worker.has_masters_degree, false),
          COALESCE(v_worker.has_doctorate_degree, false)
        );

        SELECT ws.eff_scale_amount, ws.currency_code
        INTO v_scale_amt, v_scale_cur
        FROM public.prenomina_rotation_weighted_scale_salary(
          v_sg.id,
          v_asg.id,
          v_period.period_year,
          v_period.period_month,
          v_contract.salary_amount,
          v_contract.salary_currency_code
        ) ws;

        SELECT id INTO v_entry_id
        FROM public.prenomina_worker_entries
        WHERE period_id = v_period.id AND assignment_id = v_asg.id
        LIMIT 1;

        IF v_entry_id IS NOT NULL THEN
          -- Actualizar preservando excess_percent_override, real_net_hours_override,
          -- night_manual_override y CLA capturada por RRHH (C6, C7).
          UPDATE public.prenomina_worker_entries SET
            employment_contract_id = v_contract.id,
            worker_name_snapshot = trim(concat_ws(' ', v_worker.first_name, v_worker.first_surname, v_worker.second_surname)),
            identification_snapshot = v_worker.identification,
            area_name_snapshot = v_area_name,
            job_name_snapshot = v_job.name,
            position_name_snapshot = v_pos.name,
            plaza_number_snapshot = COALESCE((v_row->>'plaza_number')::integer, v_asg.plaza_number),
            salary_group_id = v_sg.id,
            salary_group_sequence = v_sg.sequence_number,
            salary_scale_id = v_sg.salary_scale_id,
            salary_scale_amount = v_scale_amt,
            salary_currency = COALESCE(v_scale_cur, v_contract.salary_currency_code, 'CUP'),
            period_active_start = GREATEST(v_month_start, COALESCE(v_asg.first_shift_date, v_asg.start_date)),
            period_active_end = LEAST(v_month_end, COALESCE(v_asg.end_date, v_asg.scheduled_separation_date, v_month_end)),
            theoretical_shifts = v_th_shifts,
            theoretical_hours = v_th,
            theoretical_holiday_hours = v_th_hol,
            real_hours = v_rh,
            real_holiday_hours = v_rh_hol,
            excess_percent_default = COALESCE(v_pos.excess_percent, 25),
            employment_start_date_snapshot = v_tn_start,
            tenure_reference_date = v_month_end,
            tenure_years = v_tn_years,
            tenure_months = v_tn_months,
            tenure_total_months = CASE WHEN v_tn_years IS NULL THEN NULL ELSE (v_tn_years * 12 + v_tn_months)::numeric(10,2) END,
            tenure_band_id = v_band.id,
            tenure_band_label = v_band_label,
            tenure_base_amount = COALESCE(v_band.amount, 0),
            tenure_status = v_tenure_status,
            has_masters_degree_snapshot = COALESCE(v_worker.has_masters_degree, false),
            has_doctorate_degree_snapshot = COALESCE(v_worker.has_doctorate_degree, false),
            academic_category = v_ac_res->>'category',
            academic_status = CASE WHEN v_ac_res->>'category' IS NULL THEN 'OK' WHEN v_ac_res->>'amount' IS NULL THEN 'NOT_CONFIGURED' ELSE 'OK' END,
            academic_monthly_amount = CASE WHEN v_ac_res->>'amount' IS NULL THEN NULL ELSE (v_ac_res->>'amount')::numeric END,
            cla_day_enabled = COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_day_enabled, false),
            cla_day_hourly_rate = CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_day_enabled, false) THEN v_job.cla_day_hourly_rate ELSE NULL END,
            cla_night_enabled = COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false),
            cla_night1_start = CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false)
              THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = v_job.id AND s.segment_order = 1) ELSE NULL END,
            cla_night1_end = CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false)
              THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = v_job.id AND s.segment_order = 1) ELSE NULL END,
            cla_night1_hourly_rate = CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false)
              THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = v_job.id AND s.segment_order = 1) ELSE NULL END,
            cla_night2_start = CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false)
              THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = v_job.id AND s.segment_order = 2) ELSE NULL END,
            cla_night2_end = CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false)
              THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = v_job.id AND s.segment_order = 2) ELSE NULL END,
            cla_night2_hourly_rate = CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false)
              THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = v_job.id AND s.segment_order = 2) ELSE NULL END,
            updated_at = now()
          WHERE id = v_entry_id;
        ELSE
          INSERT INTO public.prenomina_worker_entries (
            period_id, organization_entity_id, worker_id, assignment_id, employment_contract_id,
            worker_name_snapshot, identification_snapshot, area_name_snapshot, job_name_snapshot,
            position_name_snapshot, plaza_number_snapshot,
            salary_group_id, salary_group_sequence, salary_scale_id, salary_scale_amount, salary_currency,
            workday_hours, worked_days, period_active_start, period_active_end,
            theoretical_shifts, theoretical_hours, theoretical_holiday_hours,
            real_hours, real_holiday_hours,
            excess_percent_default, excess_percent_applied,
            employment_start_date_snapshot, tenure_reference_date, tenure_years, tenure_months, tenure_total_months,
            tenure_band_id, tenure_band_label, tenure_base_amount, tenure_status,
            has_masters_degree_snapshot, has_doctorate_degree_snapshot, academic_category,
            academic_status, academic_monthly_amount,
            cla_day_enabled, cla_day_hourly_rate, cla_night_enabled,
            cla_night1_start, cla_night1_end, cla_night1_hourly_rate,
            cla_night2_start, cla_night2_end, cla_night2_hourly_rate
          ) VALUES (
            v_period.id, v_period.organization_entity_id, v_worker.id, v_asg.id, v_contract.id,
            trim(concat_ws(' ', v_worker.first_name, v_worker.first_surname, v_worker.second_surname)),
            v_worker.identification, v_area_name, v_job.name,
            v_pos.name, COALESCE((v_row->>'plaza_number')::integer, v_asg.plaza_number),
            v_sg.id, v_sg.sequence_number, v_sg.salary_scale_id, v_scale_amt,
            COALESCE(v_scale_cur, v_contract.salary_currency_code, 'CUP'),
            NULL, 0,
            GREATEST(v_month_start, COALESCE(v_asg.first_shift_date, v_asg.start_date)),
            LEAST(v_month_end, COALESCE(v_asg.end_date, v_asg.scheduled_separation_date, v_month_end)),
            v_th_shifts, v_th, v_th_hol,
            v_rh, v_rh_hol,
            COALESCE(v_pos.excess_percent, 25), COALESCE(v_pos.excess_percent, 25),
            v_tn_start, v_month_end, v_tn_years, v_tn_months,
            CASE WHEN v_tn_years IS NULL THEN NULL ELSE (v_tn_years * 12 + v_tn_months)::numeric(10,2) END,
            v_band.id, v_band_label, COALESCE(v_band.amount, 0), v_tenure_status,
            COALESCE(v_worker.has_masters_degree, false), COALESCE(v_worker.has_doctorate_degree, false),
            v_ac_res->>'category',
            CASE WHEN v_ac_res->>'category' IS NULL THEN 'OK' WHEN v_ac_res->>'amount' IS NULL THEN 'NOT_CONFIGURED' ELSE 'OK' END,
            CASE WHEN v_ac_res->>'amount' IS NULL THEN NULL ELSE (v_ac_res->>'amount')::numeric END,
            COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_day_enabled, false),
            CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_day_enabled, false) THEN v_job.cla_day_hourly_rate ELSE NULL END,
            COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false),
            CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false)
              THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = v_job.id AND s.segment_order = 1) ELSE NULL END,
            CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false)
              THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = v_job.id AND s.segment_order = 1) ELSE NULL END,
            CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false)
              THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = v_job.id AND s.segment_order = 1) ELSE NULL END,
            CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false)
              THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = v_job.id AND s.segment_order = 2) ELSE NULL END,
            CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false)
              THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = v_job.id AND s.segment_order = 2) ELSE NULL END,
            CASE WHEN COALESCE(v_job.has_abnormal_conditions, false) AND COALESCE(v_job.cla_night_enabled, false)
              THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = v_job.id AND s.segment_order = 2) ELSE NULL END
          ) RETURNING id INTO v_entry_id;
          v_added := v_added + 1;
        END IF;

        -- C8: registrar fila de asiento de la plaza
        INSERT INTO public.prenomina_rotation_seats (
          period_id, organization_entity_id, position_id, position_name_snapshot,
          plaza_number, worker_entry_id, assignment_id, worker_id, worker_name_snapshot,
          is_vacant, theoretical_shifts, theoretical_hours, theoretical_holiday_hours,
          real_hours, real_holiday_hours, net_theoretical_hours, net_real_hours,
          excess_hours, difference_hours
        ) VALUES (
          v_period.id, v_period.organization_entity_id, v_pos.id, v_pos.name,
          COALESCE((v_row->>'plaza_number')::integer, v_asg.plaza_number),
          v_entry_id, v_asg.id, v_worker.id,
          trim(concat_ws(' ', v_worker.first_name, v_worker.first_surname, v_worker.second_surname)),
          false, v_th_shifts, v_th, v_th_hol,
          v_rh, v_rh_hol, v_tn, v_rn,
          v_exc, v_diff
        );
      END LOOP;
    END LOOP;

    -- Eliminar entradas antiguas cuya asignación ya no es ROTATIVO o venció
    DELETE FROM public.prenomina_worker_entries e
    WHERE e.period_id = v_period.id
      AND (e.assignment_id IS NULL OR NOT (e.assignment_id = ANY(v_keep_asg_ids)));

    -- Sincronizar nocturnidad automática (si no fue editada manualmente) y recalcular
    FOR v_entry_rec IN
      SELECT id FROM public.prenomina_worker_entries WHERE period_id = v_period.id
    LOOP
      PERFORM public.prenomina_sync_rotation_nights(v_entry_rec.id);
      PERFORM public.prenomina_recalc_entry(v_entry_rec.id);
    END LOOP;

    RETURN v_added;
  END IF;

  -- =========================================================================
  -- Ramas REGULAR y HOLIDAY (C2: excluye puestos ROTATIVO de REGULAR)
  -- =========================================================================
  -- En prenómina de días feriados, asegurar turnos generados hasta fin del mes ANTES de evaluar elegibilidad ROTATIVO
  IF v_is_holiday_period AND COALESCE(current_setting('app.in_rotation_ensure_horizon', true), '0') <> '1' THEN
    FOR v_pos IN
      SELECT op.id
      FROM public.organization_positions op
      WHERE op.organization_entity_id = v_period.organization_entity_id
        AND op.schedule_mode = 'ROTATIVO'
        AND EXISTS (
          SELECT 1 FROM public.position_rotation_versions rv
          WHERE rv.position_id = op.id
            AND rv.effective_from <= v_month_end
        )
        AND COALESCE((
          SELECT MAX(ps.shift_date)
          FROM public.position_shifts ps
          WHERE ps.position_id = op.id
        ), DATE '1900-01-01') < v_month_end
    LOOP
      v_prev_ensure := COALESCE(current_setting('app.in_rotation_ensure_horizon', true), '0');
      PERFORM set_config('app.in_rotation_ensure_horizon', '1', true);
      PERFORM public.recalculate_position_shifts_from(
        v_pos.id,
        NULL,
        'prenomina_rotation_ensure_horizon',
        v_month_end
      );
      PERFORM set_config('app.in_rotation_ensure_horizon', v_prev_ensure, true);
    END LOOP;
  END IF;

  -- Enlazar filas sin assignment_id cuando existe una sola asignación válida no vencida
  UPDATE public.prenomina_worker_entries e
  SET assignment_id = a.id, employment_contract_id = c.id, updated_at = now()
  FROM public.worker_position_assignments a
  JOIN public.workers w ON w.id = a.worker_id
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
  WHERE e.period_id = v_period.id
    AND e.assignment_id IS NULL
    AND a.worker_id = e.worker_id
    AND (v_is_holiday_period OR EXISTS (
      SELECT 1 FROM public.organization_positions p0
      WHERE p0.id = a.position_id
        AND COALESCE(p0.schedule_mode, 'REGULAR') <> 'ROTATIVO'
    ))
    AND (w.hire_date IS NULL OR w.hire_date <= v_month_end)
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
    AND (
      SELECT count(*)
      FROM public.worker_position_assignments a2
      WHERE a2.worker_id = e.worker_id
        AND a2.start_date <= v_month_end
        AND (COALESCE(a2.end_date, a2.scheduled_separation_date) IS NULL OR COALESCE(a2.end_date, a2.scheduled_separation_date) >= v_month_start)
    ) = 1
    AND NOT EXISTS (
      SELECT 1 FROM public.prenomina_worker_entries x
      WHERE x.period_id = e.period_id AND x.assignment_id = a.id AND x.id <> e.id
    );

  -- Actualizar registros existentes (para REGULAR excluye feriados de max_active_days y absence_days)
  UPDATE public.prenomina_worker_entries e SET
      employment_contract_id = c.id,
      worker_name_snapshot = trim(concat_ws(' ', w.first_name, w.first_surname, w.second_surname)),
      identification_snapshot = w.identification,
      area_name_snapshot = ar.name,
      job_name_snapshot = j.name,
      position_name_snapshot = p.name,
      salary_group_id = sg.id,
      salary_group_sequence = sg.sequence_number,
      salary_scale_id = sg.salary_scale_id,
      salary_scale_amount = COALESCE(
          CASE WHEN sg.id IS NOT NULL THEN
              CASE WHEN v_is_holiday_period THEN
                  (SELECT r.amount FROM public.resolve_salary_group_value(sg.id, win.eff_end) r)
              ELSE
                  (
                    SELECT pr.eff_scale_amount
                    FROM public.prenomina_prorated_scale_salary(
                      sg.id,
                      win.eff_start,
                      win.eff_end,
                      calc.proposed_days,
                      COALESCE(p.daily_hours, 8)
                    ) pr
                  )
              END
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
      cla_day_enabled = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_day_enabled, false) ELSE false END,
      cla_day_hourly_rate = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_day_enabled, false) THEN j.cla_day_hourly_rate ELSE NULL END,
      cla_night_enabled = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_night_enabled, false) ELSE false END,
      cla_night1_start = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
          THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
      cla_night1_end = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
          THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
      cla_night1_hourly_rate = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
          THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
      cla_night2_start = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
          THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
      cla_night2_end = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
          THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
      cla_night2_hourly_rate = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
          THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
      period_active_start = CASE WHEN v_is_holiday_period AND COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO' THEN NULL ELSE win.eff_start END,
      period_active_end = CASE WHEN v_is_holiday_period AND COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO' THEN NULL ELSE win.eff_end END,
      max_worked_days = CASE WHEN v_is_holiday_period THEN e.max_worked_days ELSE win.max_active_days END,
      absence_days_in_period = CASE WHEN v_is_holiday_period THEN 0 ELSE calc.absence_days END,
      proposed_worked_days = CASE WHEN v_is_holiday_period THEN e.proposed_worked_days ELSE calc.proposed_days END,
      worked_days = CASE
          WHEN v_is_holiday_period THEN e.worked_days
          WHEN NOT e.worked_days_manual THEN calc.proposed_days
          ELSE LEAST(e.worked_days, win.max_active_days)
      END,
      updated_at = now()
  FROM public.worker_position_assignments a
  JOIN public.workers w ON w.id = a.worker_id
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
        AND (
          ep.separation_date IS NULL
          OR ep.separation_date >= GREATEST(v_month_start, a.start_date)
          OR (v_is_holiday_period AND COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO' AND ep.separation_date >= a.start_date)
        )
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
                    AND (
                      v_is_holiday_period
                      OR NOT EXISTS (
                          SELECT 1
                          FROM public.entity_annual_holidays h
                          WHERE h.organization_entity_id = v_period.organization_entity_id
                            AND h.holiday_date = g.d::date
                      )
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
          WHERE NOT v_is_holiday_period
            AND win.eff_start <= win.eff_end
            AND NOT EXISTS (
              SELECT 1
              FROM public.entity_annual_holidays h
              WHERE h.organization_entity_id = v_period.organization_entity_id
                AND h.holiday_date = g.d::date
            )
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
  CROSS JOIN LATERAL (
      SELECT (
          v_is_holiday_period
          AND COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO'
          AND EXISTS (
              SELECT 1
              FROM public.entity_annual_holidays h_rot
              WHERE h_rot.organization_entity_id = v_period.organization_entity_id
                AND h_rot.holiday_year = v_period.period_year
                AND extract(month FROM h_rot.holiday_date)::int = v_period.period_month
                AND (v_period.holiday_ids IS NULL OR h_rot.id = ANY(v_period.holiday_ids))
                AND public.compute_assignment_holiday_shift_hours(p.id, a.id, h_rot.holiday_date) > 0
          )
      ) AS has_holiday_hours
  ) rot_hol
  WHERE e.period_id = v_period.id
    AND e.assignment_id = a.id
    AND (v_is_holiday_period OR COALESCE(p.schedule_mode, 'REGULAR') <> 'ROTATIVO')
    AND (w.hire_date IS NULL OR w.hire_date <= v_month_end)
    AND (ep.hire_date IS NULL OR ep.hire_date <= v_month_end)
    AND (
      rot_hol.has_holiday_hours
      OR (
        a.start_date <= v_month_end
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
      )
    );

  -- Eliminar asignaciones que ya no solapan el período o cuyo contrato determinado ya venció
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
            AND (v_is_holiday_period OR COALESCE(vp.schedule_mode, 'REGULAR') <> 'ROTATIVO')
            AND (vw.hire_date IS NULL OR vw.hire_date <= v_month_end)
            AND (
              (
                v_is_holiday_period
                AND COALESCE(vp.schedule_mode, 'REGULAR') = 'ROTATIVO'
                AND EXISTS (
                  SELECT 1
                  FROM public.entity_annual_holidays h_rot
                  WHERE h_rot.organization_entity_id = v_period.organization_entity_id
                    AND h_rot.holiday_year = v_period.period_year
                    AND extract(month FROM h_rot.holiday_date)::int = v_period.period_month
                    AND (v_period.holiday_ids IS NULL OR h_rot.id = ANY(v_period.holiday_ids))
                    AND public.compute_assignment_holiday_shift_hours(vp.id, va.id, h_rot.holiday_date) > 0
                )
              )
              OR (
                va.start_date <= v_month_end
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
            AND (v_is_holiday_period OR COALESCE(vp.schedule_mode, 'REGULAR') <> 'ROTATIVO')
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

  -- Insertar nuevas asignaciones que faltan (para REGULAR excluye feriados de max_active_days y absence_days)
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
          CASE WHEN sg.id IS NOT NULL THEN
              CASE WHEN v_is_holiday_period THEN
                  (SELECT r.amount FROM public.resolve_salary_group_value(sg.id, win.eff_end) r)
              ELSE
                  (
                    SELECT pr.eff_scale_amount
                    FROM public.prenomina_prorated_scale_salary(
                      sg.id,
                      win.eff_start,
                      win.eff_end,
                      calc.proposed_days,
                      COALESCE(p.daily_hours, 8)
                    ) pr
                  )
              END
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
      CASE WHEN v_is_holiday_period THEN 0 ELSE calc.proposed_days END,
      CASE WHEN v_is_holiday_period AND COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO' THEN NULL ELSE win.eff_start END,
      CASE WHEN v_is_holiday_period AND COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO' THEN NULL ELSE win.eff_end END,
      CASE WHEN v_is_holiday_period THEN NULL ELSE win.max_active_days END,
      CASE WHEN v_is_holiday_period THEN 0 ELSE calc.absence_days END,
      CASE WHEN v_is_holiday_period THEN 0 ELSE calc.proposed_days END,
      false,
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
      CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_day_enabled, false) ELSE false END,
      CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_day_enabled, false) THEN j.cla_day_hourly_rate ELSE NULL END,
      CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_night_enabled, false) ELSE false END,
      CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
           THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
      CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
           THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
      CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
           THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
      CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
           THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
      CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
           THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
      CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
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
        AND (
          ep.separation_date IS NULL
          OR ep.separation_date >= GREATEST(v_month_start, a.start_date)
          OR (v_is_holiday_period AND COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO' AND ep.separation_date >= a.start_date)
        )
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
                    AND (
                      v_is_holiday_period
                      OR NOT EXISTS (
                          SELECT 1
                          FROM public.entity_annual_holidays h
                          WHERE h.organization_entity_id = v_period.organization_entity_id
                            AND h.holiday_date = g.d::date
                      )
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
          WHERE NOT v_is_holiday_period
            AND win.eff_start <= win.eff_end
            AND NOT EXISTS (
              SELECT 1
              FROM public.entity_annual_holidays h
              WHERE h.organization_entity_id = v_period.organization_entity_id
                AND h.holiday_date = g.d::date
            )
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
  CROSS JOIN LATERAL (
      SELECT (
          v_is_holiday_period
          AND COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO'
          AND EXISTS (
              SELECT 1
              FROM public.entity_annual_holidays h_rot
              WHERE h_rot.organization_entity_id = v_period.organization_entity_id
                AND h_rot.holiday_year = v_period.period_year
                AND extract(month FROM h_rot.holiday_date)::int = v_period.period_month
                AND (v_period.holiday_ids IS NULL OR h_rot.id = ANY(v_period.holiday_ids))
                AND public.compute_assignment_holiday_shift_hours(p.id, a.id, h_rot.holiday_date) > 0
          )
      ) AS has_holiday_hours
  ) rot_hol
  WHERE w.organization_entity_id = v_period.organization_entity_id
    AND (v_is_holiday_period OR COALESCE(p.schedule_mode, 'REGULAR') <> 'ROTATIVO')
    AND (w.hire_date IS NULL OR w.hire_date <= v_month_end)
    AND (ep.hire_date IS NULL OR ep.hire_date <= v_month_end)
    AND (
      rot_hol.has_holiday_hours
      OR (
        a.start_date <= v_month_end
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
      )
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.prenomina_worker_entries x
      WHERE x.period_id = v_period.id AND x.assignment_id = a.id
    );

  GET DIAGNOSTICS v_added = ROW_COUNT;

  -- Si es prenómina de días feriados, sincronizar `prenomina_holiday_entries`
  -- Fase D: puestos ROTATIVO usan horas reales de position_shifts (incluso domingos),
  -- sin pago si 0h, payable_days = 0, respetando daily_hours_manual y sin aplicar
  -- period_active_start/period_active_end (turnos nocturnos que terminan en feriado tras una baja).
  IF v_is_holiday_period THEN
    DELETE FROM public.prenomina_holiday_entries he
    WHERE he.period_id = v_period.id
      AND NOT EXISTS (
        SELECT 1
        FROM public.entity_annual_holidays h
        JOIN public.prenomina_worker_entries e ON e.id = he.worker_entry_id
        LEFT JOIN public.worker_position_assignments a ON a.id = e.assignment_id
        LEFT JOIN public.organization_positions p ON p.id = a.position_id
        WHERE h.organization_entity_id = v_period.organization_entity_id
          AND h.holiday_year = v_period.period_year
          AND extract(month FROM h.holiday_date)::int = v_period.period_month
          AND (v_period.holiday_ids IS NULL OR h.id = ANY(v_period.holiday_ids))
          AND h.holiday_date = he.holiday_date
          AND (
            COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO'
            OR (
              (e.period_active_start IS NULL OR h.holiday_date >= e.period_active_start)
              AND (e.period_active_end IS NULL OR h.holiday_date <= e.period_active_end)
            )
          )
      );

    -- Actualizar filas existentes (REGULAR intacto; ROTATIVO sincroniza desde position_shifts si no es manual)
    UPDATE public.prenomina_holiday_entries he SET
      holiday_id = h.id,
      holiday_name_snapshot = h.name,
      day_weight = COALESCE(
        public.position_weekday_day_weight(src.position_id, extract(isodow from he0.holiday_date)::int, true),
        1.0
      ),
      daily_hours = CASE
        WHEN COALESCE(he0.daily_hours_manual, false) THEN he0.daily_hours
        WHEN src.is_rotativo THEN src.shift_hours
        ELSE public.position_date_scheduled_hours(src.position_id, he0.holiday_date, COALESCE(src.workday_hours, 8))
      END,
      worked = CASE
        WHEN src.is_rotativo AND NOT COALESCE(he0.daily_hours_manual, false) THEN (src.shift_hours > 0)
        ELSE he0.worked
      END,
      pay_if_not_worked = CASE
        WHEN src.is_rotativo AND NOT COALESCE(he0.daily_hours_manual, false) THEN false
        ELSE he0.pay_if_not_worked
      END,
      payment_multiplier = CASE
        WHEN src.is_rotativo AND NOT COALESCE(he0.daily_hours_manual, false)
          THEN (CASE WHEN src.shift_hours > 0 THEN 2 ELSE 1 END)
        ELSE he0.payment_multiplier
      END,
      pay_tenure = CASE
        WHEN src.is_rotativo AND NOT COALESCE(he0.daily_hours_manual, false)
          THEN (src.shift_hours > 0 AND src.tenure_status = 'OK')
        ELSE he0.pay_tenure
      END,
      tenure_multiplier = CASE
        WHEN src.is_rotativo AND NOT COALESCE(he0.daily_hours_manual, false)
          THEN (CASE WHEN src.shift_hours > 0 AND src.tenure_status = 'OK' THEN 2 ELSE 1 END)
        ELSE he0.tenure_multiplier
      END,
      updated_at = now()
    FROM public.prenomina_holiday_entries he0
    JOIN public.entity_annual_holidays h
      ON h.organization_entity_id = v_period.organization_entity_id
     AND h.holiday_date = he0.holiday_date
    CROSS JOIN LATERAL (
      SELECT
        a2.position_id,
        e2.assignment_id,
        e2.workday_hours,
        e2.tenure_status,
        (COALESCE(p2.schedule_mode, 'REGULAR') = 'ROTATIVO') AS is_rotativo,
        CASE
          WHEN COALESCE(p2.schedule_mode, 'REGULAR') = 'ROTATIVO'
            THEN public.compute_assignment_holiday_shift_hours(a2.position_id, e2.assignment_id, he0.holiday_date)
          ELSE 0::numeric(6,2)
        END AS shift_hours
      FROM public.prenomina_worker_entries e2
      LEFT JOIN public.worker_position_assignments a2 ON a2.id = e2.assignment_id
      LEFT JOIN public.organization_positions p2 ON p2.id = a2.position_id
      WHERE e2.id = he0.worker_entry_id
    ) src
    WHERE he0.id = he.id
      AND he.period_id = v_period.id;

    -- Insertar feriados nuevos (REGULAR intacto; ROTATIVO usa horas reales de turno sin period_active_start/end)
    INSERT INTO public.prenomina_holiday_entries (
      period_id, worker_entry_id, organization_entity_id, holiday_id,
      holiday_date, holiday_name_snapshot,
      worked, pay_if_not_worked, payment_multiplier,
      pay_tenure, tenure_multiplier, day_weight, daily_hours, daily_hours_manual
    )
    SELECT
      v_period.id,
      e.id,
      v_period.organization_entity_id,
      h.id,
      h.holiday_date,
      h.name,
      CASE
        WHEN rot.is_rotativo THEN (rot.shift_hours > 0)
        ELSE false
      END,
      CASE
        WHEN rot.is_rotativo THEN false
        ELSE true
      END,
      CASE
        WHEN rot.is_rotativo AND rot.shift_hours > 0 THEN 2
        ELSE 1
      END,
      CASE
        WHEN rot.is_rotativo THEN (rot.shift_hours > 0 AND e.tenure_status = 'OK')
        ELSE false
      END,
      CASE
        WHEN rot.is_rotativo AND rot.shift_hours > 0 AND e.tenure_status = 'OK' THEN 2
        ELSE 1
      END,
      public.position_weekday_day_weight(a.position_id, extract(isodow from h.holiday_date)::int, true),
      CASE
        WHEN rot.is_rotativo THEN rot.shift_hours
        ELSE public.position_date_scheduled_hours(
          a.position_id,
          h.holiday_date,
          COALESCE(e.workday_hours, p.daily_hours, 8)
        )
      END,
      false
    FROM public.prenomina_worker_entries e
    LEFT JOIN public.worker_position_assignments a ON a.id = e.assignment_id
    LEFT JOIN public.organization_positions p ON p.id = a.position_id
    JOIN public.entity_annual_holidays h
      ON h.organization_entity_id = v_period.organization_entity_id
     AND h.holiday_year = v_period.period_year
     AND extract(month FROM h.holiday_date)::int = v_period.period_month
     AND (v_period.holiday_ids IS NULL OR h.id = ANY(v_period.holiday_ids))
    CROSS JOIN LATERAL (
      SELECT
        (COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO') AS is_rotativo,
        CASE
          WHEN COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO'
            THEN public.compute_assignment_holiday_shift_hours(a.position_id, e.assignment_id, h.holiday_date)
          ELSE 0::numeric(6,2)
        END AS shift_hours
    ) rot
    WHERE e.period_id = v_period.id
      AND (
        rot.is_rotativo
        OR (
          (e.period_active_start IS NULL OR h.holiday_date >= e.period_active_start)
          AND (e.period_active_end IS NULL OR h.holiday_date <= e.period_active_end)
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.prenomina_holiday_entries x
        WHERE x.worker_entry_id = e.id AND x.holiday_date = h.holiday_date
      );

    -- Sincronizar cabecera de prenomina_worker_entries para puestos ROTATIVO en HOLIDAY
    -- (si ningún día tiene horas ni pago manual, queda en 0h sin pago sin borrarse)
    UPDATE public.prenomina_worker_entries e SET
      holiday_worked = agg.any_worked,
      holiday_pay_if_not_worked = CASE WHEN agg.any_worked THEN true ELSE agg.any_pay_not_worked END,
      holiday_payment_multiplier = CASE WHEN agg.any_worked THEN 2 ELSE 1 END,
      holiday_pay_tenure = (agg.any_worked AND e.tenure_status = 'OK'),
      holiday_tenure_multiplier = CASE WHEN agg.any_worked AND e.tenure_status = 'OK' THEN 2 ELSE 1 END,
      updated_at = now()
    FROM (
      SELECT
        e2.id,
        COALESCE(bool_or(COALESCE(he.worked, false)), false) AS any_worked,
        COALESCE(bool_or(COALESCE(he.pay_if_not_worked, false)), false) AS any_pay_not_worked
      FROM public.prenomina_worker_entries e2
      JOIN public.worker_position_assignments a2 ON a2.id = e2.assignment_id
      JOIN public.organization_positions p2 ON p2.id = a2.position_id
      LEFT JOIN public.prenomina_holiday_entries he ON he.worker_entry_id = e2.id
      WHERE e2.period_id = v_period.id
        AND COALESCE(p2.schedule_mode, 'REGULAR') = 'ROTATIVO'
      GROUP BY e2.id
    ) agg
    WHERE e.id = agg.id;
  END IF;

  PERFORM public.prenomina_recalc_entry(e.id) FROM public.prenomina_worker_entries e WHERE e.period_id = v_period.id;
  RETURN v_added;
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_refresh_workers_internal(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prenomina_refresh_workers_internal(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.prenomina_save_holiday_config(
  p_entry_id uuid,
  p_worked boolean,
  p_pay_if_not_worked boolean,
  p_payment_multiplier integer DEFAULT 1,
  p_pay_tenure boolean DEFAULT false,
  p_tenure_multiplier integer DEFAULT 1
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entry public.prenomina_worker_entries%ROWTYPE;
  v_period public.prenomina_periods%ROWTYPE;
  v_worked boolean;
  v_pay_if_not_worked boolean;
  v_pay_mult integer;
  v_pay_tenure boolean;
  v_tenure_mult integer;
  v_is_rotativo boolean := false;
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
  IF COALESCE(v_period.period_type, 'REGULAR') <> 'HOLIDAY' THEN
    RAISE EXCEPTION 'Este registro no pertenece a una prenómina de días feriados';
  END IF;

  v_worked := COALESCE(p_worked, false);
  v_pay_if_not_worked := CASE
    WHEN v_worked THEN true
    ELSE COALESCE(p_pay_if_not_worked, false)
  END;

  IF v_entry.assignment_id IS NOT NULL THEN
    SELECT COALESCE(p.schedule_mode, 'REGULAR') = 'ROTATIVO'
    INTO v_is_rotativo
    FROM public.worker_position_assignments a
    JOIN public.organization_positions p ON p.id = a.position_id
    WHERE a.id = v_entry.assignment_id;
  END IF;

  -- Si no se va a pagar (no trabajó y no se paga): en REGULAR se quita; en ROTATIVO queda en 0h sin pago (override manual)
  IF NOT v_worked AND NOT v_pay_if_not_worked THEN
    IF COALESCE(v_is_rotativo, false) THEN
      UPDATE public.prenomina_worker_entries SET
        holiday_worked = false,
        holiday_pay_if_not_worked = false,
        holiday_payment_multiplier = 1,
        holiday_pay_tenure = false,
        holiday_tenure_multiplier = 1,
        updated_at = now()
      WHERE id = p_entry_id;

      UPDATE public.prenomina_holiday_entries SET
        worked = false,
        pay_if_not_worked = false,
        payment_multiplier = 1,
        pay_tenure = false,
        tenure_multiplier = 1,
        daily_hours = 0,
        daily_hours_manual = true,
        updated_at = now()
      WHERE worker_entry_id = p_entry_id;

      PERFORM public.prenomina_recalc_entry(p_entry_id);
      RETURN;
    END IF;
    DELETE FROM public.prenomina_worker_entries WHERE id = p_entry_id;
    RETURN;
  END IF;

  -- Regla: Si trabajó -> siempre doble (2x) pago y antigüedad (si tiene tramo OK)
  --        Si no trabajó pero sí se paga -> siempre sencillo (1x) y sin antigüedad
  IF v_worked THEN
    v_pay_mult := 2;
    v_pay_tenure := (v_entry.tenure_status = 'OK');
    v_tenure_mult := 2;
  ELSE
    v_pay_mult := 1;
    v_pay_tenure := false;
    v_tenure_mult := 1;
  END IF;

  UPDATE public.prenomina_worker_entries SET
    holiday_worked = v_worked,
    holiday_pay_if_not_worked = v_pay_if_not_worked,
    holiday_payment_multiplier = v_pay_mult,
    holiday_pay_tenure = v_pay_tenure,
    holiday_tenure_multiplier = v_tenure_mult,
    updated_at = now()
  WHERE id = p_entry_id;

  UPDATE public.prenomina_holiday_entries SET
    worked = v_worked,
    pay_if_not_worked = v_pay_if_not_worked,
    payment_multiplier = v_pay_mult,
    pay_tenure = v_pay_tenure,
    tenure_multiplier = v_tenure_mult,
    daily_hours_manual = CASE WHEN v_worked THEN daily_hours_manual ELSE false END,
    updated_at = now()
  WHERE worker_entry_id = p_entry_id;

  PERFORM public.prenomina_recalc_entry(p_entry_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_save_holiday_config(uuid, boolean, boolean, integer, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_save_holiday_config(uuid, boolean, boolean, integer, boolean, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prenomina_save_holiday_entries(
  p_entry_id uuid,
  p_items jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entry public.prenomina_worker_entries%ROWTYPE;
  v_item jsonb;
  v_worked boolean := false;
  v_pay_if_not_worked boolean := false;
  v_position_id uuid;
  v_item_id uuid;
  v_item_hours numeric(6,2);
  v_holiday_date date;
  v_sched_hours numeric(6,2);
BEGIN
  IF p_items IS NOT NULL AND jsonb_typeof(p_items) = 'array' AND jsonb_array_length(p_items) > 0 THEN
    v_item := p_items->0;
    v_worked := COALESCE((v_item->>'worked')::boolean, false);
    v_pay_if_not_worked := COALESCE((v_item->>'pay_if_not_worked')::boolean, false);
  END IF;

  PERFORM public.prenomina_save_holiday_config(p_entry_id, v_worked, v_pay_if_not_worked);

  -- Si se eliminó el registro (no pagado) o no trabajó, ya quedó recalculado
  IF NOT v_worked THEN
    RETURN;
  END IF;

  SELECT * INTO v_entry FROM public.prenomina_worker_entries WHERE id = p_entry_id;
  IF NOT FOUND THEN RETURN; END IF;

  IF v_entry.assignment_id IS NOT NULL THEN
    SELECT a.position_id INTO v_position_id
    FROM public.worker_position_assignments a
    WHERE a.id = v_entry.assignment_id;
  END IF;

  IF p_items IS NOT NULL AND jsonb_typeof(p_items) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
      IF v_item ? 'id' AND v_item ? 'daily_hours' AND NULLIF(btrim(v_item->>'daily_hours'), '') IS NOT NULL THEN
        v_item_id := (v_item->>'id')::uuid;
        v_item_hours := round((v_item->>'daily_hours')::numeric, 2);
        IF v_item_hours < 0 OR v_item_hours > 24 THEN
          RAISE EXCEPTION 'Las horas trabajadas reales del feriado deben estar entre 0 y 24';
        END IF;

        SELECT he.holiday_date INTO v_holiday_date
        FROM public.prenomina_holiday_entries he
        WHERE he.id = v_item_id AND he.worker_entry_id = p_entry_id;

        IF FOUND THEN
          IF COALESCE((SELECT p.schedule_mode FROM public.organization_positions p WHERE p.id = v_position_id), 'REGULAR') = 'ROTATIVO' THEN
            v_sched_hours := public.compute_assignment_holiday_shift_hours(
              v_position_id,
              v_entry.assignment_id,
              v_holiday_date
            );
          ELSE
            v_sched_hours := public.position_date_scheduled_hours(
              v_position_id,
              v_holiday_date,
              COALESCE(v_entry.workday_hours, 8)
            );
          END IF;
          UPDATE public.prenomina_holiday_entries SET
            daily_hours = v_item_hours,
            daily_hours_manual = (v_item_hours IS DISTINCT FROM v_sched_hours),
            updated_at = now()
          WHERE id = v_item_id AND worker_entry_id = p_entry_id;
        END IF;
      END IF;
    END LOOP;
  END IF;

  PERFORM public.prenomina_recalc_entry(p_entry_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_save_holiday_entries(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_save_holiday_entries(uuid, jsonb) TO authenticated, service_role;

-- =============================================================================
-- D3. Refresco de borradores HOLIDAY al cambiar el calendario + advertencia si CERRADA
-- =============================================================================
CREATE OR REPLACE FUNCTION public.refresh_draft_rotation_prenominas_for_position(
  p_position_id uuid,
  p_from date DEFAULT NULL
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entity_id uuid;
  v_period record;
BEGIN
  SELECT organization_entity_id INTO v_entity_id
  FROM public.organization_positions
  WHERE id = p_position_id;

  IF v_entity_id IS NULL THEN RETURN; END IF;

  FOR v_period IN
    SELECT id
    FROM public.prenomina_periods
    WHERE organization_entity_id = v_entity_id
      AND period_type IN ('ROTATION', 'HOLIDAY')
      AND status = 'BORRADOR'
      AND (
        p_from IS NULL
        OR (make_date(period_year, period_month, 1) + interval '1 month' - interval '1 day')::date >= (p_from - 1)
      )
  LOOP
    PERFORM public.prenomina_refresh_workers_internal(v_period.id);
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.refresh_draft_rotation_prenominas_for_position(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_draft_rotation_prenominas_for_position(uuid, date) TO service_role;

CREATE OR REPLACE FUNCTION public.recalculate_position_shifts_from(
  p_position_id uuid,
  p_from_date date DEFAULT NULL,
  p_actor_reason text DEFAULT NULL,
  p_min_end date DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_from date;
  v_to date;
  v_res jsonb;
  v_prev_flag text;
  v_hol_warnings jsonb;
BEGIN
  IF p_position_id IS NULL THEN
    RETURN jsonb_build_object('generated', 0, 'updated', 0, 'deleted', 0, 'reverted_manual', 0, 'warnings', '[]'::jsonb);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('position_shifts:' || p_position_id::text, 0));

  v_from := p_from_date;
  IF v_from IS NULL THEN
    SELECT LEAST(
      (SELECT MIN(rv.effective_from) FROM public.position_rotation_versions rv WHERE rv.position_id = p_position_id),
      (SELECT MIN(wpa.first_shift_date) FROM public.worker_position_assignments wpa WHERE wpa.position_id = p_position_id AND wpa.first_shift_date IS NOT NULL)
    ) INTO v_from;
  END IF;

  IF v_from IS NULL THEN
    RETURN jsonb_build_object('generated', 0, 'updated', 0, 'deleted', 0, 'reverted_manual', 0, 'warnings', '[]'::jsonb);
  END IF;

  v_to := public.compute_rotation_horizon(p_position_id, p_min_end);
  IF v_to < v_from THEN
    v_to := v_from;
  END IF;

  v_prev_flag := COALESCE(current_setting('app.in_rotation_recalc', true), '0');
  PERFORM set_config('app.in_rotation_recalc', '1', true);
  v_res := public.generate_position_shifts(p_position_id, v_from, v_to, p_actor_reason);
  PERFORM set_config('app.in_rotation_recalc', v_prev_flag, true);

  -- Fase C: refrescar borradores ROTATION que se solapen desde v_from (respeta C6/C7 y nunca toca CERRADA)
  IF COALESCE(p_actor_reason, '') NOT IN ('prenomina_reopen_period', 'prenomina_delete_period', 'prenomina_rotation_ensure_horizon') THEN
    PERFORM public.refresh_draft_rotation_prenominas_for_position(p_position_id, v_from);
  END IF;

  IF COALESCE(p_actor_reason, '') <> 'prenomina_rotation_ensure_horizon' THEN
    v_hol_warnings := public.closed_holiday_prenomina_warning_for_range(p_position_id, v_from, v_to);
    IF jsonb_array_length(v_hol_warnings) > 0 THEN
      v_res := jsonb_set(
        COALESCE(v_res, '{}'::jsonb),
        '{warnings}',
        COALESCE(v_res->'warnings', '[]'::jsonb) || v_hol_warnings
      );
    END IF;
  END IF;

  RETURN v_res;
END;
$function$;

REVOKE ALL ON FUNCTION public.recalculate_position_shifts_from(uuid, date, text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recalculate_position_shifts_from(uuid, date, text, date) TO service_role;

CREATE OR REPLACE FUNCTION public.assign_position_shift_manual(
  p_position_id uuid,
  p_shift_date date,
  p_assignment_id uuid,
  p_start_at timestamp without time zone DEFAULT NULL,
  p_end_at timestamp without time zone DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_confirm_warnings boolean DEFAULT false
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos public.organization_positions%ROWTYPE;
  v_company_id uuid;
  v_asg public.worker_position_assignments%ROWTYPE;
  v_worker_name text;
  v_ver public.position_rotation_versions%ROWTYPE;
  v_start_at timestamp without time zone;
  v_end_at timestamp without time zone;
  v_cross boolean;
  v_warnings jsonb := '[]'::jsonb;
  v_id uuid;
  v_old_shifts jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  PERFORM public.assert_password_change_allowed();

  SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Puesto no encontrado';
  END IF;

  IF NOT public.can_access_entity(v_pos.organization_entity_id, 'staffing.manage') THEN
    RAISE EXCEPTION 'Permission denied: staffing.manage is required in this entity';
  END IF;

  IF NOT public.is_rotativo_schedule_enabled() THEN
    RAISE EXCEPTION 'La modalidad de turnos ROTATIVO está deshabilitada temporalmente';
  END IF;

  IF COALESCE(v_pos.schedule_mode, 'REGULAR') <> 'ROTATIVO' THEN
    RAISE EXCEPTION 'Solo se pueden asignar turnos manuales en puestos ROTATIVO';
  END IF;

  SELECT company_client_id INTO v_company_id
  FROM public.organization_entities WHERE id = v_pos.organization_entity_id;

  SELECT * INTO v_asg
  FROM public.worker_position_assignments
  WHERE id = p_assignment_id AND position_id = p_position_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La asignación no pertenece a este puesto';
  END IF;

  SELECT concat_ws(' ', first_name, first_surname, second_surname) INTO v_worker_name
  FROM public.workers WHERE id = v_asg.worker_id;

  v_ver := public.get_rotation_version_on(p_position_id, p_shift_date);
  IF v_ver.id IS NULL THEN
    RAISE EXCEPTION 'No hay una versión de rotación vigente para el %', to_char(p_shift_date, 'DD/MM/YYYY');
  END IF;

  IF p_start_at IS NOT NULL AND p_end_at IS NOT NULL THEN
    v_start_at := p_start_at;
    v_end_at := p_end_at;
    v_cross := (v_end_at::date > v_start_at::date);
  ELSE
    SELECT rb.start_at, rb.end_at, rb.crosses_midnight
    INTO v_start_at, v_end_at, v_cross
    FROM public.rotation_shift_bounds(p_shift_date, v_ver.shift_start_time, v_ver.shift_end_time, NULL) rb;
  END IF;

  IF v_end_at <= v_start_at THEN
    RAISE EXCEPTION 'La hora de fin del turno debe ser posterior a la hora de inicio';
  END IF;

  IF public.is_rotation_shift_locked(p_position_id, v_start_at, v_end_at) THEN
    RAISE EXCEPTION 'No se puede modificar un turno de un mes cerrado';
  END IF;

  -- Si hay un turno existente que se reemplaza (cuando es el turno completo del día), verificar bloqueo
  IF p_start_at IS NULL AND p_end_at IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.position_shifts ps
      WHERE ps.position_id = p_position_id
        AND ps.shift_date = p_shift_date
        AND public.is_rotation_shift_locked(p_position_id, ps.start_at, ps.end_at)
    ) THEN
      RAISE EXCEPTION 'No se puede modificar un turno de un mes cerrado';
    END IF;
  END IF;

  -- Avisos B5: ausente o trabajó el día anterior
  IF public.is_worker_absent_for_shift(v_asg.worker_id, p_shift_date, v_cross, v_asg.id) THEN
    v_warnings := v_warnings || jsonb_build_array(jsonb_build_object(
      'code', 'WORKER_ABSENT',
      'message', format('%s tiene vacaciones o certificado médico en esa fecha.', v_worker_name)
    ));
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.position_shifts ps
    WHERE ps.position_id = p_position_id
      AND ps.worker_id = v_asg.worker_id
      AND ps.shift_date = p_shift_date - 1
  ) THEN
    v_warnings := v_warnings || jsonb_build_array(jsonb_build_object(
      'code', 'CONSECUTIVE_DAY',
      'message', format('%s ya tiene un turno el día anterior (%s).', v_worker_name, to_char(p_shift_date - 1, 'DD/MM/YYYY'))
    ));
  END IF;

  IF jsonb_array_length(v_warnings) > 0 AND NOT COALESCE(p_confirm_warnings, false) THEN
    RETURN jsonb_build_object('status', 'warnings', 'warnings', v_warnings);
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', ps.id, 'worker_id', ps.worker_id, 'start_at', ps.start_at, 'end_at', ps.end_at, 'source', ps.source
  )), '[]'::jsonb)
  INTO v_old_shifts
  FROM public.position_shifts ps
  WHERE ps.position_id = p_position_id AND ps.shift_date = p_shift_date;

  -- Si se asigna el turno completo (sin tramo custom), reemplazar el turno del día.
  -- Si se indica un tramo custom, se permiten varios tramos siempre que no se solapen.
  IF p_start_at IS NULL AND p_end_at IS NULL THEN
    DELETE FROM public.position_shifts
    WHERE position_id = p_position_id AND shift_date = p_shift_date;
  END IF;

  INSERT INTO public.position_shifts (
    company_client_id, organization_entity_id, position_id, assignment_id, worker_id,
    shift_date, start_at, end_at, source, notes, created_by
  ) VALUES (
    v_company_id, v_pos.organization_entity_id, p_position_id, v_asg.id, v_asg.worker_id,
    p_shift_date, v_start_at, v_end_at, 'MANUAL', nullif(btrim(coalesce(p_notes, '')), ''), auth.uid()
  ) RETURNING id INTO v_id;

  PERFORM public.write_rotation_audit_event(
    v_pos.organization_entity_id,
    v_company_id,
    'assign_position_shift_manual',
    v_id::text,
    format('Asignación manual en %s el %s a %s', v_pos.name, to_char(p_shift_date, 'DD/MM/YYYY'), v_worker_name),
    jsonb_build_object('previous', v_old_shifts),
    jsonb_build_object(
      'shift_date', p_shift_date,
      'assignment_id', v_asg.id,
      'worker_id', v_asg.worker_id,
      'worker_name', v_worker_name,
      'start_at', v_start_at,
      'end_at', v_end_at,
      'warnings', v_warnings
    )
  );

  v_warnings := v_warnings || public.closed_holiday_prenomina_warnings_for_position_dates(
    p_position_id,
    ARRAY[v_start_at::date, v_end_at::date]
  );

  RETURN jsonb_build_object('status', 'saved', 'shift_id', v_id, 'warnings', v_warnings);
END;
$function$;

REVOKE ALL ON FUNCTION public.assign_position_shift_manual(uuid, date, uuid, timestamp without time zone, timestamp without time zone, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_position_shift_manual(uuid, date, uuid, timestamp without time zone, timestamp without time zone, text, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.swap_position_shifts(
  p_shift_id_a uuid,
  p_shift_id_b uuid,
  p_notes text DEFAULT NULL,
  p_confirm_warnings boolean DEFAULT false
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_a public.position_shifts%ROWTYPE;
  v_b public.position_shifts%ROWTYPE;
  v_pos public.organization_positions%ROWTYPE;
  v_name_a text;
  v_name_b text;
  v_cross_a boolean;
  v_cross_b boolean;
  v_warnings jsonb := '[]'::jsonb;
  v_clean_notes text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  PERFORM public.assert_password_change_allowed();

  IF p_shift_id_a IS NULL OR p_shift_id_b IS NULL OR p_shift_id_a = p_shift_id_b THEN
    RAISE EXCEPTION 'Debe seleccionar dos turnos distintos para intercambiar';
  END IF;

  SELECT * INTO v_a FROM public.position_shifts WHERE id = p_shift_id_a FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Turno A no encontrado'; END IF;
  SELECT * INTO v_b FROM public.position_shifts WHERE id = p_shift_id_b FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Turno B no encontrado'; END IF;

  IF v_a.position_id <> v_b.position_id THEN
    RAISE EXCEPTION 'Solo se pueden intercambiar turnos del mismo puesto';
  END IF;

  SELECT * INTO v_pos FROM public.organization_positions WHERE id = v_a.position_id;

  IF NOT public.can_access_entity(v_pos.organization_entity_id, 'staffing.manage') THEN
    RAISE EXCEPTION 'Permission denied: staffing.manage is required in this entity';
  END IF;

  IF NOT public.is_rotativo_schedule_enabled() THEN
    RAISE EXCEPTION 'La modalidad de turnos ROTATIVO está deshabilitada temporalmente';
  END IF;

  IF public.is_rotation_shift_locked(v_a.position_id, v_a.start_at, v_a.end_at)
     OR public.is_rotation_shift_locked(v_b.position_id, v_b.start_at, v_b.end_at)
  THEN
    RAISE EXCEPTION 'No se puede intercambiar un turno de un mes cerrado';
  END IF;

  SELECT concat_ws(' ', first_name, first_surname, second_surname) INTO v_name_a FROM public.workers WHERE id = v_a.worker_id;
  SELECT concat_ws(' ', first_name, first_surname, second_surname) INTO v_name_b FROM public.workers WHERE id = v_b.worker_id;

  v_cross_a := (v_a.end_at::date > v_a.start_at::date);
  v_cross_b := (v_b.end_at::date > v_b.start_at::date);

  IF public.is_worker_absent_for_shift(v_b.worker_id, v_a.shift_date, v_cross_a, v_b.assignment_id) THEN
    v_warnings := v_warnings || jsonb_build_array(jsonb_build_object(
      'code', 'WORKER_ABSENT',
      'message', format('%s está ausente el %s.', v_name_b, to_char(v_a.shift_date, 'DD/MM/YYYY'))
    ));
  END IF;

  IF public.is_worker_absent_for_shift(v_a.worker_id, v_b.shift_date, v_cross_b, v_a.assignment_id) THEN
    v_warnings := v_warnings || jsonb_build_array(jsonb_build_object(
      'code', 'WORKER_ABSENT',
      'message', format('%s está ausente el %s.', v_name_a, to_char(v_b.shift_date, 'DD/MM/YYYY'))
    ));
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.position_shifts ps
    WHERE ps.position_id = v_a.position_id
      AND ps.id NOT IN (v_a.id, v_b.id)
      AND ps.worker_id = v_b.worker_id
      AND ps.shift_date IN (v_a.shift_date - 1, v_a.shift_date + 1)
  ) OR abs(v_a.shift_date - v_b.shift_date) = 1 THEN
    v_warnings := v_warnings || jsonb_build_array(jsonb_build_object(
      'code', 'CONSECUTIVE_DAY',
      'message', 'El intercambio genera días consecutivos de turno.'
    ));
  END IF;

  IF jsonb_array_length(v_warnings) > 0 AND NOT COALESCE(p_confirm_warnings, false) THEN
    RETURN jsonb_build_object('status', 'warnings', 'warnings', v_warnings);
  END IF;

  v_clean_notes := nullif(btrim(coalesce(p_notes, '')), '');

  UPDATE public.position_shifts
  SET assignment_id = v_b.assignment_id,
      worker_id = v_b.worker_id,
      source = 'MANUAL',
      notes = COALESCE(v_clean_notes, notes),
      updated_at = now()
  WHERE id = v_a.id;

  UPDATE public.position_shifts
  SET assignment_id = v_a.assignment_id,
      worker_id = v_a.worker_id,
      source = 'MANUAL',
      notes = COALESCE(v_clean_notes, notes),
      updated_at = now()
  WHERE id = v_b.id;

  PERFORM public.write_rotation_audit_event(
    v_pos.organization_entity_id,
    v_a.company_client_id,
    'swap_position_shifts',
    v_a.id::text,
    format(
      'Intercambio de turnos en %s entre %s (%s) y %s (%s)',
      v_pos.name,
      v_name_a, to_char(v_a.shift_date, 'DD/MM/YYYY'),
      v_name_b, to_char(v_b.shift_date, 'DD/MM/YYYY')
    ),
    jsonb_build_object(
      'shift_a', jsonb_build_object('id', v_a.id, 'date', v_a.shift_date, 'worker_id', v_a.worker_id),
      'shift_b', jsonb_build_object('id', v_b.id, 'date', v_b.shift_date, 'worker_id', v_b.worker_id)
    ),
    jsonb_build_object(
      'shift_a', jsonb_build_object('id', v_a.id, 'date', v_a.shift_date, 'worker_id', v_b.worker_id),
      'shift_b', jsonb_build_object('id', v_b.id, 'date', v_b.shift_date, 'worker_id', v_a.worker_id),
      'warnings', v_warnings
    )
  );

  v_warnings := v_warnings || public.closed_holiday_prenomina_warnings_for_position_dates(
    v_a.position_id,
    ARRAY[v_a.start_at::date, v_a.end_at::date, v_b.start_at::date, v_b.end_at::date]
  );

  RETURN jsonb_build_object('status', 'swapped', 'warnings', v_warnings);
END;
$function$;

REVOKE ALL ON FUNCTION public.swap_position_shifts(uuid, uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.swap_position_shifts(uuid, uuid, text, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.revert_position_shift_to_auto(
  p_position_id uuid,
  p_shift_date date
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos public.organization_positions%ROWTYPE;
  v_company_id uuid;
  v_deleted integer := 0;
  v_recalc jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  PERFORM public.assert_password_change_allowed();

  SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Puesto no encontrado';
  END IF;

  IF NOT public.can_access_entity(v_pos.organization_entity_id, 'staffing.manage') THEN
    RAISE EXCEPTION 'Permission denied: staffing.manage is required in this entity';
  END IF;

  IF NOT public.is_rotativo_schedule_enabled() THEN
    RAISE EXCEPTION 'La modalidad de turnos ROTATIVO está deshabilitada temporalmente';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.position_shifts ps
    WHERE ps.position_id = p_position_id
      AND ps.shift_date = p_shift_date
      AND public.is_rotation_shift_locked(p_position_id, ps.start_at, ps.end_at)
  ) THEN
    RAISE EXCEPTION 'No se puede revertir un turno de un mes cerrado';
  END IF;

  SELECT company_client_id INTO v_company_id
  FROM public.organization_entities WHERE id = v_pos.organization_entity_id;

  DELETE FROM public.position_shifts
  WHERE position_id = p_position_id
    AND shift_date = p_shift_date
    AND source = 'MANUAL';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  v_recalc := public.recalculate_position_shifts_from(p_position_id, p_shift_date, 'revert_manual');

  PERFORM public.write_rotation_audit_event(
    v_pos.organization_entity_id,
    v_company_id,
    'revert_position_shift_to_auto',
    p_position_id::text,
    format('Turno del %s en %s vuelto a automático', to_char(p_shift_date, 'DD/MM/YYYY'), v_pos.name),
    jsonb_build_object('shift_date', p_shift_date, 'manual_deleted', v_deleted),
    v_recalc
  );

  RETURN jsonb_build_object(
    'status', 'reverted',
    'manual_deleted', v_deleted,
    'recalc', v_recalc,
    'warnings', COALESCE(v_recalc->'warnings', '[]'::jsonb)
      || public.closed_holiday_prenomina_warnings_for_position_dates(p_position_id, ARRAY[p_shift_date, p_shift_date + 1])
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.revert_position_shift_to_auto(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revert_position_shift_to_auto(uuid, date) TO authenticated, service_role;

COMMIT;
