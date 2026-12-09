-- =============================================================================
-- MIGRATION: 20261203000003_annual_holidays_and_holiday_prenomina.sql
-- 1. Ajustes -> Calendario anual (`public.entity_annual_holidays`) para configurar
--    los días feriados del año por entidad.
-- 2. La prenómina ordinaria (`REGULAR`) descuenta automáticamente los días feriados
--    configurados de `max_worked_days`, `absence_days_in_period` y `proposed_worked_days`.
-- 3. Permite crear más de una prenómina en los meses que tengan días feriados
--    configurados (`period_type = 'HOLIDAY'`, con `name` personalizado).
-- 4. Tabla `public.prenomina_holiday_entries` y RPCs para gestionar por trabajador
--    cada feriado (trabajó sí/no, si no trabajó pagar sí/no, sencillo 1x / doble 2x,
--    antigüedad opcional sencilla 1x / doble 2x) y exclusión de Excel cuando no se paga.
-- =============================================================================

BEGIN;

-------------------------------------------------------------------------------
-- 1. CALENDARIO ANUAL DE DÍAS FERIADOS POR ENTIDAD
-------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.entity_annual_holidays (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_client_id uuid NOT NULL REFERENCES public.company_clients(id) ON DELETE CASCADE,
    organization_entity_id uuid NOT NULL REFERENCES public.organization_entities(id) ON DELETE CASCADE,
    holiday_year integer NOT NULL,
    holiday_date date NOT NULL,
    name text NOT NULL,
    notes text,
    created_by uuid REFERENCES auth.users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT entity_annual_holidays_year_check CHECK (holiday_year BETWEEN 2000 AND 2100),
    CONSTRAINT entity_annual_holidays_date_year_check CHECK (extract(year FROM holiday_date)::integer = holiday_year),
    CONSTRAINT entity_annual_holidays_name_check CHECK (btrim(name) <> ''),
    CONSTRAINT entity_annual_holidays_entity_date_unique UNIQUE (organization_entity_id, holiday_date)
);

CREATE INDEX IF NOT EXISTS idx_entity_annual_holidays_entity_year
    ON public.entity_annual_holidays (organization_entity_id, holiday_year, holiday_date);

CREATE OR REPLACE FUNCTION public.entity_annual_holidays_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
    v_client_id uuid;
BEGIN
    SELECT oe.company_client_id INTO v_client_id
    FROM public.organization_entities oe
    WHERE oe.id = NEW.organization_entity_id;

    IF v_client_id IS NULL THEN
        RAISE EXCEPTION 'Entidad organizativa no encontrada';
    END IF;

    NEW.company_client_id := v_client_id;
    NEW.holiday_year := extract(year FROM NEW.holiday_date)::integer;
    NEW.name := btrim(coalesce(NEW.name, ''));
    NEW.notes := nullif(btrim(coalesce(NEW.notes, '')), '');
    IF TG_OP = 'INSERT' THEN
        NEW.created_by := COALESCE(NEW.created_by, auth.uid());
        NEW.created_at := COALESCE(NEW.created_at, now());
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_entity_annual_holidays_before_write ON public.entity_annual_holidays;
CREATE TRIGGER trg_entity_annual_holidays_before_write
    BEFORE INSERT OR UPDATE ON public.entity_annual_holidays
    FOR EACH ROW
    EXECUTE FUNCTION public.entity_annual_holidays_before_write();

ALTER TABLE public.entity_annual_holidays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS entity_annual_holidays_select ON public.entity_annual_holidays;
CREATE POLICY entity_annual_holidays_select
    ON public.entity_annual_holidays
    FOR SELECT
    TO authenticated
    USING (
        public.can_access_entity(organization_entity_id, 'prenomina.view')
        OR public.can_access_entity(organization_entity_id, 'prenomina.manage')
        OR public.can_access_entity(organization_entity_id, 'organization.view')
        OR public.can_access_entity(organization_entity_id, 'organization.manage')
    );

DROP POLICY IF EXISTS entity_annual_holidays_insert ON public.entity_annual_holidays;
CREATE POLICY entity_annual_holidays_insert
    ON public.entity_annual_holidays
    FOR INSERT
    TO authenticated
    WITH CHECK (
        public.can_access_entity(organization_entity_id, 'prenomina.manage')
        OR public.can_access_entity(organization_entity_id, 'organization.manage')
    );

