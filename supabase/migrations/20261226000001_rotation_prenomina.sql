-- =============================================================================
-- 20261226000001_rotation_prenomina.sql
-- Fase C — Prenómina de turnos rotativos (C1–C9)
-- =============================================================================
-- Depende de:
--   - 20261223000001_regular_prenomina_exclude_holidays.sql (no se modifica)
--   - 20261224000001_position_schedule_modes_v2.sql (Fase A)
--   - 20261225000001_rotation_shift_calendars.sql (Fase B)
--
-- Mantiene public.is_rotativo_schedule_enabled() = false.
-- Entidades que solo tienen puestos REGULAR no cambian en nada (ni un centavo).
--
-- Incluye:
--   C1. period_type = 'ROTATION' («Prenómina de turnos rotativos»), única por
--       entidad y mes. Rechaza su creación con el interruptor apagado.
--   C2. Excluye puestos ROTATIVO de la prenómina REGULAR (una fila por
--       asignación; permite traslados REGULAR->ROTATIVO a mitad de mes y
--       pluriempleo).
--   C3. Reutiliza public.compute_position_month_hours() para que calendario y
--       prenómina coincidan exactamente.
--   C4. Separa horas teóricas/reales de feriado y las descuenta en ambos lados
--       antes de comparar.
--   C5. Fórmulas exactas: normales, exceso, valor_hora = round(escala/190.6, 6),
--       antigüedad y categoría académica solo sobre horas normales.
--   C6. Ajustes manuales por trabajador (excess_percent_override y
--       real_net_hours_override) que sobreviven a refrescos y recálculos.
--   C7. Nocturnidad automática agrupada por (start_time, end_time) sobre todos
--       los turnos reales del mes (incluidos feriados). Bandera
--       night_manual_override al editar/eliminar + botón de restaurar.
--   C8. Tabla public.prenomina_rotation_seats (incluye filas VACANTE),
--       congelada al cerrar el período.
--   C9. Cierre/reapertura/eliminación de ROTATION + recálculo automático de
--       borradores ROTATION cuando cambia el calendario de turnos.
-- =============================================================================

BEGIN;

-- =============================================================================
-- C1. Tipo 'ROTATION' en public.prenomina_periods (única por entidad y mes)
-- =============================================================================
ALTER TABLE public.prenomina_periods
  DROP CONSTRAINT IF EXISTS prenomina_periods_type_check;

ALTER TABLE public.prenomina_periods
  ADD CONSTRAINT prenomina_periods_type_check
  CHECK (period_type IN ('REGULAR', 'HOLIDAY', 'ROTATION'));

CREATE UNIQUE INDEX IF NOT EXISTS prenomina_periods_rotation_unique
  ON public.prenomina_periods (organization_entity_id, period_year, period_month)
  WHERE period_type = 'ROTATION';

-- =============================================================================
-- C4–C7. Columnas rotativas en public.prenomina_worker_entries
-- =============================================================================
ALTER TABLE public.prenomina_worker_entries
  ADD COLUMN IF NOT EXISTS plaza_number_snapshot integer,
  ADD COLUMN IF NOT EXISTS theoretical_shifts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS theoretical_hours numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS theoretical_holiday_hours numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS real_hours numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS real_holiday_hours numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS real_net_hours_override numeric(10,2),
  ADD COLUMN IF NOT EXISTS net_theoretical_hours numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS net_real_hours numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS normal_hours numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS excess_hours numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS excess_percent_default numeric(6,2) NOT NULL DEFAULT 25,
  ADD COLUMN IF NOT EXISTS excess_percent_override numeric(6,2),
  ADD COLUMN IF NOT EXISTS excess_percent_applied numeric(6,2) NOT NULL DEFAULT 25,
  ADD COLUMN IF NOT EXISTS excess_payment numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS night_manual_override boolean NOT NULL DEFAULT false;

ALTER TABLE public.prenomina_worker_entries
  DROP CONSTRAINT IF EXISTS prenomina_worker_entries_rot_nonneg_check;

ALTER TABLE public.prenomina_worker_entries
  ADD CONSTRAINT prenomina_worker_entries_rot_nonneg_check
  CHECK (
    (real_net_hours_override IS NULL OR real_net_hours_override >= 0)
    AND (excess_percent_override IS NULL OR excess_percent_override >= 0)
    AND excess_percent_default >= 0
    AND excess_percent_applied >= 0
  );