DROP POLICY IF EXISTS entity_annual_holidays_update ON public.entity_annual_holidays;
CREATE POLICY entity_annual_holidays_update
    ON public.entity_annual_holidays
    FOR UPDATE
    TO authenticated
    USING (
        public.can_access_entity(organization_entity_id, 'prenomina.manage')
        OR public.can_access_entity(organization_entity_id, 'organization.manage')
    )
    WITH CHECK (
        public.can_access_entity(organization_entity_id, 'prenomina.manage')
        OR public.can_access_entity(organization_entity_id, 'organization.manage')
    );

DROP POLICY IF EXISTS entity_annual_holidays_delete ON public.entity_annual_holidays;
CREATE POLICY entity_annual_holidays_delete
    ON public.entity_annual_holidays
    FOR DELETE
    TO authenticated
    USING (
        public.can_access_entity(organization_entity_id, 'prenomina.manage')
        OR public.can_access_entity(organization_entity_id, 'organization.manage')
    );

REVOKE ALL ON TABLE public.entity_annual_holidays FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.entity_annual_holidays TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 2. EXTENDER PRENÓMINA PARA MÚLTIPLES PERÍODOS EN MESES CON FERIADOS
-------------------------------------------------------------------------------

ALTER TABLE public.prenomina_periods
    ADD COLUMN IF NOT EXISTS period_type text NOT NULL DEFAULT 'REGULAR',
    ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT 'Prenómina mensual',
    ADD COLUMN IF NOT EXISTS holiday_ids uuid[];

UPDATE public.prenomina_periods
SET
    period_type = COALESCE(NULLIF(btrim(period_type), ''), 'REGULAR'),
    name = CASE
        WHEN NULLIF(btrim(name), '') IS NULL THEN 'Prenómina mensual'
        ELSE btrim(name)
    END;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.prenomina_periods'::regclass
          AND conname = 'prenomina_periods_type_check'
    ) THEN
        ALTER TABLE public.prenomina_periods
            ADD CONSTRAINT prenomina_periods_type_check
            CHECK (period_type IN ('REGULAR', 'HOLIDAY'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.prenomina_periods'::regclass
          AND conname = 'prenomina_periods_name_not_empty'
    ) THEN
        ALTER TABLE public.prenomina_periods
            ADD CONSTRAINT prenomina_periods_name_not_empty
            CHECK (btrim(name) <> '');
    END IF;
END $$;

ALTER TABLE public.prenomina_periods
    DROP CONSTRAINT IF EXISTS prenomina_periods_entity_period_unique;

DROP INDEX IF EXISTS public.prenomina_periods_entity_period_unique;

CREATE UNIQUE INDEX IF NOT EXISTS prenomina_periods_regular_unique
    ON public.prenomina_periods (organization_entity_id, period_year, period_month)
    WHERE period_type = 'REGULAR';

CREATE UNIQUE INDEX IF NOT EXISTS prenomina_periods_entity_period_name_unique
    ON public.prenomina_periods (organization_entity_id, period_year, period_month, lower(btrim(name)));


-------------------------------------------------------------------------------
-- 3. DETALLE POR TRABAJADOR Y DÍA FERIADO (`prenomina_holiday_entries`)
-------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.prenomina_holiday_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    period_id uuid NOT NULL REFERENCES public.prenomina_periods(id) ON DELETE CASCADE,
    worker_entry_id uuid NOT NULL REFERENCES public.prenomina_worker_entries(id) ON DELETE CASCADE,
    organization_entity_id uuid NOT NULL REFERENCES public.organization_entities(id) ON DELETE CASCADE,
    holiday_id uuid REFERENCES public.entity_annual_holidays(id) ON DELETE SET NULL,
    holiday_date date NOT NULL,
    holiday_name_snapshot text NOT NULL,
    worked boolean NOT NULL DEFAULT false,
    pay_if_not_worked boolean NOT NULL DEFAULT true,
    payment_multiplier integer NOT NULL DEFAULT 1,
    pay_tenure boolean NOT NULL DEFAULT false,
    tenure_multiplier integer NOT NULL DEFAULT 1,
    day_weight numeric(4,2) NOT NULL DEFAULT 1.0,
    daily_hours numeric(6,2) NOT NULL DEFAULT 8,
    daily_hours_manual boolean NOT NULL DEFAULT false,
    payable_days numeric(6,2) NOT NULL DEFAULT 0,
    payable_hours numeric(10,4) NOT NULL DEFAULT 0,
    scale_salary_payment numeric(14,2) NOT NULL DEFAULT 0,
    tenure_hours numeric(10,4) NOT NULL DEFAULT 0,
    tenure_payment numeric(14,2) NOT NULL DEFAULT 0,
    total_payment numeric(14,2) NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT prenomina_holiday_entries_pay_mult_check CHECK (payment_multiplier IN (1, 2)),
    CONSTRAINT prenomina_holiday_entries_tenure_mult_check CHECK (tenure_multiplier IN (1, 2)),
    CONSTRAINT prenomina_holiday_entries_unique_day UNIQUE (worker_entry_id, holiday_date)
);

ALTER TABLE public.prenomina_holiday_entries
    ADD COLUMN IF NOT EXISTS day_weight numeric(4,2) NOT NULL DEFAULT 1.0,
    ADD COLUMN IF NOT EXISTS daily_hours_manual boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_prenomina_holiday_entries_period
    ON public.prenomina_holiday_entries (period_id, worker_entry_id, holiday_date);

ALTER TABLE public.prenomina_holiday_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS prenomina_holiday_entries_select ON public.prenomina_holiday_entries;
CREATE POLICY prenomina_holiday_entries_select
    ON public.prenomina_holiday_entries
    FOR SELECT
    TO authenticated
    USING (
        public.can_access_entity(organization_entity_id, 'prenomina.view')
        OR public.can_access_entity(organization_entity_id, 'prenomina.manage')
    );

REVOKE ALL ON TABLE public.prenomina_holiday_entries FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.prenomina_holiday_entries TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 3.1 HORAS PROGRAMADAS DE UN PUESTO EN UNA FECHA DETERMINADA
-------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.position_date_scheduled_hours(
  p_position_id uuid,
  p_date date,
  p_fallback_hours numeric DEFAULT 8
)
RETURNS numeric(6,2)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
  SELECT round(
    CASE
      WHEN p_position_id IS NULL THEN
        CASE
          WHEN extract(isodow from p_date)::int BETWEEN 1 AND 5 THEN COALESCE(p_fallback_hours, 8)
          ELSE 0
        END
      ELSE
        public.position_weekday_day_weight(p_position_id, extract(isodow from p_date)::int, true)
        * COALESCE(
            (SELECT p.daily_hours FROM public.organization_positions p WHERE p.id = p_position_id),
            p_fallback_hours,
            8
          )
    END,
    2
  )::numeric(6,2);
$$;