-- =============================================================================
-- C8. Tabla public.prenomina_rotation_seats (snapshot por plaza / vacante)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.prenomina_rotation_seats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id uuid NOT NULL REFERENCES public.prenomina_periods(id) ON DELETE CASCADE,
  organization_entity_id uuid NOT NULL REFERENCES public.organization_entities(id) ON DELETE CASCADE,
  position_id uuid NOT NULL REFERENCES public.organization_positions(id) ON DELETE CASCADE,
  position_name_snapshot text,
  plaza_number integer NOT NULL,
  worker_entry_id uuid REFERENCES public.prenomina_worker_entries(id) ON DELETE SET NULL,
  assignment_id uuid REFERENCES public.worker_position_assignments(id) ON DELETE SET NULL,
  worker_id uuid REFERENCES public.workers(id) ON DELETE SET NULL,
  worker_name_snapshot text,
  is_vacant boolean NOT NULL DEFAULT false,
  theoretical_shifts integer NOT NULL DEFAULT 0,
  theoretical_hours numeric(10,2) NOT NULL DEFAULT 0,
  theoretical_holiday_hours numeric(10,2) NOT NULL DEFAULT 0,
  real_hours numeric(10,2) NOT NULL DEFAULT 0,
  real_holiday_hours numeric(10,2) NOT NULL DEFAULT 0,
  net_theoretical_hours numeric(10,2) NOT NULL DEFAULT 0,
  net_real_hours numeric(10,2) NOT NULL DEFAULT 0,
  excess_hours numeric(10,2) NOT NULL DEFAULT 0,
  difference_hours numeric(10,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prenomina_rotation_seats_period
  ON public.prenomina_rotation_seats (period_id);
CREATE INDEX IF NOT EXISTS idx_prenomina_rotation_seats_pos_plaza
  ON public.prenomina_rotation_seats (period_id, position_id, plaza_number);

ALTER TABLE public.prenomina_rotation_seats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS prenomina_rotation_seats_select ON public.prenomina_rotation_seats;
CREATE POLICY prenomina_rotation_seats_select
  ON public.prenomina_rotation_seats
  FOR SELECT
  TO authenticated
  USING (
    public.can_access_entity(organization_entity_id, 'prenomina.view')
    OR public.can_access_entity(organization_entity_id, 'prenomina.manage')
  );

REVOKE ALL ON TABLE public.prenomina_rotation_seats FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.prenomina_rotation_seats TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.prenomina_rotation_seats TO service_role;

-- =============================================================================
-- Helpers internos de Fase C (SIN EXECUTE para PUBLIC/anon/authenticated)
-- =============================================================================

-- Salario escala ponderado por horas reales de cada día del mes (si cambia la escala a mitad de mes)
CREATE OR REPLACE FUNCTION public.prenomina_rotation_weighted_scale_salary(
  p_salary_group_id uuid,
  p_assignment_id uuid,
  p_year integer,
  p_month integer,
  p_fallback_amount numeric,
  p_fallback_currency text
)
 RETURNS TABLE(eff_scale_amount numeric, currency_code text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_month_start date := make_date(p_year, p_month, 1);
  v_month_end date := (v_month_start + interval '1 month' - interval '1 day')::date;
  v_month_start_ts timestamp without time zone := v_month_start::timestamp;
  v_month_end_ts timestamp without time zone := (v_month_end + 1)::timestamp;
  v_weighted_sum numeric := 0;
  v_total_hours numeric := 0;
  v_currency text := COALESCE(p_fallback_currency, 'CUP');
  v_end_amt numeric;
  v_end_cur text;
  v_shift record;
  v_ov_start timestamp without time zone;
  v_ov_end timestamp without time zone;
  v_d date;
  v_d_start timestamp without time zone;
  v_d_end timestamp without time zone;
  v_hrs numeric;
  v_day_amt numeric;
  v_day_cur text;
BEGIN
  IF p_salary_group_id IS NULL THEN
    RETURN QUERY SELECT p_fallback_amount, v_currency;
    RETURN;
  END IF;

  SELECT r.amount, r.currency_code INTO v_end_amt, v_end_cur
  FROM public.resolve_salary_group_value(p_salary_group_id, v_month_end) r;

  v_currency := COALESCE(v_end_cur, v_currency);

  IF p_assignment_id IS NOT NULL THEN
    FOR v_shift IN
      SELECT ps.start_at, ps.end_at
      FROM public.position_shifts ps
      WHERE ps.assignment_id = p_assignment_id
        AND ps.start_at < v_month_end_ts
        AND ps.end_at > v_month_start_ts
    LOOP
      v_ov_start := GREATEST(v_shift.start_at, v_month_start_ts);
      v_ov_end := LEAST(v_shift.end_at, v_month_end_ts);
      v_d := v_ov_start::date;
      WHILE v_d <= (v_ov_end - interval '1 microsecond')::date LOOP
        v_d_start := GREATEST(v_ov_start, v_d::timestamp);
        v_d_end := LEAST(v_ov_end, (v_d + 1)::timestamp);
        IF v_d_end > v_d_start THEN
          v_hrs := extract(epoch FROM (v_d_end - v_d_start)) / 3600.0;
          SELECT r.amount, r.currency_code INTO v_day_amt, v_day_cur
          FROM public.resolve_salary_group_value(p_salary_group_id, v_d) r;
          v_day_amt := COALESCE(v_day_amt, v_end_amt, p_fallback_amount);
          IF v_day_amt IS NOT NULL THEN
            v_weighted_sum := v_weighted_sum + (v_hrs * v_day_amt);
            v_total_hours := v_total_hours + v_hrs;
          END IF;
        END IF;
        v_d := v_d + 1;
      END LOOP;
    END LOOP;
  END IF;

  IF v_total_hours > 0 THEN
    RETURN QUERY SELECT round(v_weighted_sum / v_total_hours, 2), v_currency;
  ELSE
    RETURN QUERY SELECT COALESCE(v_end_amt, p_fallback_amount), v_currency;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_rotation_weighted_scale_salary(uuid, uuid, integer, integer, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prenomina_rotation_weighted_scale_salary(uuid, uuid, integer, integer, numeric, text) TO service_role;

-- C7. Poblar nocturnidad automática desde los turnos reales del mes (incluidos feriados),
-- agrupando los tramos con idéntico (start_time, end_time).
CREATE OR REPLACE FUNCTION public.prenomina_sync_rotation_nights(p_entry_id uuid)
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
  v_month_start_ts timestamp without time zone;
  v_month_end_ts timestamp without time zone;
  v_seg record;
  v_h1 numeric;
  v_h2 numeric;
  v_p1 numeric;
  v_p2 numeric;
  v_order integer := 0;
  v_shift record;
  v_ov_start timestamp without time zone;
  v_ov_end timestamp without time zone;
  v_cursor timestamp without time zone;
  v_chunk_end timestamp without time zone;
  v_st time without time zone;
  v_et time without time zone;
  v_counts jsonb := '{}'::jsonb;
  v_key text;
  v_cnt integer;
  v_rate1 numeric := public.prenomina_night_rate_19_23();
  v_rate2 numeric := public.prenomina_night_rate_23_07();
BEGIN
  SELECT * INTO v_entry FROM public.prenomina_worker_entries WHERE id = p_entry_id;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT * INTO v_period FROM public.prenomina_periods WHERE id = v_entry.period_id;
  IF NOT FOUND OR v_period.period_type <> 'ROTATION' OR v_period.status <> 'BORRADOR' THEN
    RETURN;
  END IF;

  -- Respetar edición/eliminación manual de RRHH hasta que pulse «Volver a la nocturnidad de los turnos»
  IF COALESCE(v_entry.night_manual_override, false) THEN
    RETURN;
  END IF;

  v_month_start := make_date(v_period.period_year, v_period.period_month, 1);
  v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;
  v_month_start_ts := v_month_start::timestamp;
  v_month_end_ts := (v_month_end + 1)::timestamp;

  DELETE FROM public.prenomina_night_entries
  WHERE worker_entry_id = p_entry_id;

  IF v_entry.assignment_id IS NULL THEN
    RETURN;
  END IF;

  FOR v_shift IN
    SELECT ps.start_at, ps.end_at
    FROM public.position_shifts ps
    WHERE ps.assignment_id = v_entry.assignment_id
      AND ps.start_at < v_month_end_ts
      AND ps.end_at > v_month_start_ts
    ORDER BY ps.start_at ASC
  LOOP
    v_ov_start := GREATEST(v_shift.start_at, v_month_start_ts);
    v_ov_end := LEAST(v_shift.end_at, v_month_end_ts);
    v_cursor := v_ov_start;

    -- Dividir en tramos de máximo 24h por si hay una transición 07:00->08:00 (25h)
    WHILE v_cursor < v_ov_end LOOP
      v_chunk_end := LEAST(v_ov_end, v_cursor + interval '24 hours');
      v_st := date_trunc('minute', v_cursor)::time;
      v_et := date_trunc('minute', v_chunk_end)::time;

      SELECT h19, h23 INTO v_h1, v_h2
      FROM public.prenomina_night_overlap(v_st, v_et);

      IF COALESCE(v_h1, 0) > 0 OR COALESCE(v_h2, 0) > 0 THEN
        v_key := to_char(v_st, 'HH24:MI') || '|' || to_char(v_et, 'HH24:MI');
        v_cnt := COALESCE((v_counts->>v_key)::integer, 0) + 1;
        v_counts := jsonb_set(v_counts, ARRAY[v_key], to_jsonb(v_cnt));
      END IF;

      v_cursor := v_chunk_end;
    END LOOP;
  END LOOP;

  FOR v_seg IN
    SELECT k AS seg_key, (v_counts->>k)::integer AS nights_cnt
    FROM jsonb_object_keys(v_counts) k
    ORDER BY k ASC
  LOOP
    v_st := split_part(v_seg.seg_key, '|', 1)::time;
    v_et := split_part(v_seg.seg_key, '|', 2)::time;
    SELECT h19, h23 INTO v_h1, v_h2
    FROM public.prenomina_night_overlap(v_st, v_et);

    v_p1 := round(v_h1 * v_rate1 * v_seg.nights_cnt, 2);
    v_p2 := round(v_h2 * v_rate2 * v_seg.nights_cnt, 2);
    v_order := v_order + 1;

    INSERT INTO public.prenomina_night_entries (
      worker_entry_id,
      organization_entity_id,
      start_time,
      end_time,
      nights_worked,
      hours_19_23_per_night,
      hours_23_07_per_night,
      payment_19_23,
      payment_23_07,
      total_payment,
      display_order
    ) VALUES (
      p_entry_id,
      v_entry.organization_entity_id,
      v_st,
      v_et,
      v_seg.nights_cnt,
      v_h1,
      v_h2,
      v_p1,
      v_p2,
      round(v_p1 + v_p2, 2),
      v_order
    );
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_sync_rotation_nights(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prenomina_sync_rotation_nights(uuid) TO service_role;

-- =============================================================================
-- C5. prenomina_recalc_entry (soporta REGULAR, HOLIDAY y ROTATION)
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
    IF NOT COALESCE(v_entry.holiday_worked, false) AND NOT COALESCE(v_entry.holiday_pay_if_not_worked, true) THEN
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

-- =============================================================================
-- C2, C3, C8. Refresco interno (sin chequeo auth para triggers) + RPC pública
-- =============================================================================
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
      period_active_start = win.eff_start,
      period_active_end = win.eff_end,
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
  WHERE e.period_id = v_period.id
    AND e.assignment_id = a.id
    AND (v_is_holiday_period OR COALESCE(p.schedule_mode, 'REGULAR') <> 'ROTATIVO')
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
    AND win.eff_start <= win.eff_end;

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
      win.eff_start,
      win.eff_end,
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
  WHERE w.organization_entity_id = v_period.organization_entity_id
    AND (v_is_holiday_period OR COALESCE(p.schedule_mode, 'REGULAR') <> 'ROTATIVO')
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

  -- Si es prenómina de días feriados, sincronizar `prenomina_holiday_entries`
  IF v_is_holiday_period THEN
    DELETE FROM public.prenomina_holiday_entries he
    WHERE he.period_id = v_period.id
      AND NOT EXISTS (
        SELECT 1
        FROM public.entity_annual_holidays h
        JOIN public.prenomina_worker_entries e ON e.id = he.worker_entry_id
        WHERE h.organization_entity_id = v_period.organization_entity_id
          AND h.holiday_year = v_period.period_year
          AND extract(month FROM h.holiday_date)::int = v_period.period_month
          AND (v_period.holiday_ids IS NULL OR h.id = ANY(v_period.holiday_ids))
          AND h.holiday_date = he.holiday_date
          AND (e.period_active_start IS NULL OR h.holiday_date >= e.period_active_start)
          AND (e.period_active_end IS NULL OR h.holiday_date <= e.period_active_end)
      );

    UPDATE public.prenomina_holiday_entries he SET
      holiday_id = h.id,
      holiday_name_snapshot = h.name,
      day_weight = COALESCE(
        public.position_weekday_day_weight(
          (SELECT a2.position_id FROM public.prenomina_worker_entries e2 JOIN public.worker_position_assignments a2 ON a2.id = e2.assignment_id WHERE e2.id = he.worker_entry_id),
          extract(isodow from he.holiday_date)::int,
          true
        ),
        1.0
      ),
      daily_hours = CASE
        WHEN COALESCE(he.daily_hours_manual, false) THEN he.daily_hours
        ELSE public.position_date_scheduled_hours(
          (SELECT a2.position_id FROM public.prenomina_worker_entries e2 JOIN public.worker_position_assignments a2 ON a2.id = e2.assignment_id WHERE e2.id = he.worker_entry_id),
          he.holiday_date,
          COALESCE((SELECT e2.workday_hours FROM public.prenomina_worker_entries e2 WHERE e2.id = he.worker_entry_id), 8)
        )
      END,
      updated_at = now()
    FROM public.entity_annual_holidays h
    WHERE he.period_id = v_period.id
      AND h.organization_entity_id = v_period.organization_entity_id
      AND h.holiday_date = he.holiday_date;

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
      false,
      true,
      1,
      false,
      1,
      public.position_weekday_day_weight(a.position_id, extract(isodow from h.holiday_date)::int, true),
      public.position_date_scheduled_hours(
        a.position_id,
        h.holiday_date,
        COALESCE(e.workday_hours, p.daily_hours, 8)
      ),
      false
    FROM public.prenomina_worker_entries e
    LEFT JOIN public.worker_position_assignments a ON a.id = e.assignment_id
    LEFT JOIN public.organization_positions p ON p.id = a.position_id
    JOIN public.entity_annual_holidays h
      ON h.organization_entity_id = v_period.organization_entity_id
     AND h.holiday_year = v_period.period_year
     AND extract(month FROM h.holiday_date)::int = v_period.period_month
     AND (v_period.holiday_ids IS NULL OR h.id = ANY(v_period.holiday_ids))
    WHERE e.period_id = v_period.id
      AND (e.period_active_start IS NULL OR h.holiday_date >= e.period_active_start)
      AND (e.period_active_end IS NULL OR h.holiday_date <= e.period_active_end)
      AND NOT EXISTS (
        SELECT 1 FROM public.prenomina_holiday_entries x
        WHERE x.worker_entry_id = e.id AND x.holiday_date = h.holiday_date
      );
  END IF;

  PERFORM public.prenomina_recalc_entry(e.id) FROM public.prenomina_worker_entries e WHERE e.period_id = v_period.id;
  RETURN v_added;
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_refresh_workers_internal(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prenomina_refresh_workers_internal(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.prenomina_refresh_workers(p_period_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_period public.prenomina_periods%ROWTYPE;
BEGIN
  SELECT * INTO v_period FROM public.prenomina_periods WHERE id = p_period_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Período de prenómina no encontrado'; END IF;
  IF NOT public.can_manage_prenomina(v_period.organization_entity_id) THEN
    RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
  END IF;
  IF v_period.status <> 'BORRADOR' THEN
    RAISE EXCEPTION 'La prenómina está cerrada y no puede actualizarse';
  END IF;
  RETURN public.prenomina_refresh_workers_internal(p_period_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_refresh_workers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_refresh_workers(uuid) TO authenticated, service_role;

-- Helper para refrescar borradores ROTATION tras cambios en turnos/calendario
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
      AND period_type = 'ROTATION'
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

-- =============================================================================
-- C1. prenomina_create_period (soporta REGULAR, HOLIDAY y ROTATION)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.prenomina_create_period(
  p_entity_id uuid,
  p_year integer,
  p_month integer,
  p_period_type text DEFAULT 'REGULAR',
  p_name text DEFAULT NULL,
  p_holiday_ids uuid[] DEFAULT NULL
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_period_id uuid;
  v_tenant_id uuid;
  v_status text;
  v_type text;
  v_name text;
  v_holiday_count integer := 0;
BEGIN
  IF NOT public.can_access_entity(p_entity_id, 'prenomina.manage') THEN
    RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
  END IF;
  IF p_month < 1 OR p_month > 12 THEN
    RAISE EXCEPTION 'Mes inválido';
  END IF;
  IF p_year < 2000 OR p_year > 2100 THEN
    RAISE EXCEPTION 'Año inválido';
  END IF;

  v_type := upper(btrim(coalesce(p_period_type, 'REGULAR')));
  IF v_type NOT IN ('REGULAR', 'HOLIDAY', 'ROTATION') THEN
    RAISE EXCEPTION 'Tipo de prenómina inválido';
  END IF;

  SELECT company_client_id INTO v_tenant_id
  FROM public.organization_entities
  WHERE id = p_entity_id;
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Entidad no encontrada';
  END IF;

  IF v_type = 'REGULAR' THEN
    v_name := COALESCE(NULLIF(btrim(coalesce(p_name, '')), ''), 'Prenómina mensual');

    SELECT id, status INTO v_period_id, v_status
    FROM public.prenomina_periods
    WHERE organization_entity_id = p_entity_id
      AND period_year = p_year
      AND period_month = p_month
      AND period_type = 'REGULAR';

    IF v_period_id IS NULL THEN
      INSERT INTO public.prenomina_periods (
        company_client_id, organization_entity_id, period_year, period_month,
        period_type, name, status, created_by
      ) VALUES (
        v_tenant_id, p_entity_id, p_year, p_month,
        'REGULAR', v_name, 'BORRADOR', auth.uid()
      )
      RETURNING id INTO v_period_id;
      v_status := 'BORRADOR';
    END IF;

    IF v_status = 'BORRADOR' THEN
      PERFORM public.prenomina_refresh_workers(v_period_id);
    END IF;

    RETURN v_period_id;
  END IF;

  IF v_type = 'ROTATION' THEN
    IF NOT public.is_rotativo_schedule_enabled() THEN
      RAISE EXCEPTION 'Los turnos rotativos no están habilitados.';
    END IF;

    v_name := COALESCE(NULLIF(btrim(coalesce(p_name, '')), ''), 'Prenómina de turnos rotativos');

    SELECT id, status INTO v_period_id, v_status
    FROM public.prenomina_periods
    WHERE organization_entity_id = p_entity_id
      AND period_year = p_year
      AND period_month = p_month
      AND period_type = 'ROTATION';

    IF v_period_id IS NULL THEN
      INSERT INTO public.prenomina_periods (
        company_client_id, organization_entity_id, period_year, period_month,
        period_type, name, status, created_by
      ) VALUES (
        v_tenant_id, p_entity_id, p_year, p_month,
        'ROTATION', v_name, 'BORRADOR', auth.uid()
      )
      RETURNING id INTO v_period_id;
      v_status := 'BORRADOR';
    END IF;

    IF v_status = 'BORRADOR' THEN
      PERFORM public.prenomina_refresh_workers(v_period_id);
    END IF;

    RETURN v_period_id;
  END IF;

  -- HOLIDAY period
  SELECT count(*) INTO v_holiday_count
  FROM public.entity_annual_holidays h
  WHERE h.organization_entity_id = p_entity_id
    AND h.holiday_year = p_year
    AND extract(month FROM h.holiday_date)::int = p_month
    AND (p_holiday_ids IS NULL OR h.id = ANY(p_holiday_ids));

  IF COALESCE(v_holiday_count, 0) = 0 THEN
    RAISE EXCEPTION 'No hay días feriados configurados en el Calendario anual para %/%. Configura al menos un feriado antes de crear una prenómina adicional.',
      lpad(p_month::text, 2, '0'), p_year;
  END IF;

  v_name := NULLIF(btrim(coalesce(p_name, '')), '');
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Debe indicar un nombre para la prenómina de días feriados';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.prenomina_periods p
    WHERE p.organization_entity_id = p_entity_id
      AND p.period_year = p_year
      AND p.period_month = p_month
      AND lower(btrim(p.name)) = lower(v_name)
  ) THEN
    RAISE EXCEPTION 'Ya existe una prenómina llamada "%" en ese mes y año', v_name;
  END IF;

  INSERT INTO public.prenomina_periods (
    company_client_id, organization_entity_id, period_year, period_month,
    period_type, name, holiday_ids, status, created_by
  ) VALUES (
    v_tenant_id, p_entity_id, p_year, p_month,
    'HOLIDAY', v_name, p_holiday_ids, 'BORRADOR', auth.uid()
  )
  RETURNING id INTO v_period_id;

  PERFORM public.prenomina_refresh_workers(v_period_id);
  RETURN v_period_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_create_period(uuid, integer, integer, text, text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_create_period(uuid, integer, integer, text, text, uuid[]) TO authenticated, service_role;

-- =============================================================================
-- prenomina_upsert_inputs (rechaza ROTATION)
-- =============================================================================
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
  IF COALESCE(v_period.period_type, 'REGULAR') = 'HOLIDAY' THEN
    RAISE EXCEPTION 'En prenómina de días feriados la captura se realiza desde la configuración de feriados';
  END IF;
  IF COALESCE(v_period.period_type, 'REGULAR') = 'ROTATION' THEN
    RAISE EXCEPTION 'En prenómina de turnos rotativos utiliza el ajuste de horas reales y porcentaje de exceso';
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

  v_eff_start := greatest(
    v_month_start,
    coalesce(v_asgn_start, v_hire_date, v_month_start),
    coalesce(v_hire_date, v_asgn_start, v_month_start)
  );
  v_eff_end := least(v_month_end, coalesce(v_asgn_end, v_sep_date, v_month_end));

  IF v_eff_start > v_eff_end THEN
    v_max_active_days := 0;
  ELSE
    SELECT COALESCE(SUM(public.position_weekday_day_weight(v_position_id, extract(isodow from g.d)::int, true)), 0)::numeric(10,2)
    INTO v_max_active_days
    FROM generate_series(v_eff_start, v_eff_end, interval '1 day') g(d)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.entity_annual_holidays h
      WHERE h.organization_entity_id = v_period.organization_entity_id
        AND h.holiday_date = g.d::date
    );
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

REVOKE ALL ON FUNCTION public.prenomina_upsert_inputs(uuid, numeric, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_upsert_inputs(uuid, numeric, numeric, numeric) TO authenticated, service_role;

-- =============================================================================
-- C6. Ajustes manuales de exceso % y horas reales netas (ROTATION)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.prenomina_save_rotation_overrides(
  p_entry_id uuid,
  p_excess_percent_override numeric,
  p_real_net_hours_override numeric
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entry public.prenomina_worker_entries%ROWTYPE;
  v_period public.prenomina_periods%ROWTYPE;
BEGIN
  SELECT * INTO v_entry FROM public.prenomina_worker_entries WHERE id = p_entry_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registro de prenómina no encontrado'; END IF;

  SELECT * INTO v_period FROM public.prenomina_periods WHERE id = v_entry.period_id;
  IF NOT public.can_manage_prenomina(v_period.organization_entity_id) THEN
    RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
  END IF;
  IF v_period.status <> 'BORRADOR' THEN
    RAISE EXCEPTION 'La prenómina está cerrada y no puede editarse';
  END IF;
  IF COALESCE(v_period.period_type, 'REGULAR') <> 'ROTATION' THEN
    RAISE EXCEPTION 'Este ajuste solo aplica a la prenómina de turnos rotativos';
  END IF;
  IF p_excess_percent_override IS NOT NULL AND p_excess_percent_override < 0 THEN
    RAISE EXCEPTION 'El porcentaje de exceso no puede ser negativo';
  END IF;
  IF p_real_net_hours_override IS NOT NULL AND p_real_net_hours_override < 0 THEN
    RAISE EXCEPTION 'Las horas reales no pueden ser negativas';
  END IF;

  UPDATE public.prenomina_worker_entries SET
    excess_percent_override = CASE WHEN p_excess_percent_override IS NULL THEN NULL ELSE round(p_excess_percent_override, 2) END,
    real_net_hours_override = CASE WHEN p_real_net_hours_override IS NULL THEN NULL ELSE round(p_real_net_hours_override, 2) END,
    updated_at = now()
  WHERE id = p_entry_id;

  PERFORM public.prenomina_recalc_entry(p_entry_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_save_rotation_overrides(uuid, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_save_rotation_overrides(uuid, numeric, numeric) TO authenticated, service_role;

-- =============================================================================
-- C7. Nocturnidad: marcar night_manual_override + restaurar desde los turnos
-- =============================================================================
CREATE OR REPLACE FUNCTION public.prenomina_save_night(
  p_entry_id uuid,
  p_night_id uuid,
  p_start time without time zone,
  p_end time without time zone,
  p_nights integer
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entry public.prenomina_worker_entries%ROWTYPE;
  v_period public.prenomina_periods%ROWTYPE;
  v_h1 numeric;
  v_h2 numeric;
  v_p1 numeric;
  v_p2 numeric;
  v_id uuid := p_night_id;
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
  IF p_start IS NULL OR p_end IS NULL THEN
    RAISE EXCEPTION 'Debe indicar hora de inicio y hora de fin';
  END IF;
  IF coalesce(p_nights, 0) <= 0 THEN
    RAISE EXCEPTION 'Las noches trabajadas deben ser mayores que cero';
  END IF;

  SELECT h19, h23 INTO v_h1, v_h2 FROM public.prenomina_night_overlap(p_start, p_end);
  v_p1 := round(v_h1 * public.prenomina_night_rate_19_23() * p_nights, 2);
  v_p2 := round(v_h2 * public.prenomina_night_rate_23_07() * p_nights, 2);

  IF v_id IS NULL THEN
    INSERT INTO public.prenomina_night_entries (
      worker_entry_id, organization_entity_id, start_time, end_time, nights_worked,
      hours_19_23_per_night, hours_23_07_per_night, payment_19_23, payment_23_07, total_payment
    ) VALUES (
      p_entry_id, v_entry.organization_entity_id, p_start, p_end, p_nights,
      v_h1, v_h2, v_p1, v_p2, round(v_p1 + v_p2, 2)
    ) RETURNING id INTO v_id;
  ELSE
    UPDATE public.prenomina_night_entries SET
      start_time = p_start,
      end_time = p_end,
      nights_worked = p_nights,
      hours_19_23_per_night = v_h1,
      hours_23_07_per_night = v_h2,
      payment_19_23 = v_p1,
      payment_23_07 = v_p2,
      total_payment = round(v_p1 + v_p2, 2),
      updated_at = now()
    WHERE id = v_id AND worker_entry_id = p_entry_id;
  END IF;

  IF COALESCE(v_period.period_type, 'REGULAR') = 'ROTATION' THEN
    UPDATE public.prenomina_worker_entries
    SET night_manual_override = true, updated_at = now()
    WHERE id = p_entry_id;
  END IF;

  PERFORM public.prenomina_recalc_entry(p_entry_id);
  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_save_night(uuid, uuid, time without time zone, time without time zone, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_save_night(uuid, uuid, time without time zone, time without time zone, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prenomina_delete_night(p_night_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entry_id uuid;
  v_period public.prenomina_periods%ROWTYPE;
BEGIN
  SELECT ne.worker_entry_id INTO v_entry_id
  FROM public.prenomina_night_entries ne
  WHERE ne.id = p_night_id;
  IF v_entry_id IS NULL THEN RETURN; END IF;

  SELECT p.* INTO v_period
  FROM public.prenomina_worker_entries e
  JOIN public.prenomina_periods p ON p.id = e.period_id
  WHERE e.id = v_entry_id;

  IF NOT public.can_access_entity(v_period.organization_entity_id, 'prenomina.manage') THEN
    RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
  END IF;
  IF v_period.status <> 'BORRADOR' THEN
    RAISE EXCEPTION 'La prenómina está cerrada y no puede editarse';
  END IF;

  DELETE FROM public.prenomina_night_entries WHERE id = p_night_id;

  IF COALESCE(v_period.period_type, 'REGULAR') = 'ROTATION' THEN
    UPDATE public.prenomina_worker_entries
    SET night_manual_override = true, updated_at = now()
    WHERE id = v_entry_id;
  END IF;

  PERFORM public.prenomina_recalc_entry(v_entry_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_delete_night(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_delete_night(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prenomina_reset_rotation_nights(p_entry_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entry public.prenomina_worker_entries%ROWTYPE;
  v_period public.prenomina_periods%ROWTYPE;
BEGIN
  SELECT * INTO v_entry FROM public.prenomina_worker_entries WHERE id = p_entry_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registro de prenómina no encontrado'; END IF;

  SELECT * INTO v_period FROM public.prenomina_periods WHERE id = v_entry.period_id;
  IF NOT public.can_manage_prenomina(v_period.organization_entity_id) THEN
    RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
  END IF;
  IF v_period.status <> 'BORRADOR' THEN
    RAISE EXCEPTION 'La prenómina está cerrada y no puede editarse';
  END IF;
  IF COALESCE(v_period.period_type, 'REGULAR') <> 'ROTATION' THEN
    RAISE EXCEPTION 'Esta acción solo aplica a la prenómina de turnos rotativos';
  END IF;

  UPDATE public.prenomina_worker_entries
  SET night_manual_override = false, updated_at = now()
  WHERE id = p_entry_id;

  PERFORM public.prenomina_sync_rotation_nights(p_entry_id);
  PERFORM public.prenomina_recalc_entry(p_entry_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_reset_rotation_nights(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_reset_rotation_nights(uuid) TO authenticated, service_role;

-- =============================================================================
-- C9. Cerrar, reabrir y eliminar período (soporta ROTATION)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.prenomina_close_period(p_period_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_period public.prenomina_periods%ROWTYPE;
  v_missing_salary integer;
  v_missing_hours integer;
  v_missing_tenure integer;
  v_missing_academic integer;
  v_missing_cla integer;
BEGIN
  SELECT * INTO v_period FROM public.prenomina_periods WHERE id = p_period_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Período de prenómina no encontrado'; END IF;
  IF NOT public.can_manage_prenomina(v_period.organization_entity_id) THEN
    RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
  END IF;
  IF v_period.status = 'CERRADA' THEN RETURN; END IF;

  PERFORM public.prenomina_refresh_workers(p_period_id);

  IF COALESCE(v_period.period_type, 'REGULAR') = 'HOLIDAY' THEN
    SELECT count(*) INTO v_missing_salary
    FROM public.prenomina_worker_entries e
    WHERE e.period_id = p_period_id
      AND (e.salary_scale_amount IS NULL OR e.salary_scale_amount <= 0)
      AND EXISTS (
        SELECT 1 FROM public.prenomina_holiday_entries he
        WHERE he.worker_entry_id = e.id AND (he.worked OR he.pay_if_not_worked) AND he.daily_hours > 0
      );
    IF v_missing_salary > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) con pago feriado sin salario escala configurado', v_missing_salary;
    END IF;

    SELECT count(*) INTO v_missing_hours
    FROM public.prenomina_worker_entries e
    WHERE e.period_id = p_period_id
      AND (e.workday_hours IS NULL OR e.workday_hours <= 0)
      -- En puestos ROTATIVO las horas del feriado salen de los turnos, no de la jornada
      AND NOT EXISTS (
        SELECT 1 FROM public.worker_position_assignments a
        JOIN public.organization_positions p ON p.id = a.position_id
        WHERE a.id = e.assignment_id AND p.schedule_mode = 'ROTATIVO'
      )
      AND EXISTS (
        SELECT 1 FROM public.prenomina_holiday_entries he
        WHERE he.worker_entry_id = e.id AND (he.worked OR he.pay_if_not_worked) AND he.day_weight > 0
      );
    IF v_missing_hours > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) con pago feriado sin jornada configurada en su Puesto', v_missing_hours;
    END IF;

    SELECT count(*) INTO v_missing_tenure
    FROM public.prenomina_worker_entries e
    WHERE e.period_id = p_period_id
      AND e.tenure_status <> 'OK'
      AND EXISTS (
        SELECT 1 FROM public.prenomina_holiday_entries he
        WHERE he.worker_entry_id = e.id AND (he.worked OR he.pay_if_not_worked) AND he.pay_tenure = true AND he.daily_hours > 0
      );
    IF v_missing_tenure > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) con pago de antigüedad en feriado sin antigüedad resoluble', v_missing_tenure;
    END IF;
  ELSIF COALESCE(v_period.period_type, 'REGULAR') = 'ROTATION' THEN
    -- En ROTATION no existe workday_hours: solo validar salario, antigüedad, académica y CLA
    SELECT count(*) INTO v_missing_salary
    FROM public.prenomina_worker_entries
    WHERE period_id = p_period_id
      AND (salary_scale_amount IS NULL OR salary_scale_amount <= 0);
    IF v_missing_salary > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) sin salario escala configurado', v_missing_salary;
    END IF;

    SELECT count(*) INTO v_missing_tenure
    FROM public.prenomina_worker_entries
    WHERE period_id = p_period_id
      AND tenure_status <> 'OK';
    IF v_missing_tenure > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) sin antigüedad resoluble (sin fecha de incorporación o sin tramo de la escala de antigüedad)', v_missing_tenure;
    END IF;

    SELECT count(*) INTO v_missing_academic
    FROM public.prenomina_worker_entries
    WHERE period_id = p_period_id
      AND academic_status <> 'OK';
    IF v_missing_academic > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) con categoría académica (Máster/Doctor) sin importe configurado', v_missing_academic;
    END IF;

    SELECT count(*) INTO v_missing_cla
    FROM public.prenomina_worker_entries
    WHERE period_id = p_period_id
      AND cla_applied = true
      AND (
        (cla_day_enabled AND cla_day_hourly_rate IS NULL)
        OR (cla_night_enabled AND (cla_night1_hourly_rate IS NULL OR cla_night2_hourly_rate IS NULL))
      );
    IF v_missing_cla > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) con CLA aplicada pero tarifas del Cargo incompletas', v_missing_cla;
    END IF;
  ELSE
    SELECT count(*) INTO v_missing_salary
    FROM public.prenomina_worker_entries
    WHERE period_id = p_period_id
      AND (salary_scale_amount IS NULL OR salary_scale_amount <= 0);
    IF v_missing_salary > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) sin salario escala configurado', v_missing_salary;
    END IF;

    SELECT count(*) INTO v_missing_hours
    FROM public.prenomina_worker_entries
    WHERE period_id = p_period_id
      AND (workday_hours IS NULL OR workday_hours <= 0);
    IF v_missing_hours > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) sin jornada configurada en su Puesto', v_missing_hours;
    END IF;

    SELECT count(*) INTO v_missing_tenure
    FROM public.prenomina_worker_entries
    WHERE period_id = p_period_id
      AND tenure_status <> 'OK';
    IF v_missing_tenure > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) sin antigüedad resoluble (sin fecha de incorporación o sin tramo de la escala de antigüedad)', v_missing_tenure;
    END IF;

    SELECT count(*) INTO v_missing_academic
    FROM public.prenomina_worker_entries
    WHERE period_id = p_period_id
      AND academic_status <> 'OK';
    IF v_missing_academic > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) con categoría académica (Máster/Doctor) sin importe configurado', v_missing_academic;
    END IF;

    SELECT count(*) INTO v_missing_cla
    FROM public.prenomina_worker_entries
    WHERE period_id = p_period_id
      AND cla_applied = true
      AND (
        (cla_day_enabled AND cla_day_hourly_rate IS NULL)
        OR (cla_night_enabled AND (cla_night1_hourly_rate IS NULL OR cla_night2_hourly_rate IS NULL))
      );
    IF v_missing_cla > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) con CLA aplicada pero tarifas del Cargo incompletas', v_missing_cla;
    END IF;
  END IF;

  UPDATE public.prenomina_periods SET
    status = 'CERRADA',
    closed_at = now(),
    closed_by = auth.uid(),
    updated_at = now()
  WHERE id = p_period_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_close_period(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_close_period(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prenomina_reopen_period(p_period_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_period public.prenomina_periods%ROWTYPE;
  v_pos record;
  v_from date;
BEGIN
  SELECT * INTO v_period FROM public.prenomina_periods WHERE id = p_period_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Período de prenómina no encontrado'; END IF;
  IF NOT public.can_manage_prenomina(v_period.organization_entity_id) THEN
    RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
  END IF;

  UPDATE public.prenomina_periods SET
    status = 'BORRADOR',
    closed_at = null,
    closed_by = null,
    updated_at = now()
  WHERE id = p_period_id;

  IF COALESCE(v_period.period_type, 'REGULAR') = 'ROTATION' THEN
    v_from := make_date(v_period.period_year, v_period.period_month, 1);
    FOR v_pos IN
      SELECT id FROM public.organization_positions
      WHERE organization_entity_id = v_period.organization_entity_id
        AND schedule_mode = 'ROTATIVO'
    LOOP
      PERFORM public.recalculate_position_shifts_from(v_pos.id, v_from, 'prenomina_reopen_period', NULL);
    END LOOP;
    PERFORM public.prenomina_refresh_workers_internal(p_period_id);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_reopen_period(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_reopen_period(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prenomina_delete_period(p_period_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_period public.prenomina_periods%ROWTYPE;
  v_pos record;
  v_from date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadministrador puede eliminar períodos de prenómina.'
      USING ERRCODE = '42501';
  END IF;

  IF p_period_id IS NULL THEN
    RAISE EXCEPTION 'Debe indicar el período de prenómina a eliminar.';
  END IF;

  SELECT * INTO v_period
  FROM public.prenomina_periods
  WHERE id = p_period_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Período de prenómina no encontrado.';
  END IF;

  DELETE FROM public.prenomina_periods
  WHERE id = p_period_id;

  IF COALESCE(v_period.period_type, 'REGULAR') = 'ROTATION' THEN
    v_from := make_date(v_period.period_year, v_period.period_month, 1);
    FOR v_pos IN
      SELECT id FROM public.organization_positions
      WHERE organization_entity_id = v_period.organization_entity_id
        AND schedule_mode = 'ROTATIVO'
    LOOP
      PERFORM public.recalculate_position_shifts_from(v_pos.id, v_from, 'prenomina_delete_period', NULL);
    END LOOP;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.prenomina_delete_period(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_delete_period(uuid) TO authenticated, service_role;

-- =============================================================================
-- Auto-refresco de borradores (trabajadores/asignaciones/contratos/feriados/turnos)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.handle_worker_prenomina_auto_refresh()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entity_id uuid;
  v_period record;
BEGIN
  IF TG_TABLE_NAME = 'workers' THEN
    v_entity_id := NEW.organization_entity_id;
  ELSIF TG_TABLE_NAME = 'worker_position_assignments' THEN
    SELECT organization_entity_id INTO v_entity_id
    FROM public.organization_positions
    WHERE id = NEW.position_id;

    IF v_entity_id IS NULL THEN
      SELECT w.organization_entity_id INTO v_entity_id
      FROM public.workers w
      WHERE w.id = NEW.worker_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'employment_contracts' THEN
    v_entity_id := NEW.organization_entity_id;

    IF v_entity_id IS NULL THEN
      SELECT w.organization_entity_id INTO v_entity_id
      FROM public.workers w
      WHERE w.id = NEW.worker_id;
    END IF;
  END IF;

  IF v_entity_id IS NOT NULL THEN
    FOR v_period IN
      SELECT id FROM public.prenomina_periods
      WHERE organization_entity_id = v_entity_id
        AND status = 'BORRADOR'
    LOOP
      PERFORM public.prenomina_refresh_workers_internal(v_period.id);
    END LOOP;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.handle_worker_prenomina_auto_refresh() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_worker_prenomina_auto_refresh() TO service_role;

CREATE OR REPLACE FUNCTION public.entity_annual_holidays_refresh_drafts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entity_id uuid;
  v_year integer;
  v_month integer;
  v_period record;
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_entity_id := NEW.organization_entity_id;
    v_year := NEW.holiday_year;
    v_month := extract(month FROM NEW.holiday_date)::integer;
    FOR v_period IN
      SELECT id, period_type FROM public.prenomina_periods
      WHERE organization_entity_id = v_entity_id
        AND period_year = v_year
        AND period_month = v_month
        AND status = 'BORRADOR'
    LOOP
      IF COALESCE(v_period.period_type, 'REGULAR') = 'ROTATION' THEN
        PERFORM public.prenomina_refresh_workers_internal(v_period.id);
      ELSIF public.can_manage_prenomina(v_entity_id) THEN
        PERFORM public.prenomina_refresh_workers(v_period.id);
      END IF;
    END LOOP;
  END IF;

  IF TG_OP IN ('DELETE', 'UPDATE') THEN
    IF TG_OP = 'DELETE'
       OR OLD.organization_entity_id IS DISTINCT FROM NEW.organization_entity_id
       OR extract(year FROM OLD.holiday_date)::integer IS DISTINCT FROM extract(year FROM NEW.holiday_date)::integer
       OR extract(month FROM OLD.holiday_date)::integer IS DISTINCT FROM extract(month FROM NEW.holiday_date)::integer THEN
      v_entity_id := OLD.organization_entity_id;
      v_year := OLD.holiday_year;
      v_month := extract(month FROM OLD.holiday_date)::integer;
      FOR v_period IN
        SELECT id, period_type FROM public.prenomina_periods
        WHERE organization_entity_id = v_entity_id
          AND period_year = v_year
          AND period_month = v_month
          AND status = 'BORRADOR'
      LOOP
        IF COALESCE(v_period.period_type, 'REGULAR') = 'ROTATION' THEN
          PERFORM public.prenomina_refresh_workers_internal(v_period.id);
        ELSIF public.can_manage_prenomina(v_entity_id) THEN
          PERFORM public.prenomina_refresh_workers(v_period.id);
        END IF;
      END LOOP;
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$function$;

REVOKE ALL ON FUNCTION public.entity_annual_holidays_refresh_drafts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.entity_annual_holidays_refresh_drafts() TO service_role;

-- Conectar recalculo de turnos (triggers de vacaciones, certificados, altas, versiones)
-- con el auto-refresco de borradores ROTATION (una sola llamada por recálculo).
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

  RETURN v_res;
END;
$function$;

REVOKE ALL ON FUNCTION public.recalculate_position_shifts_from(uuid, date, text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recalculate_position_shifts_from(uuid, date, text, date) TO service_role;

-- Refresca borradores ROTATION ante cambios manuales directos sobre position_shifts (assign/swap/revert)
CREATE OR REPLACE FUNCTION public.trg_refresh_draft_rotation_on_manual_shift()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos_id uuid;
  v_date date;
BEGIN
  IF pg_trigger_depth() > 1 OR COALESCE(current_setting('app.in_rotation_recalc', true), '0') = '1' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  v_pos_id := COALESCE(NEW.position_id, OLD.position_id);
  v_date := COALESCE(NEW.shift_date, OLD.shift_date);
  IF v_pos_id IS NOT NULL THEN
    PERFORM public.refresh_draft_rotation_prenominas_for_position(v_pos_id, v_date);
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_refresh_draft_rotation_on_manual_shift() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trg_refresh_draft_rotation_on_manual_shift() TO service_role;

DROP TRIGGER IF EXISTS trg_position_shifts_refresh_prenomina ON public.position_shifts;
CREATE TRIGGER trg_position_shifts_refresh_prenomina
  AFTER INSERT OR UPDATE OR DELETE ON public.position_shifts
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_refresh_draft_rotation_on_manual_shift();

COMMIT;