REVOKE EXECUTE ON FUNCTION public.position_date_scheduled_hours(uuid, date, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.position_date_scheduled_hours(uuid, date, numeric) TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 4. RECÁLCULO DE UN REGISTRO (`REGULAR` Y `HOLIDAY`)
-------------------------------------------------------------------------------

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

  -- REGULAR period calculation (unchanged)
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

REVOKE EXECUTE ON FUNCTION public.prenomina_recalc_entry(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_recalc_entry(uuid) TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 5. REFRESCAR TRABAJADORES (EXCLUYE FERIADOS EN `REGULAR` Y SINCRONIZA `HOLIDAY`)
-------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prenomina_refresh_workers(p_period_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
    v_period public.prenomina_periods%ROWTYPE;
    v_scale_id uuid;
    v_month_start date;
    v_month_end date;
    v_added integer := 0;
    v_is_holiday_period boolean := false;
BEGIN
    SELECT * INTO v_period FROM public.prenomina_periods WHERE id = p_period_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Período de prenómina no encontrado'; END IF;
    IF NOT public.can_manage_prenomina(v_period.organization_entity_id) THEN
        RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
    END IF;
    IF v_period.status <> 'BORRADOR' THEN
        RAISE EXCEPTION 'La prenómina está cerrada y no puede actualizarse';
    END IF;

    v_is_holiday_period := (COALESCE(v_period.period_type, 'REGULAR') = 'HOLIDAY');
    v_month_start := make_date(v_period.period_year, v_period.period_month, 1);
    v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;
    v_scale_id := public.resolve_salary_scale_for_entity(v_period.organization_entity_id);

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

    -- Insertar nuevas asignaciones que faltan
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
                      AND true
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

REVOKE EXECUTE ON FUNCTION public.prenomina_refresh_workers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_refresh_workers(uuid) TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 6. PRENÓMINA UPSERT INPUTS (DESCARTA FERIADOS EN `REGULAR`)
-------------------------------------------------------------------------------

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

REVOKE EXECUTE ON FUNCTION public.prenomina_upsert_inputs(uuid, numeric, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_upsert_inputs(uuid, numeric, numeric, numeric) TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 7. CREAR PERÍODO DE PRENÓMINA (`REGULAR` O `HOLIDAY` CON NOMBRE)
-------------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.prenomina_create_period(uuid, integer, integer);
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
  IF v_type NOT IN ('REGULAR', 'HOLIDAY') THEN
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

  -- HOLIDAY period: requiere al menos 1 día feriado configurado en el mes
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

REVOKE EXECUTE ON FUNCTION public.prenomina_create_period(uuid, integer, integer, text, text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_create_period(uuid, integer, integer, text, text, uuid[]) TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 8. GUARDAR CAPTURA DE DÍAS FERIADOS POR TRABAJADOR
-------------------------------------------------------------------------------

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

  -- Si no se va a pagar (no trabajó y no se paga), se quita de la prenómina
  IF NOT v_worked AND NOT v_pay_if_not_worked THEN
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
          v_sched_hours := public.position_date_scheduled_hours(
            v_position_id,
            v_holiday_date,
            COALESCE(v_entry.workday_hours, 8)
          );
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

REVOKE EXECUTE ON FUNCTION public.prenomina_save_holiday_config(uuid, boolean, boolean, integer, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_save_holiday_config(uuid, boolean, boolean, integer, boolean, integer) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.prenomina_save_holiday_entries(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_save_holiday_entries(uuid, jsonb) TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 9. CERRAR PERÍODO (SOPORTA `REGULAR` Y `HOLIDAY`)
-------------------------------------------------------------------------------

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
        WHERE he.worker_entry_id = e.id AND (he.worked OR he.pay_if_not_worked)
      );
    IF v_missing_salary > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) con pago feriado sin salario escala configurado', v_missing_salary;
    END IF;

    SELECT count(*) INTO v_missing_hours
    FROM public.prenomina_worker_entries e
    WHERE e.period_id = p_period_id
      AND (e.workday_hours IS NULL OR e.workday_hours <= 0)
      AND EXISTS (
        SELECT 1 FROM public.prenomina_holiday_entries he
        WHERE he.worker_entry_id = e.id AND (he.worked OR he.pay_if_not_worked)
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
        WHERE he.worker_entry_id = e.id AND (he.worked OR he.pay_if_not_worked) AND he.pay_tenure = true
      );
    IF v_missing_tenure > 0 THEN
      RAISE EXCEPTION 'No se puede cerrar: % trabajador(es) con pago de antigüedad en feriado sin antigüedad resoluble', v_missing_tenure;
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

REVOKE EXECUTE ON FUNCTION public.prenomina_close_period(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_close_period(uuid) TO authenticated, service_role;


-------------------------------------------------------------------------------
-- 10. AUTO-REFRESCO DE BORRADORES AL MODIFICAR EL CALENDARIO ANUAL
-------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.entity_annual_holidays_refresh_drafts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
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
    IF public.can_manage_prenomina(v_entity_id) THEN
      FOR v_period IN
        SELECT id FROM public.prenomina_periods
        WHERE organization_entity_id = v_entity_id
          AND period_year = v_year
          AND period_month = v_month
          AND status = 'BORRADOR'
      LOOP
        PERFORM public.prenomina_refresh_workers(v_period.id);
      END LOOP;
    END IF;
  END IF;

  IF TG_OP IN ('DELETE', 'UPDATE') THEN
    IF TG_OP = 'DELETE'
       OR OLD.organization_entity_id IS DISTINCT FROM NEW.organization_entity_id
       OR extract(year FROM OLD.holiday_date)::integer IS DISTINCT FROM extract(year FROM NEW.holiday_date)::integer
       OR extract(month FROM OLD.holiday_date)::integer IS DISTINCT FROM extract(month FROM NEW.holiday_date)::integer THEN
      v_entity_id := OLD.organization_entity_id;
      v_year := OLD.holiday_year;
      v_month := extract(month FROM OLD.holiday_date)::integer;
      IF public.can_manage_prenomina(v_entity_id) THEN
        FOR v_period IN
          SELECT id FROM public.prenomina_periods
          WHERE organization_entity_id = v_entity_id
            AND period_year = v_year
            AND period_month = v_month
            AND status = 'BORRADOR'
        LOOP
          PERFORM public.prenomina_refresh_workers(v_period.id);
        END LOOP;
      END IF;
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_entity_annual_holidays_refresh_drafts ON public.entity_annual_holidays;
CREATE TRIGGER trg_entity_annual_holidays_refresh_drafts
  AFTER INSERT OR UPDATE OR DELETE ON public.entity_annual_holidays
  FOR EACH ROW
  EXECUTE FUNCTION public.entity_annual_holidays_refresh_drafts();

COMMIT;
