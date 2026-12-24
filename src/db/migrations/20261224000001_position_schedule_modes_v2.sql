-- =============================================================================
-- 20261224000001_position_schedule_modes_v2.sql
-- Fase A — Turnos rotativos (nueva especificación, A1–A9 + Regla 10)
-- =============================================================================
-- Sustituye por completo la implementación anterior de Fase 1 / Fase 2.
-- No modifica 20261223000001_regular_prenomina_exclude_holidays.sql.
--
-- Incluye:
--   A1. organization_positions.schedule_mode CHECK ('REGULAR', 'ROTATIVO').
--       Elimina IRREGULAR y rotation_start_date.
--   A2. Elimina organization_positions.shift_hours. Helper único:
--       public.compute_shift_duration_hours(time, time).
--   A3. En ROTATIVO, daily_hours, weekly_hours y monthly_hours son NULL.
--   A4. organization_positions.excess_percent numeric(6,2) NOT NULL DEFAULT 25
--       CHECK (excess_percent >= 0).
--   A5. Contratos, documentos y anexos compatibles con ROTATIVO sin bloquear:
--       format_position_schedule_text, validate_position_contract_readiness,
--       contract_formalized_conditions, get_contract_document_data,
--       validate_contract_document_data y create_contract_addendum.
--   A6. worker_position_assignments.plaza_number (positivo, sin solapamiento).
--   A7. Tabla position_rotation_versions con RLS igual que entity_annual_holidays.
--   A8. Transición REGULAR <-> ROTATIVO con confirmación, borradores afectados
--       y primer turno por trabajador al pasar de REGULAR a ROTATIVO.
--   A9. worker_position_assignments.first_shift_date y first_shift_time,
--       validados y cableados en las 7 RPCs de asignación.
--   Regla 10. Interruptor único public.is_rotativo_schedule_enabled() = false.
-- =============================================================================

BEGIN;

-- =============================================================================
-- Regla 10: Interruptor único de publicación (mantener false hasta aprobación)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.is_rotativo_schedule_enabled()
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT false;
$function$;

REVOKE ALL ON FUNCTION public.is_rotativo_schedule_enabled() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_rotativo_schedule_enabled() TO authenticated, service_role;

-- =============================================================================
-- A2: Helper único de duración de turno y ventana horaria
-- =============================================================================
CREATE OR REPLACE FUNCTION public.compute_shift_duration_hours(
  p_start time without time zone,
  p_end time without time zone
)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_start_sec numeric;
  v_end_sec numeric;
BEGIN
  IF p_start IS NULL OR p_end IS NULL THEN
    RETURN NULL;
  END IF;
  v_start_sec := extract(epoch FROM p_start);
  v_end_sec := extract(epoch FROM p_end);
  IF v_end_sec <= v_start_sec THEN
    v_end_sec := v_end_sec + 86400;
  END IF;
  RETURN round((v_end_sec - v_start_sec) / 3600.0, 2);
END;
$function$;

REVOKE ALL ON FUNCTION public.compute_shift_duration_hours(time without time zone, time without time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_shift_duration_hours(time without time zone, time without time zone) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_time_within_shift_window(
  p_time time without time zone,
  p_start time without time zone,
  p_end time without time zone
)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  IF p_time IS NULL OR p_start IS NULL OR p_end IS NULL THEN
    RETURN false;
  END IF;
  -- Turno de 24 horas (fin == inicio): cualquier hora del día está dentro.
  IF p_start = p_end THEN
    RETURN true;
  END IF;
  -- Turno diurno (fin > inicio): [inicio, fin)
  IF p_start < p_end THEN
    RETURN p_time >= p_start AND p_time < p_end;
  END IF;
  -- Turno que cruza medianoche (fin < inicio): [inicio, 24:00) U [00:00, fin)
  RETURN p_time >= p_start OR p_time < p_end;
END;
$function$;

REVOKE ALL ON FUNCTION public.is_time_within_shift_window(time without time zone, time without time zone, time without time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_time_within_shift_window(time without time zone, time without time zone, time without time zone) TO authenticated, service_role;

-- =============================================================================
-- A1, A2, A3, A4: Columnas y restricciones en public.organization_positions
-- =============================================================================
ALTER TABLE public.organization_positions
  DROP CONSTRAINT IF EXISTS organization_positions_schedule_mode_check,
  DROP CONSTRAINT IF EXISTS organization_positions_shift_hours_check,
  DROP CONSTRAINT IF EXISTS organization_positions_shift_fields_check,
  DROP CONSTRAINT IF EXISTS organization_positions_excess_percent_check;

ALTER TABLE public.organization_positions
  ADD COLUMN IF NOT EXISTS schedule_mode text NOT NULL DEFAULT 'REGULAR',
  ADD COLUMN IF NOT EXISTS shift_start_time time,
  ADD COLUMN IF NOT EXISTS shift_end_time time,
  ADD COLUMN IF NOT EXISTS excess_percent numeric(6,2) NOT NULL DEFAULT 25;

-- No convertir en silencio puestos IRREGULAR de la migración anterior: detener indicando cuáles son
DO $$
DECLARE
  v_irregular_list text;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'organization_positions'
      AND column_name = 'schedule_mode'
  ) THEN
    SELECT string_agg(
      format('%s (id=%s, entidad=%s)', name, id, organization_entity_id),
      ', '
      ORDER BY organization_entity_id, name, id
    )
    INTO v_irregular_list
    FROM public.organization_positions
    WHERE schedule_mode = 'IRREGULAR';

    IF v_irregular_list IS NOT NULL THEN
      RAISE EXCEPTION 'No se puede aplicar 20261224000001 porque existen puestos con schedule_mode = IRREGULAR: %', v_irregular_list;
    END IF;
  END IF;
END $$;

UPDATE public.organization_positions
SET daily_hours = NULL,
    weekly_hours = NULL,
    monthly_hours = NULL
WHERE schedule_mode = 'ROTATIVO';

ALTER TABLE public.organization_positions
  DROP COLUMN IF EXISTS shift_hours,
  DROP COLUMN IF EXISTS rotation_start_date;

ALTER TABLE public.organization_positions
  ALTER COLUMN daily_hours DROP NOT NULL,
  ALTER COLUMN weekly_hours DROP NOT NULL,
  ALTER COLUMN monthly_hours DROP NOT NULL;

ALTER TABLE public.organization_positions
  ADD CONSTRAINT organization_positions_schedule_mode_check
  CHECK (schedule_mode IN ('REGULAR', 'ROTATIVO'));

ALTER TABLE public.organization_positions
  ADD CONSTRAINT organization_positions_excess_percent_check
  CHECK (excess_percent >= 0);

ALTER TABLE public.organization_positions
  ADD CONSTRAINT organization_positions_shift_fields_check
  CHECK (
    (
      schedule_mode = 'REGULAR'
      AND shift_start_time IS NULL
      AND shift_end_time IS NULL
    )
    OR (
      schedule_mode = 'ROTATIVO'
      AND shift_start_time IS NOT NULL
      AND shift_end_time IS NOT NULL
      AND daily_hours IS NULL
      AND weekly_hours IS NULL
      AND monthly_hours IS NULL
    )
  );

-- =============================================================================
-- A6 & A9: Columnas de plaza y primer turno en public.worker_position_assignments
-- =============================================================================
ALTER TABLE public.worker_position_assignments
  DROP CONSTRAINT IF EXISTS wpa_plaza_number_positive_check,
  DROP CONSTRAINT IF EXISTS wpa_first_shift_pair_check;

ALTER TABLE public.worker_position_assignments
  ADD COLUMN IF NOT EXISTS plaza_number integer,
  ADD COLUMN IF NOT EXISTS first_shift_date date,
  ADD COLUMN IF NOT EXISTS first_shift_time time;

ALTER TABLE public.worker_position_assignments
  ADD CONSTRAINT wpa_plaza_number_positive_check
  CHECK (plaza_number IS NULL OR plaza_number >= 1);

ALTER TABLE public.worker_position_assignments
  ADD CONSTRAINT wpa_first_shift_pair_check
  CHECK (
    (first_shift_date IS NULL AND first_shift_time IS NULL)
    OR (first_shift_date IS NOT NULL AND first_shift_time IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS idx_wpa_position_plaza
  ON public.worker_position_assignments (position_id, plaza_number)
  WHERE plaza_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_wpa_position_first_shift_date
  ON public.worker_position_assignments (position_id, first_shift_date)
  WHERE first_shift_date IS NOT NULL;

COMMENT ON COLUMN public.worker_position_assignments.first_shift_date IS
  'Día en que EMPIEZA el turno del puesto. En turnos que cruzan la medianoche (por ejemplo 19:00–07:00), una hora anterior a la de inicio (por ejemplo 03:00) con fecha 31/12/2026 corresponde a la madrugada del 01/01/2027.';

-- =============================================================================
-- A7: Historial de versiones de rotación (position_rotation_versions)
--     RLS igual que entity_annual_holidays (20261203000003, líneas 76–125)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.position_rotation_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_entity_id uuid NOT NULL REFERENCES public.organization_entities(id) ON DELETE CASCADE,
  position_id uuid NOT NULL REFERENCES public.organization_positions(id) ON DELETE CASCADE,
  effective_from date NOT NULL,
  effective_to date,
  authorized_quantity integer NOT NULL CHECK (authorized_quantity >= 1),
  shift_start_time time NOT NULL,
  shift_end_time time NOT NULL,
  initial_plaza integer NOT NULL DEFAULT 1 CHECK (initial_plaza >= 1),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT position_rotation_versions_initial_plaza_le_qty CHECK (initial_plaza <= authorized_quantity),
  CONSTRAINT position_rotation_versions_date_range_check CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT position_rotation_versions_unique_pos_date UNIQUE (position_id, effective_from)
);

ALTER TABLE public.position_rotation_versions
  ADD COLUMN IF NOT EXISTS effective_to date;

ALTER TABLE public.position_rotation_versions
  DROP CONSTRAINT IF EXISTS position_rotation_versions_date_range_check;
ALTER TABLE public.position_rotation_versions
  ADD CONSTRAINT position_rotation_versions_date_range_check
  CHECK (effective_to IS NULL OR effective_to >= effective_from);

CREATE INDEX IF NOT EXISTS idx_position_rotation_versions_entity
  ON public.position_rotation_versions (organization_entity_id);
CREATE INDEX IF NOT EXISTS idx_position_rotation_versions_pos_date
  ON public.position_rotation_versions (position_id, effective_from DESC);

CREATE OR REPLACE FUNCTION public.position_rotation_versions_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pos_entity uuid;
BEGIN
  SELECT organization_entity_id INTO v_pos_entity
  FROM public.organization_positions
  WHERE id = NEW.position_id;

  IF v_pos_entity IS NULL THEN
    RAISE EXCEPTION 'Puesto no encontrado';
  END IF;

  IF NEW.organization_entity_id IS NULL THEN
    NEW.organization_entity_id := v_pos_entity;
  ELSIF NEW.organization_entity_id <> v_pos_entity THEN
    RAISE EXCEPTION 'La entidad no coincide con la del puesto';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.created_at := COALESCE(NEW.created_at, now());
    NEW.created_by := COALESCE(NEW.created_by, auth.uid());
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_position_rotation_versions_before_write ON public.position_rotation_versions;
CREATE TRIGGER trg_position_rotation_versions_before_write
  BEFORE INSERT OR UPDATE ON public.position_rotation_versions
  FOR EACH ROW
  EXECUTE FUNCTION public.position_rotation_versions_before_write();

ALTER TABLE public.position_rotation_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS position_rotation_versions_select ON public.position_rotation_versions;
CREATE POLICY position_rotation_versions_select
  ON public.position_rotation_versions
  FOR SELECT
  TO authenticated
  USING (
    public.can_access_entity(organization_entity_id, 'staffing.view')
    OR public.can_access_entity(organization_entity_id, 'staffing.manage')
    OR public.can_access_entity(organization_entity_id, 'prenomina.view')
    OR public.can_access_entity(organization_entity_id, 'prenomina.manage')
    OR public.can_access_entity(organization_entity_id, 'organization.view')
    OR public.can_access_entity(organization_entity_id, 'organization.manage')
  );

DROP POLICY IF EXISTS position_rotation_versions_insert ON public.position_rotation_versions;
CREATE POLICY position_rotation_versions_insert
  ON public.position_rotation_versions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.can_access_entity(organization_entity_id, 'staffing.manage')
    OR public.can_access_entity(organization_entity_id, 'organization.manage')
  );

DROP POLICY IF EXISTS position_rotation_versions_update ON public.position_rotation_versions;
CREATE POLICY position_rotation_versions_update
  ON public.position_rotation_versions
  FOR UPDATE
  TO authenticated
  USING (
    public.can_access_entity(organization_entity_id, 'staffing.manage')
    OR public.can_access_entity(organization_entity_id, 'organization.manage')
  )
  WITH CHECK (
    public.can_access_entity(organization_entity_id, 'staffing.manage')
    OR public.can_access_entity(organization_entity_id, 'organization.manage')
  );

DROP POLICY IF EXISTS position_rotation_versions_delete ON public.position_rotation_versions;
CREATE POLICY position_rotation_versions_delete
  ON public.position_rotation_versions
  FOR DELETE
  TO authenticated
  USING (
    public.can_access_entity(organization_entity_id, 'staffing.manage')
    OR public.can_access_entity(organization_entity_id, 'organization.manage')
  );

REVOKE ALL ON TABLE public.position_rotation_versions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.position_rotation_versions TO authenticated, service_role;

-- =============================================================================
-- A7: Helpers de rotación teórica y creación de la primera versión
-- =============================================================================
CREATE OR REPLACE FUNCTION public.compute_theoretical_plaza(
  p_position_id uuid,
  p_date date
)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_ver public.position_rotation_versions%ROWTYPE;
  v_first_ver public.position_rotation_versions%ROWTYPE;
  v_offset integer;
BEGIN
  IF p_position_id IS NULL OR p_date IS NULL THEN
    RETURN NULL;
  END IF;

  -- 1. Versión que cubre exactamente p_date
  SELECT * INTO v_ver
  FROM public.position_rotation_versions rv
  WHERE rv.position_id = p_position_id
    AND rv.effective_from <= p_date
    AND (rv.effective_to IS NULL OR rv.effective_to >= p_date)
  ORDER BY rv.effective_from DESC
  LIMIT 1;

  IF FOUND THEN
    v_offset := v_ver.initial_plaza - 1 + (p_date - v_ver.effective_from);
    RETURN (((v_offset % v_ver.authorized_quantity) + v_ver.authorized_quantity) % v_ver.authorized_quantity) + 1;
  END IF;

  -- 2. Si p_date es anterior a la primera versión, extender el ciclo hacia atrás con módulo positivo
  SELECT * INTO v_first_ver
  FROM public.position_rotation_versions rv
  WHERE rv.position_id = p_position_id
  ORDER BY rv.effective_from ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF p_date < v_first_ver.effective_from THEN
    v_offset := v_first_ver.initial_plaza - 1 + (p_date - v_first_ver.effective_from);
    RETURN (((v_offset % v_first_ver.authorized_quantity) + v_first_ver.authorized_quantity) % v_first_ver.authorized_quantity) + 1;
  END IF;

  -- 3. Entre una versión cerrada y la siguiente (o tras el cierre sin nueva versión): NULL
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.compute_theoretical_plaza(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_theoretical_plaza(uuid, date) TO service_role;

CREATE OR REPLACE FUNCTION public.ensure_position_rotation_version_on_first_shift(
  p_position_id uuid,
  p_first_shift_date date,
  p_plaza_number integer
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos public.organization_positions%ROWTYPE;
BEGIN
  IF p_position_id IS NULL OR p_first_shift_date IS NULL THEN
    RETURN;
  END IF;

  SELECT * INTO v_pos
  FROM public.organization_positions
  WHERE id = p_position_id
  FOR UPDATE;

  IF NOT FOUND OR COALESCE(v_pos.schedule_mode, 'REGULAR') <> 'ROTATIVO' THEN
    RETURN;
  END IF;

  -- Si ya existe una versión abierta (effective_to IS NULL), un primer turno no la cambia
  IF EXISTS (
    SELECT 1
    FROM public.position_rotation_versions rv
    WHERE rv.position_id = p_position_id
      AND rv.effective_to IS NULL
  ) THEN
    RETURN;
  END IF;

  IF p_plaza_number IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'El primer trabajador de la rotación debe ocupar la plaza 1';
  END IF;

  -- Sustituir versiones desde esa fecha o posteriores y cerrar cualquier versión anterior solapada
  DELETE FROM public.position_rotation_versions
  WHERE position_id = p_position_id
    AND effective_from >= p_first_shift_date;

  UPDATE public.position_rotation_versions
  SET effective_to = p_first_shift_date - 1,
      updated_at = now()
  WHERE position_id = p_position_id
    AND effective_from < p_first_shift_date
    AND (effective_to IS NULL OR effective_to >= p_first_shift_date);

  INSERT INTO public.position_rotation_versions (
    organization_entity_id,
    position_id,
    effective_from,
    effective_to,
    authorized_quantity,
    shift_start_time,
    shift_end_time,
    initial_plaza,
    created_by
  ) VALUES (
    v_pos.organization_entity_id,
    v_pos.id,
    p_first_shift_date,
    NULL,
    v_pos.authorized_quantity,
    v_pos.shift_start_time,
    v_pos.shift_end_time,
    1,
    auth.uid()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_position_rotation_version_on_first_shift(uuid, date, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_position_rotation_version_on_first_shift(uuid, date, integer) TO service_role;

-- =============================================================================
-- Helper de validación para plaza y primer turno (A6 & A9)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.validate_rotation_assignment_fields(
  p_position_id uuid,
  p_assignment_start_date date,
  p_plaza_number integer,
  p_first_shift_date date,
  p_first_shift_time time without time zone,
  p_exclude_assignment_id uuid DEFAULT NULL,
  p_allow_null_first_shift boolean DEFAULT false,
  p_assignment_end_date date DEFAULT NULL
)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos public.organization_positions%ROWTYPE;
  v_conflict_worker text;
BEGIN
  SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Puesto no encontrado';
  END IF;

  IF COALESCE(v_pos.schedule_mode, 'REGULAR') <> 'ROTATIVO' THEN
    IF p_plaza_number IS NOT NULL OR p_first_shift_date IS NOT NULL OR p_first_shift_time IS NOT NULL THEN
      RAISE EXCEPTION 'La plaza y el primer turno solo aplican a puestos ROTATIVO';
    END IF;
    RETURN;
  END IF;

  -- Validar pareja fecha/hora del primer turno
  IF (p_first_shift_date IS NULL) <> (p_first_shift_time IS NULL) THEN
    RAISE EXCEPTION 'Debe indicar tanto la fecha como la hora del primer turno';
  END IF;

  IF NOT p_allow_null_first_shift THEN
    IF p_plaza_number IS NULL THEN
      RAISE EXCEPTION 'El número de plaza es obligatorio para puestos ROTATIVO';
    END IF;
    IF p_first_shift_date IS NULL OR p_first_shift_time IS NULL THEN
      RAISE EXCEPTION 'La fecha y la hora del primer turno son obligatorias para puestos ROTATIVO';
    END IF;
  END IF;

  IF p_plaza_number IS NOT NULL THEN
    IF p_plaza_number < 1 OR p_plaza_number > v_pos.authorized_quantity THEN
      RAISE EXCEPTION 'El número de plaza debe estar entre 1 y %', v_pos.authorized_quantity;
    END IF;

    SELECT concat_ws(' ', w.first_name, w.first_surname, w.second_surname)
      INTO v_conflict_worker
    FROM public.worker_position_assignments a
    JOIN public.workers w ON w.id = a.worker_id
    WHERE a.position_id = p_position_id
      AND a.plaza_number = p_plaza_number
      AND (p_exclude_assignment_id IS NULL OR a.id <> p_exclude_assignment_id)
      AND w.employment_status = 'active'
      AND daterange(a.start_date, COALESCE(a.end_date, 'infinity'::date), '[]')
          && daterange(p_assignment_start_date, COALESCE(p_assignment_end_date, 'infinity'::date), '[]')
    LIMIT 1;

    IF v_conflict_worker IS NOT NULL THEN
      RAISE EXCEPTION 'La plaza % ya está ocupada en esas fechas por %', p_plaza_number, v_conflict_worker;
    END IF;
  END IF;

  IF p_first_shift_date IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.position_rotation_versions rv
      WHERE rv.position_id = p_position_id
        AND rv.effective_to IS NULL
    ) AND p_plaza_number IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'El primer trabajador de la rotación debe ocupar la plaza 1';
    END IF;

    IF p_assignment_start_date IS NOT NULL AND p_first_shift_date < p_assignment_start_date THEN
      RAISE EXCEPTION 'La fecha del primer turno no puede ser anterior al inicio de la asignación (%)',
        to_char(p_assignment_start_date, 'DD/MM/YYYY');
    END IF;

    IF NOT public.is_time_within_shift_window(p_first_shift_time, v_pos.shift_start_time, v_pos.shift_end_time) THEN
      RAISE EXCEPTION 'La hora del primer turno (%) debe estar dentro de la ventana del turno (%–%)',
        to_char(p_first_shift_time, 'HH24:MI'),
        to_char(v_pos.shift_start_time, 'HH24:MI'),
        to_char(v_pos.shift_end_time, 'HH24:MI');
    END IF;

    SELECT concat_ws(' ', w.first_name, w.first_surname, w.second_surname)
      INTO v_conflict_worker
    FROM public.worker_position_assignments a
    JOIN public.workers w ON w.id = a.worker_id
    WHERE a.position_id = p_position_id
      AND a.first_shift_date = p_first_shift_date
      AND (p_exclude_assignment_id IS NULL OR a.id <> p_exclude_assignment_id)
      AND (a.end_date IS NULL OR a.end_date >= p_first_shift_date)
    LIMIT 1;

    IF v_conflict_worker IS NOT NULL THEN
      RAISE EXCEPTION 'Ya existe un trabajador (%) en este puesto con primer turno el %',
        v_conflict_worker, to_char(p_first_shift_date, 'DD/MM/YYYY');
    END IF;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.validate_rotation_assignment_fields(uuid, date, integer, date, time without time zone, uuid, boolean, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_rotation_assignment_fields(uuid, date, integer, date, time without time zone, uuid, boolean, date) TO service_role;

-- =============================================================================
-- Versionado de funciones previas sin cambios
-- =============================================================================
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
  if e <= s then e := e + 1440; end if;
  foreach k in array array[-1440, 0, 1440] loop
    m1 := m1 + greatest(0, least(e, 1380 + k) - greatest(s, 1140 + k));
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

-- =============================================================================
-- A5: format_position_schedule_text (solo REGULAR y ROTATIVO; horas calculadas)
-- =============================================================================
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

  IF v_mode = 'ROTATIVO' THEN
    IF v_pos.shift_start_time IS NULL OR v_pos.shift_end_time IS NULL THEN
      RETURN NULL;
    END IF;

    v_hours_num := public.compute_shift_duration_hours(v_pos.shift_start_time, v_pos.shift_end_time);
    v_hours_text := CASE
      WHEN v_hours_num IS NOT NULL
        THEN ' de ' || public.format_hours_text(v_hours_num) ||
             CASE WHEN v_hours_num = 1 THEN ' hora' ELSE ' horas' END || ','
      ELSE ''
    END;
    v_start_label := to_char(v_pos.shift_start_time, 'HH24:MI');
    v_end_label := to_char(v_pos.shift_end_time, 'HH24:MI');
    v_next_day := CASE WHEN v_pos.shift_end_time <= v_pos.shift_start_time THEN ' del día siguiente' ELSE '' END;

    RETURN 'Turno rotativo' || v_hours_text || ' de ' || v_start_label || ' a ' || v_end_label || v_next_day || ', según calendario de turnos';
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

-- =============================================================================
-- A8: Impacto de transición de modalidad REGULAR <-> ROTATIVO
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_position_mode_transition_impact(p_position_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos public.organization_positions%ROWTYPE;
  v_today date := public.cuba_current_date();
  v_workers jsonb := '[]'::jsonb;
  v_drafts jsonb := '[]'::jsonb;
  v_has_worked_shifts boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Puesto no encontrado';
  END IF;

  IF NOT (
    public.can_access_entity(v_pos.organization_entity_id, 'staffing.view')
    OR public.can_access_entity(v_pos.organization_entity_id, 'staffing.manage')
  ) THEN
    RAISE EXCEPTION 'No tiene permiso para consultar este puesto';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'assignment_id', a.id,
    'worker_id', w.id,
    'worker_name', concat_ws(' ', w.first_name, w.first_surname, w.second_surname),
    'start_date', a.start_date,
    'plaza_number', a.plaza_number,
    'first_shift_date', a.first_shift_date,
    'first_shift_time', CASE WHEN a.first_shift_time IS NOT NULL THEN to_char(a.first_shift_time, 'HH24:MI') ELSE NULL END
  ) ORDER BY a.start_date, w.first_surname, w.first_name), '[]'::jsonb)
  INTO v_workers
  FROM public.worker_position_assignments a
  JOIN public.workers w ON w.id = a.worker_id
  WHERE a.position_id = p_position_id
    AND a.is_current = true
    AND (a.end_date IS NULL OR a.end_date >= v_today)
    AND w.employment_status = 'active';

  IF to_regclass('public.prenomina_periods') IS NOT NULL
     AND to_regclass('public.prenomina_worker_entries') IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'period_id', p.id,
      'year', p.period_year,
      'month', p.period_month,
      'status', p.status,
      'affected_workers', sub.cnt
    ) ORDER BY p.period_year DESC, p.period_month DESC), '[]'::jsonb)
    INTO v_drafts
    FROM (
      SELECT e.period_id, COUNT(DISTINCT e.worker_id) AS cnt
      FROM public.prenomina_worker_entries e
      JOIN public.worker_position_assignments a ON a.worker_id = e.worker_id
      WHERE a.position_id = p_position_id
        AND a.is_current = true
      GROUP BY e.period_id
    ) sub
    JOIN public.prenomina_periods p ON p.id = sub.period_id
    WHERE p.organization_entity_id = v_pos.organization_entity_id
      AND p.status = 'BORRADOR';
  END IF;

  IF to_regclass('public.position_shifts') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.position_shifts ps
      WHERE ps.position_id = p_position_id
        AND ps.start_at < v_today::timestamp
    ) INTO v_has_worked_shifts;
  END IF;

  RETURN jsonb_build_object(
    'position_id', v_pos.id,
    'current_mode', COALESCE(v_pos.schedule_mode, 'REGULAR'),
    'authorized_quantity', v_pos.authorized_quantity,
    'shift_start_time', CASE WHEN v_pos.shift_start_time IS NOT NULL THEN to_char(v_pos.shift_start_time, 'HH24:MI') ELSE NULL END,
    'shift_end_time', CASE WHEN v_pos.shift_end_time IS NOT NULL THEN to_char(v_pos.shift_end_time, 'HH24:MI') ELSE NULL END,
    'active_workers', v_workers,
    'draft_periods', v_drafts,
    'has_worked_shifts', v_has_worked_shifts
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_position_mode_transition_impact(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_position_mode_transition_impact(uuid) TO authenticated, service_role;

-- =============================================================================
-- A1–A4, A7, A8 & Regla 10: save_position_with_schedule
-- =============================================================================
DROP FUNCTION IF EXISTS public.save_position_with_schedule(uuid, uuid, uuid, text, text, integer, text, numeric, numeric, numeric, integer, text, jsonb, text, text, numeric, time without time zone, time without time zone, date);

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
  p_shift_start_time time DEFAULT NULL,
  p_shift_end_time time DEFAULT NULL,
  p_excess_percent numeric DEFAULT 25,
  p_mode_transition_confirmed boolean DEFAULT false,
  p_worker_first_shifts jsonb DEFAULT NULL,
  p_rotation_effective_from date DEFAULT NULL
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entity_exists boolean := false;
  v_job public.organization_jobs%ROWTYPE;
  v_old_pos public.organization_positions%ROWTYPE;
  v_old_mode text := NULL;
  v_jobcard jsonb;
  v_pos_id uuid;
  v_next_order integer := 1;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_location text := nullif(btrim(coalesce(p_work_location, '')), '');
  v_notes text := nullif(btrim(coalesce(p_schedule_notes, '')), '');
  v_work_content text := nullif(btrim(coalesce(p_work_content, '')), '');
  v_mode text := upper(btrim(coalesce(p_schedule_mode, 'REGULAR')));
  v_daily_hours numeric := p_daily_hours;
  v_weekly_hours numeric := p_weekly_hours;
  v_monthly_hours numeric := p_monthly_hours;
  v_shift_start time := p_shift_start_time;
  v_shift_end time := p_shift_end_time;
  v_excess_percent numeric := COALESCE(p_excess_percent, 25);
  v_seg_count integer := 0;
  v_active_count integer := 0;
  v_today date := public.cuba_current_date();
  v_item jsonb;
  v_w_assignment_id uuid;
  v_w_plaza integer;
  v_w_date date;
  v_w_time time;
  v_w_rec record;
  v_assigned_count integer := 0;
  v_seen_assignments uuid[] := ARRAY[]::uuid[];
  v_missing_workers text;
  v_over_plaza_workers text;
  v_has_rotation_version boolean := false;
  v_rotation_changed boolean := false;
  v_prev_plaza integer;
  v_next_initial_plaza integer;
  v_latest_effective_from date := NULL;
  v_same_date_initial_plaza integer := NULL;
  v_earliest_shift_date date := NULL;
  v_earliest_shift_plaza integer := NULL;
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
  IF p_break_minutes IS NULL OR p_break_minutes < 0 THEN
    RAISE EXCEPTION 'El tiempo de descanso es obligatorio';
  END IF;

  IF v_mode NOT IN ('REGULAR', 'ROTATIVO') THEN
    RAISE EXCEPTION 'La modalidad de horario no es válida (solo REGULAR o ROTATIVO)';
  END IF;

  IF v_mode = 'ROTATIVO' AND NOT public.is_rotativo_schedule_enabled() THEN
    RAISE EXCEPTION 'La modalidad de turnos ROTATIVO aún no está habilitada';
  END IF;

  IF p_segments IS NOT NULL AND jsonb_typeof(p_segments) = 'array' THEN
    v_seg_count := jsonb_array_length(p_segments);
  END IF;

  IF v_mode = 'REGULAR' THEN
    IF v_daily_hours IS NULL OR v_daily_hours <= 0
       OR v_weekly_hours IS NULL OR v_weekly_hours <= 0
       OR v_monthly_hours IS NULL OR v_monthly_hours <= 0 THEN
      RAISE EXCEPTION 'La jornada es obligatoria: horas diarias, semanales y mensuales deben ser mayores que 0';
    END IF;
    IF v_seg_count = 0 AND v_notes IS NULL THEN
      RAISE EXCEPTION 'El horario es obligatorio: añade segmentos de horario o una descripción';
    END IF;
    v_shift_start := NULL;
    v_shift_end := NULL;
    v_excess_percent := 25;
  ELSE
    -- ROTATIVO: A3 -> sin horas diarias, semanales ni mensuales
    v_daily_hours := NULL;
    v_weekly_hours := NULL;
    v_monthly_hours := NULL;
    IF v_shift_start IS NULL OR v_shift_end IS NULL THEN
      RAISE EXCEPTION 'La hora de inicio y la hora de fin del turno son obligatorias';
    END IF;
    IF v_excess_percent < 0 THEN
      RAISE EXCEPTION 'El porcentaje por exceso de horas no puede ser negativo';
    END IF;
  END IF;

  IF p_position_id IS NOT NULL THEN
    SELECT * INTO v_old_pos
    FROM public.organization_positions
    WHERE id = p_position_id
      AND organization_entity_id = p_entity_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Puesto no encontrado en esta entidad';
    END IF;

    v_old_mode := COALESCE(v_old_pos.schedule_mode, 'REGULAR');

    IF v_old_mode = 'ROTATIVO' AND NOT public.is_rotativo_schedule_enabled() THEN
      RAISE EXCEPTION 'La modalidad de turnos ROTATIVO está deshabilitada temporalmente; este puesto no puede modificarse hasta que se reactive';
    END IF;

    IF v_old_mode <> v_mode THEN
      IF v_old_mode = 'ROTATIVO' AND v_mode = 'REGULAR' AND to_regclass('public.position_shifts') IS NOT NULL THEN
        IF EXISTS (
          SELECT 1
          FROM public.position_shifts ps
          WHERE ps.position_id = p_position_id
            AND ps.start_at < v_today::timestamp
        ) THEN
          RAISE EXCEPTION 'Este puesto ya tiene turnos trabajados. Crea un puesto regular y pasa a los trabajadores con Cambiar de puesto';
        END IF;
      END IF;

      SELECT COUNT(*) INTO v_active_count
      FROM public.worker_position_assignments a
      JOIN public.workers w ON w.id = a.worker_id
      WHERE a.position_id = p_position_id
        AND a.is_current = true
        AND (a.end_date IS NULL OR a.end_date >= v_today)
        AND w.employment_status = 'active';

      IF v_active_count > 0 AND NOT COALESCE(p_mode_transition_confirmed, false) THEN
        RAISE EXCEPTION 'Cambiar la modalidad de un puesto con trabajadores activos requiere confirmación explícita';
      END IF;

      IF v_active_count > 0 AND v_old_mode = 'REGULAR' AND v_mode = 'ROTATIVO' THEN
        IF p_worker_first_shifts IS NULL
           OR jsonb_typeof(p_worker_first_shifts) <> 'array'
           OR jsonb_array_length(p_worker_first_shifts) < v_active_count THEN
          RAISE EXCEPTION 'Debe indicar el primer turno y la plaza para cada trabajador activo al pasar a ROTATIVO';
        END IF;
      END IF;
    END IF;

    -- Point 2: Si el puesto es ROTATIVO, rechazar reducir plazas por debajo de alguna plaza ocupada
    IF v_mode = 'ROTATIVO' THEN
      SELECT string_agg(
        format('%s (Plaza %s)', concat_ws(' ', w.first_name, w.first_surname, w.second_surname), a.plaza_number),
        ', '
        ORDER BY a.plaza_number, w.first_surname, w.first_name
      )
      INTO v_over_plaza_workers
      FROM public.worker_position_assignments a
      JOIN public.workers w ON w.id = a.worker_id
      WHERE a.position_id = p_position_id
        AND a.is_current = true
        AND (a.end_date IS NULL OR a.end_date >= v_today)
        AND w.employment_status = 'active'
        AND a.plaza_number > p_authorized_quantity;

      IF v_over_plaza_workers IS NOT NULL THEN
        RAISE EXCEPTION 'No se puede reducir a % plazas porque hay trabajadores asignados en plazas mayores: %',
          p_authorized_quantity, v_over_plaza_workers;
      END IF;
    END IF;

    -- Point 2: Si ya tiene versión abierta y cambian plazas u horario en ROTATIVO -> ROTATIVO, exigir "Se aplica desde" >= última versión
    IF v_old_mode = 'ROTATIVO' AND v_mode = 'ROTATIVO' THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.position_rotation_versions rv
        WHERE rv.position_id = p_position_id
          AND rv.effective_to IS NULL
      ) INTO v_has_rotation_version;

      SELECT MAX(rv.effective_from)
        INTO v_latest_effective_from
      FROM public.position_rotation_versions rv
      WHERE rv.position_id = p_position_id;

      v_rotation_changed := (
        v_old_pos.authorized_quantity IS DISTINCT FROM p_authorized_quantity
        OR v_old_pos.shift_start_time IS DISTINCT FROM v_shift_start
        OR v_old_pos.shift_end_time IS DISTINCT FROM v_shift_end
      );

      IF v_has_rotation_version AND v_rotation_changed THEN
        IF p_rotation_effective_from IS NULL THEN
          RAISE EXCEPTION 'Debe indicar la fecha "Se aplica desde" al cambiar las plazas o el horario de un puesto ROTATIVO con rotación iniciada';
        END IF;
        IF v_latest_effective_from IS NOT NULL AND p_rotation_effective_from < v_latest_effective_from THEN
          RAISE EXCEPTION 'La fecha «Se aplica desde» (%) no puede ser anterior a la última versión de rotación (%)',
            to_char(p_rotation_effective_from, 'DD/MM/YYYY'),
            to_char(v_latest_effective_from, 'DD/MM/YYYY');
        END IF;
      END IF;
    END IF;

    UPDATE public.organization_positions
    SET job_id = p_job_id,
        name = v_name,
        description = nullif(btrim(coalesce(p_description, '')), ''),
        work_content = v_work_content,
        authorized_quantity = p_authorized_quantity,
        work_location = v_location,
        daily_hours = v_daily_hours,
        weekly_hours = v_weekly_hours,
        monthly_hours = v_monthly_hours,
        break_minutes = p_break_minutes,
        schedule_notes = v_notes,
        schedule_mode = v_mode,
        shift_start_time = v_shift_start,
        shift_end_time = v_shift_end,
        excess_percent = round(v_excess_percent, 2),
        updated_at = now()
    WHERE id = p_position_id
      AND organization_entity_id = p_entity_id
    RETURNING id INTO v_pos_id;

    -- Aplicar transición sobre asignaciones activas si cambió el modo
    IF v_old_mode <> v_mode THEN
      IF v_old_mode = 'ROTATIVO' AND v_mode = 'REGULAR' THEN
        -- Cerrar versión vigente con la fecha de ayer y borrar las que aún no han empezado
        DELETE FROM public.position_rotation_versions
        WHERE position_id = v_pos_id
          AND effective_from >= v_today;

        UPDATE public.position_rotation_versions
        SET effective_to = v_today - 1,
            updated_at = now()
        WHERE position_id = v_pos_id
          AND effective_from < v_today
          AND (effective_to IS NULL OR effective_to >= v_today);

        UPDATE public.worker_position_assignments
        SET plaza_number = NULL,
            first_shift_date = NULL,
            first_shift_time = NULL,
            updated_at = now()
        WHERE position_id = v_pos_id
          AND is_current = true
          AND (end_date IS NULL OR end_date >= v_today);
      ELSIF v_old_mode = 'REGULAR' AND v_mode = 'ROTATIVO' AND v_active_count > 0 THEN
        -- Limpiar temporalmente para permitir validar unicidad sin conflictos parciales
        UPDATE public.worker_position_assignments
        SET plaza_number = NULL,
            first_shift_date = NULL,
            first_shift_time = NULL
        WHERE position_id = v_pos_id
          AND is_current = true
          AND (end_date IS NULL OR end_date >= v_today);

        -- Calcular la fecha más antigua de la nueva rotación para sustituir/cerrar versiones previas
        SELECT MIN(NULLIF(btrim(COALESCE(t.value->>'first_shift_date', '')), '')::date)
          INTO v_earliest_shift_date
        FROM jsonb_array_elements(p_worker_first_shifts) AS t(value);

        IF v_earliest_shift_date IS NOT NULL THEN
          DELETE FROM public.position_rotation_versions
          WHERE position_id = v_pos_id
            AND effective_from >= v_earliest_shift_date;

          UPDATE public.position_rotation_versions
          SET effective_to = v_earliest_shift_date - 1,
              updated_at = now()
          WHERE position_id = v_pos_id
            AND effective_from < v_earliest_shift_date
            AND (effective_to IS NULL OR effective_to >= v_earliest_shift_date);
        END IF;

        v_assigned_count := 0;
        v_seen_assignments := ARRAY[]::uuid[];
        v_earliest_shift_plaza := NULL;

        FOR v_item IN
          SELECT value
          FROM jsonb_array_elements(p_worker_first_shifts) AS t(value)
          ORDER BY NULLIF(btrim(COALESCE(t.value->>'first_shift_date', '')), '')::date ASC NULLS LAST
        LOOP
          v_w_assignment_id := NULLIF(btrim(COALESCE(v_item->>'assignment_id', '')), '')::uuid;
          v_w_plaza := NULLIF(btrim(COALESCE(v_item->>'plaza_number', '')), '')::integer;
          v_w_date := NULLIF(btrim(COALESCE(v_item->>'first_shift_date', '')), '')::date;
          v_w_time := NULLIF(btrim(COALESCE(v_item->>'first_shift_time', '')), '')::time;

          IF v_w_assignment_id IS NULL THEN
            RAISE EXCEPTION 'Asignación activa no válida para transición a ROTATIVO';
          END IF;

          IF v_w_assignment_id = ANY(v_seen_assignments) THEN
            RAISE EXCEPTION 'La asignación % está repetida en p_worker_first_shifts', v_w_assignment_id;
          END IF;
          v_seen_assignments := array_append(v_seen_assignments, v_w_assignment_id);

          SELECT a.id, a.start_date, a.end_date INTO v_w_rec
          FROM public.worker_position_assignments a
          JOIN public.workers w ON w.id = a.worker_id
          WHERE a.id = v_w_assignment_id
            AND a.position_id = v_pos_id
            AND a.is_current = true
            AND (a.end_date IS NULL OR a.end_date >= v_today)
            AND w.employment_status = 'active';

          IF NOT FOUND THEN
            RAISE EXCEPTION 'Asignación activa no válida para transición a ROTATIVO';
          END IF;

          PERFORM public.validate_rotation_assignment_fields(
            v_pos_id,
            v_w_rec.start_date,
            v_w_plaza,
            v_w_date,
            v_w_time,
            v_w_rec.id,
            false,
            v_w_rec.end_date
          );

          UPDATE public.worker_position_assignments
          SET plaza_number = v_w_plaza,
              first_shift_date = v_w_date,
              first_shift_time = v_w_time,
              updated_at = now()
          WHERE id = v_w_rec.id;

          IF v_earliest_shift_date IS NULL OR v_w_date < v_earliest_shift_date THEN
            v_earliest_shift_date := v_w_date;
            v_earliest_shift_plaza := v_w_plaza;
          END IF;

          -- Crea la versión inicial únicamente al procesar el primer turno más antiguo (plaza 1)
          PERFORM public.ensure_position_rotation_version_on_first_shift(
            v_pos_id,
            v_w_date,
            v_w_plaza
          );

          v_assigned_count := v_assigned_count + 1;
        END LOOP;

        SELECT string_agg(
          concat_ws(' ', w.first_name, w.first_surname, w.second_surname),
          ', '
          ORDER BY w.first_surname, w.first_name
        )
        INTO v_missing_workers
        FROM public.worker_position_assignments a
        JOIN public.workers w ON w.id = a.worker_id
        WHERE a.position_id = v_pos_id
          AND a.is_current = true
          AND (a.end_date IS NULL OR a.end_date >= v_today)
          AND w.employment_status = 'active'
          AND (a.plaza_number IS NULL OR a.first_shift_date IS NULL OR a.first_shift_time IS NULL);

        IF v_missing_workers IS NOT NULL OR v_assigned_count < v_active_count THEN
          RAISE EXCEPTION 'Falta la plaza o el primer turno de uno o más trabajadores activos: %',
            COALESCE(v_missing_workers, 'asignación incompleta');
        END IF;
      END IF;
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
      shift_start_time,
      shift_end_time,
      excess_percent,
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
      v_daily_hours,
      v_weekly_hours,
      v_monthly_hours,
      p_break_minutes,
      v_notes,
      v_mode,
      v_shift_start,
      v_shift_end,
      round(v_excess_percent, 2),
      true
    )
    RETURNING id INTO v_pos_id;
  END IF;

  -- Point 1 & 2: Al crear un puesto ROTATIVO sin trabajadores NO se crea ninguna versión.
  -- Solo se crea una nueva versión cuando ya existe versión y cambian las plazas o el horario.
  IF v_old_mode = 'ROTATIVO' AND v_mode = 'ROTATIVO' AND v_has_rotation_version AND v_rotation_changed THEN
    IF v_latest_effective_from IS NOT NULL AND p_rotation_effective_from = v_latest_effective_from THEN
      -- Corregir la última versión: conservar su initial_plaza si no hay versión previa; si la hay, recalcular desde el día anterior
      IF EXISTS (
        SELECT 1
        FROM public.position_rotation_versions rv
        WHERE rv.position_id = v_pos_id
          AND rv.effective_from < p_rotation_effective_from
      ) THEN
        v_prev_plaza := public.compute_theoretical_plaza(v_pos_id, p_rotation_effective_from - 1);
        IF v_prev_plaza IS NULL THEN
          v_next_initial_plaza := 1;
        ELSE
          v_next_initial_plaza := v_prev_plaza + 1;
          IF v_next_initial_plaza > p_authorized_quantity THEN
            v_next_initial_plaza := 1;
          END IF;
        END IF;
      ELSE
        SELECT LEAST(rv.initial_plaza, p_authorized_quantity)
          INTO v_same_date_initial_plaza
        FROM public.position_rotation_versions rv
        WHERE rv.position_id = v_pos_id
          AND rv.effective_from = p_rotation_effective_from
        LIMIT 1;
        v_next_initial_plaza := COALESCE(NULLIF(v_same_date_initial_plaza, 0), 1);
      END IF;

      UPDATE public.position_rotation_versions
      SET authorized_quantity = p_authorized_quantity,
          shift_start_time = v_shift_start,
          shift_end_time = v_shift_end,
          initial_plaza = v_next_initial_plaza,
          effective_to = NULL,
          updated_at = now()
      WHERE position_id = v_pos_id
        AND effective_from = p_rotation_effective_from;
    ELSE
      v_prev_plaza := public.compute_theoretical_plaza(v_pos_id, p_rotation_effective_from - 1);
      IF v_prev_plaza IS NULL THEN
        v_next_initial_plaza := 1;
      ELSE
        v_next_initial_plaza := v_prev_plaza + 1;
        IF v_next_initial_plaza > p_authorized_quantity THEN
          v_next_initial_plaza := 1;
        END IF;
      END IF;

      UPDATE public.position_rotation_versions
      SET effective_to = p_rotation_effective_from - 1,
          updated_at = now()
      WHERE position_id = v_pos_id
        AND effective_from < p_rotation_effective_from
        AND (effective_to IS NULL OR effective_to >= p_rotation_effective_from);

      INSERT INTO public.position_rotation_versions (
        organization_entity_id,
        position_id,
        effective_from,
        effective_to,
        authorized_quantity,
        shift_start_time,
        shift_end_time,
        initial_plaza,
        created_by
      ) VALUES (
        p_entity_id,
        v_pos_id,
        p_rotation_effective_from,
        NULL,
        p_authorized_quantity,
        v_shift_start,
        v_shift_end,
        v_next_initial_plaza,
        auth.uid()
      );
    END IF;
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

REVOKE ALL ON FUNCTION public.save_position_with_schedule(uuid, uuid, uuid, text, text, integer, text, numeric, numeric, numeric, integer, text, jsonb, text, text, time, time, numeric, boolean, jsonb, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_position_with_schedule(uuid, uuid, uuid, text, text, integer, text, numeric, numeric, numeric, integer, text, jsonb, text, text, time, time, numeric, boolean, jsonb, date) TO authenticated, service_role;

-- =============================================================================
-- A5: validate_position_contract_readiness
-- =============================================================================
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

  v_mode := COALESCE(v_pos.schedule_mode, 'REGULAR');

  IF v_mode <> 'ROTATIVO' THEN
    IF v_pos.daily_hours IS NULL THEN
      v_missing := v_missing || jsonb_build_object('code','schedule.daily_hours','label','Horas diarias','source','position','sourceId',p_position_id,'section',v_section);
    END IF;
    IF v_pos.weekly_hours IS NULL THEN
      v_missing := v_missing || jsonb_build_object('code','schedule.weekly_hours','label','Horas semanales','source','position','sourceId',p_position_id,'section',v_section);
    END IF;
    IF v_pos.monthly_hours IS NULL THEN
      v_missing := v_missing || jsonb_build_object('code','schedule.monthly_hours','label','Horas mensuales','source','position','sourceId',p_position_id,'section',v_section);
    END IF;
  END IF;

  IF v_pos.break_minutes IS NULL THEN
    v_missing := v_missing || jsonb_build_object('code','schedule.break','label','Descanso','source','position','sourceId',p_position_id,'section',v_section);
  END IF;

  IF v_mode = 'ROTATIVO' THEN
    v_has_schedule := v_pos.shift_start_time IS NOT NULL AND v_pos.shift_end_time IS NOT NULL;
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

-- =============================================================================
-- A5: contract_formalized_conditions (expone schedule_mode y trata ROTATIVO)
-- =============================================================================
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
  v_schedule_mode text := 'REGULAR';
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

  SELECT COALESCE(op.schedule_mode, 'REGULAR') INTO v_schedule_mode
  FROM public.worker_position_assignments wpa
  JOIN public.organization_positions op ON op.id = wpa.position_id
  WHERE wpa.id = v_contract.assignment_id;
  v_schedule_mode := COALESCE(v_schedule_mode, 'REGULAR');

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

  IF v_schedule_mode = 'ROTATIVO' THEN
    v_jornada := 'Según calendario de turnos';
  ELSE
    v_jornada := COALESCE(
      v_contract.work_jornada_snapshot,
      concat_ws(' · ',
        CASE WHEN v_daily_hours IS NOT NULL THEN public.format_hours_text(v_daily_hours) || ' h/día' END,
        CASE WHEN v_weekly_hours IS NOT NULL THEN public.format_hours_text(v_weekly_hours) || ' h/semana' END,
        CASE WHEN v_monthly_hours IS NOT NULL THEN public.format_hours_text(v_monthly_hours) || ' h/mes' END
      )
    );
  END IF;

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

    IF v_schedule_mode = 'ROTATIVO' THEN
      v_jornada := 'Según calendario de turnos';
    ELSE
      v_jornada := concat_ws(' · ',
        CASE WHEN v_daily_hours IS NOT NULL THEN public.format_hours_text(v_daily_hours) || ' h/día' END,
        CASE WHEN v_weekly_hours IS NOT NULL THEN public.format_hours_text(v_weekly_hours) || ' h/semana' END,
        CASE WHEN v_monthly_hours IS NOT NULL THEN public.format_hours_text(v_monthly_hours) || ' h/mes' END
      );
    END IF;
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
    'schedule_mode', v_schedule_mode,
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

-- =============================================================================
-- A5: get_contract_document_data (incluye schedule.mode)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_contract_document_data(p_contract_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_contract public.employment_contracts%ROWTYPE;
  v_type public.employment_contract_types%ROWTYPE;
  v_worker public.workers%ROWTYPE;
  v_formalized jsonb;
  v_work_content text;
  v_schedule_mode text := 'REGULAR';
  v_schedule_text text;
BEGIN
  IF auth.uid() IS NULL AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT * INTO v_contract FROM public.employment_contracts WHERE id = p_contract_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contrato no encontrado';
  END IF;

  IF coalesce(auth.role(), '') <> 'service_role'
     AND NOT (public.can_access_entity(v_contract.organization_entity_id, 'workers.view')
              OR public.can_access_entity(v_contract.organization_entity_id, 'workers.manage')) THEN
    RAISE EXCEPTION 'No tiene permiso para consultar este contrato';
  END IF;

  SELECT * INTO v_worker FROM public.workers WHERE id = v_contract.worker_id;
  SELECT * INTO v_type FROM public.employment_contract_types WHERE id = v_contract.contract_type_id;

  v_formalized := public.contract_formalized_conditions(p_contract_id);
  v_schedule_mode := COALESCE(v_formalized->>'schedule_mode', 'REGULAR');

  SELECT COALESCE(
    nullif(btrim(coalesce(pwc.work_content, '')), ''),
    (
      SELECT nullif(btrim(coalesce(pwc2.work_content, '')), '')
      FROM public.position_work_contents pwc2
      WHERE pwc2.position_id = wpa.position_id
        AND pwc2.is_active = true
      ORDER BY pwc2.created_at ASC, pwc2.id ASC
      LIMIT 1
    ),
    nullif(btrim(coalesce(op.work_content, '')), '')
  ),
  CASE WHEN COALESCE(op.schedule_mode, 'REGULAR') = 'ROTATIVO'
       THEN public.format_position_schedule_text(op.id)
       ELSE NULL END
  INTO v_work_content, v_schedule_text
  FROM public.worker_position_assignments wpa
  LEFT JOIN public.position_work_contents pwc ON pwc.id = wpa.position_work_content_id
  LEFT JOIN public.organization_positions op ON op.id = wpa.position_id
  WHERE wpa.id = v_contract.assignment_id;

  RETURN jsonb_build_object(
    'document_type', 'CONTRACT',
    'contract_id', p_contract_id,
    'contract_type_code', v_type.code,
    'contract_type_name', v_type.name,
    'entity', jsonb_build_object(
      'name', v_contract.entity_name_snapshot,
      'organism', v_contract.entity_organism_snapshot,
      'branch', v_contract.entity_branch_snapshot,
      'labor_code', v_contract.entity_labor_code_snapshot,
      'address', v_contract.entity_address_snapshot,
      'province', v_contract.entity_province_snapshot,
      'municipality', v_contract.entity_municipality_snapshot,
      'revolution_year', v_contract.revolution_year_snapshot
    ),
    'representative', jsonb_build_object(
      'name', v_contract.representative_name_snapshot,
      'position', v_contract.representative_position_snapshot
    ),
    'worker', jsonb_build_object(
      'full_name', nullif(btrim(concat_ws(' ', v_worker.first_name, v_worker.first_surname, v_worker.second_surname)), ''),
      'identification', nullif(btrim(coalesce(v_worker.identification, '')), ''),
      'birth_date', v_worker.birth_date,
      'profession', COALESCE(nullif(btrim(coalesce(v_contract.profession_or_trade_snapshot, '')), ''),
                             nullif(btrim(coalesce(v_worker.profession_or_trade, '')), '')),
      'address', nullif(btrim(coalesce(v_worker.address, '')), ''),
      'province', nullif(btrim(coalesce(v_worker.province, '')), ''),
      'municipality', nullif(btrim(coalesce(v_worker.municipality, '')), '')
    ),
    'job', jsonb_build_object(
      'name', v_formalized->'job_name',
      'occupational_category', v_formalized->'occupational_category',
      'salary_group_sequence', v_formalized->'salary_group_sequence'
    ),
    'position', jsonb_build_object(
      'name', v_formalized->'position_name',
      'code', v_formalized->'position_code',
      'work_location', v_formalized->'work_location',
      'work_content', to_jsonb(v_work_content)
    ),
    'schedule', jsonb_build_object(
      'mode', to_jsonb(v_schedule_mode),
      'daily_hours', v_formalized->'daily_hours',
      'weekly_hours', v_formalized->'weekly_hours',
      'monthly_hours', v_formalized->'monthly_hours',
      'break_minutes', v_formalized->'break_minutes',
      'text', COALESCE(v_formalized->'work_schedule', to_jsonb(v_schedule_text), v_formalized->'jornada')
    ),
    'contract', jsonb_build_object(
      'type_name', v_type.name,
      'type_code', v_type.code,
      'start_date', v_contract.start_date,
      'end_date', v_contract.end_date,
      'signature_date', v_contract.signature_date,
      'signature_place', v_contract.signature_place,
      'payment_method', v_formalized->'payment_method_name',
      'payment_schedule', to_jsonb(COALESCE(nullif(btrim(v_formalized->>'payment_schedule'), ''), 'Mensual'))
    ),
    'compensation', jsonb_build_object(
      'base_salary', v_formalized->'salary_amount',
      'additional_payments', to_jsonb(COALESCE(nullif(btrim(v_formalized->>'additional_payment'), ''), 'No aplica')),
      'abnormal_conditions_payments', to_jsonb(COALESCE(nullif(btrim(v_formalized->>'abnormal_conditions'), ''), 'No aplica')),
      'other_payments', to_jsonb(COALESCE(nullif(btrim(v_formalized->>'other_payment'), ''), 'No aplica')),
      'total', v_formalized->'total_compensation',
      'currency', v_formalized->'currency_code'
    ),
    'formalized_addendums', COALESCE(v_formalized->'applied_addendums', '[]'::jsonb)
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.get_contract_document_data(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_contract_document_data(uuid) TO authenticated, service_role;

-- =============================================================================
-- A5: validate_contract_document_data (no bloquea INDETERMINADO en ROTATIVO)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.validate_contract_document_data(p_contract_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_data jsonb;
  v_type_code text;
  v_schedule_mode text;
  v_missing jsonb := '[]'::jsonb;
  v_auth_entity uuid;
BEGIN
  IF auth.uid() IS NULL AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT c.organization_entity_id INTO v_auth_entity
  FROM public.employment_contracts c WHERE c.id = p_contract_id;

  IF coalesce(auth.role(), '') <> 'service_role'
     AND v_auth_entity IS NOT NULL
     AND NOT (public.can_access_entity(v_auth_entity, NULL)
              OR public.has_platform_permission('salary.manage')) THEN
    RAISE EXCEPTION 'Permiso denegado: sin autoridad sobre el contrato';
  END IF;

  v_data := public.get_contract_document_data(p_contract_id);
  v_type_code := v_data->'contract'->>'type_code';
  v_schedule_mode := upper(coalesce(v_data->'schedule'->>'mode', 'REGULAR'));

  IF nullif(btrim(coalesce(v_data->'representative'->>'name', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'representative.name', 'label', 'Representante de la entidad');
  END IF;
  IF nullif(btrim(coalesce(v_data->'representative'->>'position', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'representative.position', 'label', 'Cargo del representante');
  END IF;

  IF nullif(btrim(coalesce(v_data->'entity'->>'name', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'entity.name', 'label', 'Nombre de la entidad');
  END IF;
  IF nullif(btrim(coalesce(v_data->'entity'->>'organism', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'entity.organism', 'label', 'Organismo al que pertenece');
  END IF;
  IF nullif(btrim(coalesce(v_data->'entity'->>'address', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'entity.address', 'label', 'Dirección de la entidad');
  END IF;
  IF nullif(btrim(coalesce(v_data->'entity'->>'province', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'entity.province', 'label', 'Provincia de la entidad');
  END IF;
  IF nullif(btrim(coalesce(v_data->'entity'->>'municipality', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'entity.municipality', 'label', 'Municipio de la entidad');
  END IF;
  IF nullif(btrim(coalesce(v_data->'entity'->>'branch', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'entity.branch', 'label', 'Rama');
  END IF;
  IF nullif(btrim(coalesce(v_data->'entity'->>'labor_code', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'entity.labor_code', 'label', 'Código de identificación laboral');
  END IF;
  IF nullif(btrim(coalesce(v_data->'entity'->>'revolution_year', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'entity.revolution_year', 'label', 'Año de la Revolución');
  END IF;

  IF nullif(btrim(coalesce(v_data->'worker'->>'full_name', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'worker.full_name', 'label', 'Nombre del trabajador');
  END IF;
  IF nullif(btrim(coalesce(v_data->'worker'->>'identification', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'worker.identification', 'label', 'Carné de identidad');
  END IF;
  IF (v_data->'worker'->>'birth_date') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'worker.birth_date', 'label', 'Fecha de nacimiento');
  END IF;
  IF nullif(btrim(coalesce(v_data->'worker'->>'profession', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'worker.profession', 'label', 'Profesión u oficio');
  END IF;
  IF nullif(btrim(coalesce(v_data->'worker'->>'address', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'worker.address', 'label', 'Dirección del trabajador');
  END IF;
  IF nullif(btrim(coalesce(v_data->'worker'->>'province', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'worker.province', 'label', 'Provincia del trabajador');
  END IF;
  IF nullif(btrim(coalesce(v_data->'worker'->>'municipality', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'worker.municipality', 'label', 'Municipio del trabajador');
  END IF;

  IF nullif(btrim(coalesce(v_data->'job'->>'name', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'job.name', 'label', 'Cargo');
  END IF;
  IF (v_data->'job'->>'salary_group_sequence') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'job.salary_group', 'label', 'Grupo salarial');
  END IF;
  IF nullif(btrim(coalesce(v_data->'job'->>'occupational_category', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'job.occupational_category', 'label', 'Categoría ocupacional');
  END IF;
  IF nullif(btrim(coalesce(v_data->'position'->>'name', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'position.name', 'label', 'Puesto de trabajo');
  END IF;
  IF nullif(btrim(coalesce(v_data->'position'->>'work_location', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'position.work_location', 'label', 'Lugar de trabajo');
  END IF;

  IF (v_data->'compensation'->>'base_salary') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'compensation.base_salary', 'label', 'Salario');
  END IF;
  IF nullif(btrim(coalesce(v_data->'contract'->>'payment_method', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'contract.payment_method', 'label', 'Forma de pago');
  END IF;
  IF nullif(btrim(coalesce(v_data->'contract'->>'payment_schedule', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'contract.payment_schedule', 'label', 'Día / momento de pago');
  END IF;

  IF (v_data->'contract'->>'start_date') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'contract.start_date', 'label', 'Fecha de inicio');
  END IF;
  IF nullif(btrim(coalesce(v_data->'contract'->>'signature_place', '')), '') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'contract.signature_place', 'label', 'Lugar de firma');
  END IF;
  IF (v_data->'contract'->>'signature_date') IS NULL THEN
    v_missing := v_missing || jsonb_build_object('key', 'contract.signature_date', 'label', 'Fecha de firma');
  END IF;

  IF v_type_code = 'DETERMINADO' THEN
    IF (v_data->'contract'->>'end_date') IS NULL THEN
      v_missing := v_missing || jsonb_build_object('key', 'contract.end_date', 'label', 'Fecha de fin (contrato determinado)');
    END IF;
  ELSIF v_type_code = 'INDETERMINADO' THEN
    IF v_schedule_mode <> 'ROTATIVO' THEN
      IF (v_data->'schedule'->>'daily_hours') IS NULL THEN
        v_missing := v_missing || jsonb_build_object('key', 'schedule.daily_hours', 'label', 'Horas diarias');
      END IF;
      IF (v_data->'schedule'->>'weekly_hours') IS NULL THEN
        v_missing := v_missing || jsonb_build_object('key', 'schedule.weekly_hours', 'label', 'Horas semanales');
      END IF;
      IF (v_data->'schedule'->>'monthly_hours') IS NULL THEN
        v_missing := v_missing || jsonb_build_object('key', 'schedule.monthly_hours', 'label', 'Horas mensuales');
      END IF;
    END IF;
    IF nullif(btrim(coalesce(v_data->'schedule'->>'text', '')), '') IS NULL THEN
      v_missing := v_missing || jsonb_build_object('key', 'schedule.text', 'label', 'Horario');
    END IF;
    IF (v_data->'schedule'->>'break_minutes') IS NULL THEN
      v_missing := v_missing || jsonb_build_object('key', 'schedule.break', 'label', 'Descanso');
    END IF;
    IF (v_data->'compensation'->>'total') IS NULL THEN
      v_missing := v_missing || jsonb_build_object('key', 'compensation.total', 'label', 'Total contractual');
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'document_type', 'CONTRACT',
    'contract_type_code', v_type_code,
    'ready', jsonb_array_length(v_missing) = 0,
    'missing', v_missing
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.validate_contract_document_data(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_contract_document_data(uuid) TO authenticated, service_role;

-- =============================================================================
-- A5: create_contract_addendum (impide cambiar horas diarias/sem/mes en ROTATIVO)
-- =============================================================================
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
  v_schedule_mode text := 'REGULAR';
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

  SELECT COALESCE(op.schedule_mode, 'REGULAR') INTO v_schedule_mode
  FROM public.worker_position_assignments wpa
  JOIN public.organization_positions op ON op.id = wpa.position_id
  WHERE wpa.id = v_contract.assignment_id;
  v_schedule_mode := COALESCE(v_schedule_mode, 'REGULAR');

  IF p_source_type IN ('MANUAL', 'MANUAL_COMPENSATION_CHANGE') THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_changes)
    LOOP
      v_field := upper(btrim(coalesce(v_item->>'field_code', '')));
      IF v_field IN ('AREA', 'JOB', 'POSITION', 'SALARY_GROUP', 'SALARY', 'OCCUPATIONAL_CATEGORY') THEN
        RAISE EXCEPTION 'El campo % no puede modificarse desde un anexo manual: use Cambiar de puesto o la escala salarial', v_field;
      END IF;
      IF v_schedule_mode = 'ROTATIVO' AND v_field IN ('DAILY_HOURS', 'WEEKLY_HOURS', 'MONTHLY_HOURS') THEN
        RAISE EXCEPTION 'Los puestos con turnos ROTATIVO no tienen horas diarias, semanales ni mensuales';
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

REVOKE ALL ON FUNCTION public.create_contract_addendum(uuid, jsonb, text, text, date, text, text, uuid, uuid, text, date, text, uuid, boolean, jsonb, numeric, numeric, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_contract_addendum(uuid, jsonb, text, text, date, text, text, uuid, uuid, text, date, text, uuid, boolean, jsonb, numeric, numeric, uuid) TO authenticated, service_role;

-- =============================================================================
-- A6 & A9: Las 7 RPCs de asignación
--   1. change_worker_position
--   2. hire_candidate
--   3. link_worker_to_position
--   4. reincorporate_worker
--   5. create_worker_pluriemploy
--   6. create_worker_with_position
--   7. migration_create_worker
-- =============================================================================

-- 1. change_worker_position
DROP FUNCTION IF EXISTS public.change_worker_position(uuid, uuid, date, text, text, boolean, date, text, uuid, text, boolean, date, uuid, uuid);
CREATE OR REPLACE FUNCTION public.change_worker_position(
  p_worker_id uuid,
  p_new_position_id uuid,
  p_effective_date date,
  p_reason text DEFAULT NULL::text,
  p_notes text DEFAULT NULL::text,
  p_create_addendum boolean DEFAULT true,
  p_signature_date date DEFAULT NULL::date,
  p_signature_place text DEFAULT NULL::text,
  p_representative_assignment_id uuid DEFAULT NULL::uuid,
  p_reason_code text DEFAULT NULL::text,
  p_require_formalized boolean DEFAULT false,
  p_resolution_date date DEFAULT NULL::date,
  p_target_assignment_id uuid DEFAULT NULL::uuid,
  p_position_work_content_id uuid DEFAULT NULL::uuid,
  p_plaza_number integer DEFAULT NULL,
  p_first_shift_date date DEFAULT NULL,
  p_first_shift_time time DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_today date := public.cuba_current_date();
  v_is_future boolean := false;
  v_worker public.workers%rowtype;
  v_current public.worker_position_assignments%rowtype;
  v_position public.organization_positions%rowtype;
  v_job public.organization_jobs%rowtype;
  v_is_principal boolean := false;
  v_resolution_id uuid := null;
  v_occupied integer;
  v_new_assignment_id uuid;
  v_contract_id uuid;
  v_group_id uuid;
  v_scale_id uuid;
  v_value_id uuid;
  v_amount numeric;
  v_currency text;
  v_previous_salary numeric;
  v_old_group uuid;
  v_old_amount numeric;
  v_old_seq integer;
  v_history_id uuid;
  v_preview jsonb;
  v_changes jsonb;
  v_addendum jsonb := null;
  v_skipped text := null;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  IF p_effective_date IS NULL THEN
    RAISE EXCEPTION 'La fecha efectiva es obligatoria';
  END IF;

  v_is_future := (p_effective_date > v_today);

  SELECT * INTO v_worker FROM public.workers WHERE id = p_worker_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trabajador no encontrado';
  END IF;

  IF NOT public.can_access_entity(v_worker.organization_entity_id, 'workers.manage') THEN
    RAISE EXCEPTION 'No tiene permiso para gestionar trabajadores en esta entidad';
  END IF;

  IF v_worker.employment_status <> 'active' THEN
    RAISE EXCEPTION 'El trabajador no está activo';
  END IF;

  SELECT * INTO v_current FROM public.worker_position_assignments
  WHERE id = public.resolve_worker_target_assignment(p_worker_id, p_target_assignment_id)
  FOR UPDATE;

  IF v_current.position_id = p_new_position_id THEN
    RAISE EXCEPTION 'El trabajador ya ocupa el puesto seleccionado';
  END IF;

  IF p_effective_date <= v_current.start_date THEN
    RAISE EXCEPTION 'La fecha efectiva debe ser posterior al inicio del puesto actual';
  END IF;

  SELECT ctx.salary_group_id, ctx.amount INTO v_old_group, v_old_amount
  FROM public.position_salary_context(v_current.position_id, p_effective_date) ctx;
  IF v_old_group IS NOT NULL THEN
    SELECT sg.sequence_number INTO v_old_seq FROM public.salary_groups sg WHERE sg.id = v_old_group;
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
  v_is_principal := coalesce(v_job.is_principal_specialist, false);

  SELECT count(*) INTO v_occupied
  FROM public.worker_position_assignments a
  JOIN public.workers w ON w.id = a.worker_id
  WHERE a.position_id = p_new_position_id
    AND a.is_current = true
    AND (a.end_date IS NULL OR a.end_date >= v_today)
    AND w.employment_status = 'active';

  IF v_occupied >= v_position.authorized_quantity THEN
    RAISE EXCEPTION 'El puesto seleccionado ya no tiene vacantes disponibles';
  END IF;

  PERFORM public.validate_rotation_assignment_fields(
    p_new_position_id,
    p_effective_date,
    p_plaza_number,
    p_first_shift_date,
    p_first_shift_time,
    NULL,
    false,
    NULL
  );

  SELECT id INTO v_contract_id
  FROM public.employment_contracts
  WHERE assignment_id = v_current.id AND is_current = true
  ORDER BY start_date DESC LIMIT 1;

  v_preview := public.position_change_preview(
    p_worker_id, p_new_position_id, p_effective_date, v_current.id
  );
  v_changes := coalesce(v_preview->'changes', '[]'::jsonb);

  IF v_is_future THEN
    UPDATE public.worker_position_assignments
    SET end_date = p_effective_date - 1,
        is_current = true,
        updated_at = now()
    WHERE id = v_current.id;

    INSERT INTO public.worker_position_assignments (
      worker_id, position_id, start_date, end_date, is_current, position_work_content_id,
      plaza_number, first_shift_date, first_shift_time
    )
    VALUES (
      p_worker_id, p_new_position_id, p_effective_date, NULL, false, p_position_work_content_id,
      p_plaza_number, p_first_shift_date, p_first_shift_time
    )
    RETURNING id INTO v_new_assignment_id;

    PERFORM public.ensure_position_rotation_version_on_first_shift(
      p_new_position_id, p_first_shift_date, p_plaza_number
    );
  ELSE
    UPDATE public.worker_position_assignments
    SET end_date = p_effective_date - 1,
        is_current = false,
        updated_at = now()
    WHERE id = v_current.id;

    INSERT INTO public.worker_position_assignments (
      worker_id, position_id, start_date, end_date, is_current, position_work_content_id,
      plaza_number, first_shift_date, first_shift_time
    )
    VALUES (
      p_worker_id, p_new_position_id, p_effective_date, NULL, true, p_position_work_content_id,
      p_plaza_number, p_first_shift_date, p_first_shift_time
    )
    RETURNING id INTO v_new_assignment_id;

    PERFORM public.ensure_position_rotation_version_on_first_shift(
      p_new_position_id, p_first_shift_date, p_plaza_number
    );

    IF v_contract_id IS NOT NULL THEN
      UPDATE public.employment_contracts
      SET assignment_id = v_new_assignment_id, updated_at = now()
      WHERE id = v_contract_id;

      UPDATE public.worker_vacations
      SET assignment_id = v_new_assignment_id, updated_at = now()
      WHERE worker_id = p_worker_id AND assignment_id = v_current.id;

      UPDATE public.worker_vacation_movements
      SET assignment_id = v_new_assignment_id
      WHERE worker_id = p_worker_id AND assignment_id = v_current.id;
    END IF;
  END IF;

  INSERT INTO public.worker_employment_movements (
    worker_id, movement_type, previous_assignment_id, new_assignment_id,
    effective_date, reason, notes, created_by
  ) VALUES (
    p_worker_id, 'CAMBIO_PUESTO', v_current.id, v_new_assignment_id,
    p_effective_date,
    nullif(btrim(coalesce(p_reason, '')), ''),
    nullif(btrim(coalesce(p_notes, '')), ''),
    auth.uid()
  );

  SELECT ctx.salary_group_id, ctx.salary_scale_id, ctx.salary_group_value_id, ctx.amount, ctx.currency_code
  INTO v_group_id, v_scale_id, v_value_id, v_amount, v_currency
  FROM public.position_salary_context(p_new_position_id, p_effective_date) ctx;

  IF v_amount IS NOT NULL THEN
    v_previous_salary := public.worker_last_recorded_salary(p_worker_id, p_effective_date);
    IF v_previous_salary IS DISTINCT FROM v_amount THEN
      v_history_id := public.record_worker_salary_event(
        p_worker_id, v_contract_id, v_new_assignment_id,
        v_group_id, v_scale_id, v_value_id,
        v_previous_salary, v_amount, v_currency, p_effective_date,
        'POSITION_CHANGE', p_reason
      );
    END IF;
  END IF;

  IF v_is_principal THEN
    v_resolution_id := (public.create_worker_resolution(
      p_worker_id, v_new_assignment_id, p_new_position_id,
      coalesce(p_resolution_date, p_effective_date),
      p_representative_assignment_id, null, 'MOVEMENT'
    )->>'resolution_id')::uuid;
    v_skipped := 'PRINCIPAL_SPECIALIST';
  ELSIF p_create_addendum AND jsonb_array_length(v_changes) > 0 THEN
    IF v_contract_id IS NULL THEN
      v_skipped := 'NO_CONTRACT';
    ELSE
      v_addendum := public.create_contract_addendum(
        p_worker_id, v_changes,
        coalesce(nullif(btrim(coalesce(p_reason_code, '')), ''), 'POSITION_CHANGE'),
        coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Cambio de puesto'),
        p_effective_date, p_notes, 'POSITION_CHANGE', v_new_assignment_id, v_history_id,
        'CONTRACT_VARIATION_ADDENDUM', p_signature_date, p_signature_place,
        p_representative_assignment_id, p_require_formalized, null,
        (v_preview->>'total_before')::numeric, (v_preview->>'total_after')::numeric, v_contract_id
      );
    END IF;
  END IF;

  PERFORM public.create_payroll_movement(
    p_worker_id, 'REUBICACION', p_effective_date,
    v_current.position_id, p_new_position_id, v_new_assignment_id, v_new_assignment_id,
    v_old_amount, v_old_seq, v_amount, null
  );

  RETURN jsonb_build_object(
    'previous_assignment_id', v_current.id,
    'new_assignment_id', v_new_assignment_id,
    'effective_date', p_effective_date,
    'scheduled_future', v_is_future,
    'employment_contract_id', v_contract_id,
    'salary_history_id', v_history_id,
    'changes', v_changes,
    'has_contractual_changes', jsonb_array_length(v_changes) > 0,
    'is_principal_specialist', v_is_principal,
    'resolution_id', v_resolution_id,
    'addendum_skipped', v_skipped,
    'addendum', v_addendum
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.change_worker_position(uuid, uuid, date, text, text, boolean, date, text, uuid, text, boolean, date, uuid, uuid, integer, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_worker_position(uuid, uuid, date, text, text, boolean, date, text, uuid, text, boolean, date, uuid, uuid, integer, date, time) TO authenticated, service_role;

-- 2. hire_candidate
DROP FUNCTION IF EXISTS public.hire_candidate(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, date, uuid);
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
  p_resolution_date date DEFAULT NULL::date,
  p_position_work_content_id uuid DEFAULT NULL::uuid,
  p_plaza_number integer DEFAULT NULL,
  p_first_shift_date date DEFAULT NULL,
  p_first_shift_time time DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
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

  PERFORM public.validate_rotation_assignment_fields(
    p_position_id,
    p_hire_date,
    p_plaza_number,
    p_first_shift_date,
    p_first_shift_time,
    NULL,
    false,
    NULL
  );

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

  INSERT INTO public.worker_driving_license_categories (worker_id, driving_license_category_id)
  SELECT v_worker_id, cdl.driving_license_category_id
  FROM public.candidate_driving_license_categories cdl
  WHERE cdl.candidate_id = p_candidate_id
  ON CONFLICT (worker_id, driving_license_category_id) DO NOTHING;

  INSERT INTO public.worker_position_assignments (
    worker_id, position_id, start_date, end_date, is_current, position_work_content_id,
    plaza_number, first_shift_date, first_shift_time
  ) VALUES (
    v_worker_id, p_position_id, p_hire_date, NULL, true, p_position_work_content_id,
    p_plaza_number, p_first_shift_date, p_first_shift_time
  )
  RETURNING id INTO v_assignment_id;

  PERFORM public.ensure_position_rotation_version_on_first_shift(
    p_position_id, p_first_shift_date, p_plaza_number
  );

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
$function$;
REVOKE ALL ON FUNCTION public.hire_candidate(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, date, uuid, integer, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hire_candidate(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, date, uuid, integer, date, time) TO authenticated, service_role;

-- 3. link_worker_to_position
DROP FUNCTION IF EXISTS public.link_worker_to_position(uuid, uuid, date, uuid);
CREATE OR REPLACE FUNCTION public.link_worker_to_position(
  p_worker_id uuid,
  p_position_id uuid,
  p_start_date date DEFAULT NULL::date,
  p_position_work_content_id uuid DEFAULT NULL::uuid,
  p_plaza_number integer DEFAULT NULL,
  p_first_shift_date date DEFAULT NULL,
  p_first_shift_time time DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
    v_worker public.workers%ROWTYPE;
    v_position public.organization_positions%ROWTYPE;
    v_occ integer;
    v_assignment_id uuid;
    v_start date;
BEGIN
    SELECT * INTO v_worker FROM public.workers WHERE id = p_worker_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Trabajador no encontrado';
    END IF;

    IF NOT public.can_access_entity(v_worker.organization_entity_id, 'workers.manage') THEN
        RAISE EXCEPTION 'No tiene permiso para gestionar trabajadores en esta entidad';
    END IF;

    IF v_worker.employment_status <> 'active' THEN
        RAISE EXCEPTION 'Solo se pueden vincular trabajadores activos';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.worker_position_assignments a
        WHERE a.worker_id = p_worker_id
          AND a.is_current = true
          AND a.start_date <= public.cuba_current_date()
          AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
    ) THEN
        RAISE EXCEPTION 'El trabajador ya tiene un puesto actual asignado';
    END IF;

    SELECT op.* INTO v_position
    FROM public.organization_positions op
    WHERE op.id = p_position_id
      AND op.organization_entity_id = v_worker.organization_entity_id
      AND op.is_active = true;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Puesto no encontrado, inactivo o de otra entidad';
    END IF;

    SELECT COUNT(*) INTO v_occ
    FROM public.worker_position_assignments a
    JOIN public.workers w ON w.id = a.worker_id
    WHERE a.position_id = v_position.id
      AND a.is_current = true
      AND a.start_date <= public.cuba_current_date()
      AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
      AND w.employment_status = 'active';

    IF v_occ >= v_position.authorized_quantity THEN
        RAISE EXCEPTION 'El puesto no tiene plazas disponibles (capacidad: %, ocupadas: %)',
            v_position.authorized_quantity, v_occ;
    END IF;

    v_start := COALESCE(p_start_date, public.cuba_current_date());
    IF v_start < v_worker.hire_date THEN
        v_start := v_worker.hire_date;
    END IF;

    PERFORM public.validate_rotation_assignment_fields(
        v_position.id,
        v_start,
        p_plaza_number,
        p_first_shift_date,
        p_first_shift_time,
        NULL,
        false,
        NULL
    );

    INSERT INTO public.worker_position_assignments (
        worker_id, position_id, start_date, end_date, is_current, position_work_content_id,
        plaza_number, first_shift_date, first_shift_time
    )
    VALUES (
        p_worker_id, v_position.id, v_start, NULL, true, p_position_work_content_id,
        p_plaza_number, p_first_shift_date, p_first_shift_time
    )
    RETURNING id INTO v_assignment_id;

    PERFORM public.ensure_position_rotation_version_on_first_shift(
        v_position.id, p_first_shift_date, p_plaza_number
    );

    RETURN jsonb_build_object(
        'assignment_id', v_assignment_id,
        'position_id', v_position.id,
        'position_name', v_position.name,
        'start_date', v_start
    );
END;
$function$;
REVOKE ALL ON FUNCTION public.link_worker_to_position(uuid, uuid, date, uuid, integer, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_worker_to_position(uuid, uuid, date, uuid, integer, date, time) TO authenticated, service_role;

-- 4. reincorporate_worker
DROP FUNCTION IF EXISTS public.reincorporate_worker(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, date, uuid);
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
  p_resolution_date date DEFAULT NULL::date,
  p_position_work_content_id uuid DEFAULT NULL::uuid,
  p_plaza_number integer DEFAULT NULL,
  p_first_shift_date date DEFAULT NULL,
  p_first_shift_time time DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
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

  PERFORM public.validate_rotation_assignment_fields(
    p_new_position_id,
    p_reincorporation_date,
    p_plaza_number,
    p_first_shift_date,
    p_first_shift_time,
    NULL,
    false,
    NULL
  );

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

    INSERT INTO public.worker_position_assignments (
      worker_id, position_id, start_date, end_date, is_current, position_work_content_id,
      plaza_number, first_shift_date, first_shift_time
    )
    VALUES (
      p_worker_id, p_new_position_id, p_reincorporation_date, NULL, true, p_position_work_content_id,
      p_plaza_number, p_first_shift_date, p_first_shift_time
    )
    RETURNING id INTO v_new_assignment_id;

    PERFORM public.ensure_position_rotation_version_on_first_shift(
      p_new_position_id, p_first_shift_date, p_plaza_number
    );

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

    INSERT INTO public.worker_position_assignments (
      worker_id, position_id, start_date, end_date, is_current, position_work_content_id,
      plaza_number, first_shift_date, first_shift_time
    )
    VALUES (
      p_worker_id, p_new_position_id, p_reincorporation_date, NULL, true, p_position_work_content_id,
      p_plaza_number, p_first_shift_date, p_first_shift_time
    )
    RETURNING id INTO v_new_assignment_id;

    PERFORM public.ensure_position_rotation_version_on_first_shift(
      p_new_position_id, p_first_shift_date, p_plaza_number
    );

    INSERT INTO public.worker_employment_movements (
      worker_id, movement_type, previous_assignment_id, new_assignment_id,
      effective_date, reason, notes, created_by
    ) VALUES (
      p_worker_id, 'REINCORPORACION', NULL, v_new_assignment_id,
      p_reincorporation_date, COALESCE(v_job.name, v_position.name, 'Reincorporación de Cuadro'),
      nullif(btrim(coalesce(p_notes, '')), ''), auth.uid()
    );

    PERFORM public.create_payroll_movement(
      p_worker_id, 'ALTA', p_reincorporation_date, p_new_position_id, NULL,
      v_new_assignment_id, v_new_assignment_id, NULL, NULL, NULL, NULL,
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

  INSERT INTO public.worker_position_assignments (
    worker_id, position_id, start_date, end_date, is_current, position_work_content_id,
    plaza_number, first_shift_date, first_shift_time
  )
  VALUES (
    p_worker_id, p_new_position_id, p_reincorporation_date, NULL, true, p_position_work_content_id,
    p_plaza_number, p_first_shift_date, p_first_shift_time
  )
  RETURNING id INTO v_new_assignment_id;

  PERFORM public.ensure_position_rotation_version_on_first_shift(
    p_new_position_id, p_first_shift_date, p_plaza_number
  );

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
$function$;
REVOKE ALL ON FUNCTION public.reincorporate_worker(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, date, uuid, integer, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reincorporate_worker(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, date, uuid, integer, date, time) TO authenticated, service_role;

-- 5. create_worker_pluriemploy
DROP FUNCTION IF EXISTS public.create_worker_pluriemploy(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, uuid);
CREATE OR REPLACE FUNCTION public.create_worker_pluriemploy(
  p_worker_id uuid,
  p_position_id uuid,
  p_hire_date date,
  p_contract_type_id uuid,
  p_contract_start_date date DEFAULT NULL::date,
  p_contract_end_date date DEFAULT NULL::date,
  p_notes text DEFAULT NULL::text,
  p_representative_assignment_id uuid DEFAULT NULL::uuid,
  p_signature_date date DEFAULT NULL::date,
  p_signature_place text DEFAULT NULL::text,
  p_payment_method_id uuid DEFAULT NULL::uuid,
  p_compensation_components jsonb DEFAULT NULL::jsonb,
  p_payment_schedule_text text DEFAULT NULL::text,
  p_position_work_content_id uuid DEFAULT NULL::uuid,
  p_plaza_number integer DEFAULT NULL,
  p_first_shift_date date DEFAULT NULL,
  p_first_shift_time time DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_worker public.workers%rowtype;
  v_position public.organization_positions%rowtype;
  v_job public.organization_jobs%rowtype;
  v_contract_type public.employment_contract_types%rowtype;
  v_active_contracts integer;
  v_occupied integer;
  v_contract_start date;
  v_new_assignment_id uuid;
  v_contract_id uuid;
  v_conditions jsonb;
  v_movement_id uuid;
  v_readiness jsonb;
  v_msg text;
begin
  if auth.uid() is null then
    raise exception 'No autenticado';
  end if;

  if p_position_id is null then
    raise exception 'El segundo puesto es obligatorio';
  end if;

  if p_hire_date is null then
    raise exception 'La fecha de incorporación al segundo puesto es obligatoria';
  end if;

  select * into v_worker from public.workers where id = p_worker_id for update;
  if not found then
    raise exception 'Trabajador no encontrado';
  end if;

  if not public.can_access_entity(v_worker.organization_entity_id, 'workers.manage') then
    raise exception 'No tiene permiso para gestionar trabajadores de esta entidad';
  end if;

  if v_worker.employment_status <> 'active' then
    raise exception 'El trabajador no está activo';
  end if;

  select count(*) into v_active_contracts
  from public.employment_contracts
  where worker_id = p_worker_id and is_current = true;

  if v_active_contracts = 0 then
    raise exception 'El trabajador no tiene un contrato activo: use la contratación normal';
  end if;

  if v_active_contracts >= 2 then
    raise exception 'El trabajador ya tiene 2 contratos activos: no se puede crear un tercero';
  end if;

  select * into v_position from public.organization_positions where id = p_position_id for update;
  if not found then
    raise exception 'El puesto seleccionado no existe';
  end if;

  if v_position.organization_entity_id <> v_worker.organization_entity_id then
    raise exception 'El puesto seleccionado no pertenece a la entidad del trabajador';
  end if;

  if not v_position.is_active then
    raise exception 'El puesto seleccionado no está activo';
  end if;

  if exists (
    select 1 from public.worker_position_assignments a
    where a.worker_id = p_worker_id
      and a.position_id = p_position_id
      and a.is_current = true
      and a.start_date <= public.cuba_current_date()
      and (a.end_date is null or a.end_date >= public.cuba_current_date())
  ) then
    raise exception 'El trabajador ya ocupa el puesto seleccionado';
  end if;

  select * into v_job from public.organization_jobs where id = v_position.job_id;

  if coalesce(v_job.is_principal_specialist, false) then
    raise exception 'El segundo puesto pertenece a un Cargo Especialista Principal (Resolución); Pluriempleo sólo admite puestos con contrato laboral';
  end if;

  select count(*) into v_occupied
  from public.worker_position_assignments a
  join public.workers w on w.id = a.worker_id
  where a.position_id = p_position_id
    and a.is_current = true
    and a.start_date <= public.cuba_current_date()
    and (a.end_date is null or a.end_date >= public.cuba_current_date())
    and w.employment_status = 'active';

  if v_occupied >= v_position.authorized_quantity then
    raise exception 'El puesto seleccionado ya no tiene vacantes disponibles';
  end if;

  perform public.validate_rotation_assignment_fields(
    p_position_id,
    p_hire_date,
    p_plaza_number,
    p_first_shift_date,
    p_first_shift_time,
    null,
    false,
    null
  );

  if p_contract_type_id is null then
    raise exception 'El tipo de contrato es obligatorio';
  end if;

  select * into v_contract_type from public.employment_contract_types
  where id = p_contract_type_id and is_active = true;
  if not found then
    raise exception 'El tipo de contrato seleccionado no es válido';
  end if;

  v_contract_start := coalesce(p_contract_start_date, p_hire_date);

  if v_contract_type.code = 'DETERMINADO' and p_contract_end_date is null then
    raise exception 'El contrato por tiempo determinado requiere una fecha de fin';
  end if;

  if p_contract_end_date is not null and p_contract_end_date <= v_contract_start then
    raise exception 'La fecha de fin del contrato debe ser posterior a su inicio';
  end if;

  v_readiness := public.validate_hiring_readiness(
    null, p_worker_id, p_position_id, p_signature_date, p_contract_type_id,
    p_signature_place, p_payment_method_id, p_representative_assignment_id,
    v_contract_start, p_contract_end_date
  );
  if not (v_readiness->>'ready')::boolean then
    v_msg := public.format_contract_readiness_message(v_readiness->'missing');
    raise exception '%', coalesce(
      v_msg, 'No se puede realizar la contratación por Pluriempleo: faltan datos obligatorios.'
    );
  end if;

  insert into public.worker_position_assignments (
    worker_id, position_id, start_date, end_date, is_current, position_work_content_id,
    plaza_number, first_shift_date, first_shift_time
  )
  values (
    p_worker_id, p_position_id, p_hire_date, null, true, p_position_work_content_id,
    p_plaza_number, p_first_shift_date, p_first_shift_time
  )
  returning id into v_new_assignment_id;

  perform public.ensure_position_rotation_version_on_first_shift(
    p_position_id, p_first_shift_date, p_plaza_number
  );

  insert into public.employment_contracts (
    company_client_id, organization_entity_id, worker_id, assignment_id, contract_type_id,
    start_date, end_date, is_current
  ) values (
    v_worker.company_client_id, v_worker.organization_entity_id, p_worker_id, v_new_assignment_id,
    p_contract_type_id, v_contract_start, p_contract_end_date, true
  ) returning id into v_contract_id;

  perform public.capture_contract_salary_snapshot(
    v_contract_id, 'INITIAL_CONTRACT', v_contract_start, null
  );
  perform public.capture_contract_party_snapshot(
    v_contract_id, p_representative_assignment_id, coalesce(p_signature_date, v_contract_start)
  );

  v_conditions := public.apply_contract_conditions(
    v_contract_id, p_signature_date, p_signature_place, p_payment_method_id,
    p_compensation_components, p_representative_assignment_id,
    nullif(btrim(coalesce(p_payment_schedule_text, '')), '')
  );

  insert into public.worker_employment_movements (
    worker_id, movement_type, previous_assignment_id, new_assignment_id,
    previous_contract_id, new_contract_id, effective_date, reason, notes, created_by
  ) values (
    p_worker_id, 'PLURIEMPLEO', null, v_new_assignment_id,
    null, v_contract_id, p_hire_date,
    coalesce(nullif(btrim(coalesce(v_job.name, '')), ''), 'Pluriempleo'),
    nullif(btrim(coalesce(p_notes, '')), ''), auth.uid()
  );

  v_movement_id := public.create_payroll_movement(
    p_worker_id    => p_worker_id,
    p_event_type   => 'ALTA',
    p_effective_date => p_hire_date,
    p_old_position_id => p_position_id,
    p_new_position_id => null,
    p_assignment_id  => v_new_assignment_id,
    p_event_id       => v_new_assignment_id
  );

  return jsonb_build_object(
    'worker_id', p_worker_id,
    'assignment_id', v_new_assignment_id,
    'contract_id', v_contract_id,
    'movement_id', v_movement_id,
    'effective_date', p_hire_date,
    'total_compensation_snapshot', v_conditions->'total_compensation_snapshot'
  );
end $function$;
REVOKE ALL ON FUNCTION public.create_worker_pluriemploy(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, uuid, integer, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_worker_pluriemploy(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, uuid, integer, date, time) TO authenticated, service_role;

-- 6. create_worker_with_position
DROP FUNCTION IF EXISTS public.create_worker_with_position(uuid, jsonb, uuid, date, uuid, date, date, uuid, text[], date, text, uuid, jsonb, text, uuid);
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
  p_payment_schedule_text text DEFAULT NULL::text,
  p_position_work_content_id uuid DEFAULT NULL::uuid,
  p_plaza_number integer DEFAULT NULL,
  p_first_shift_date date DEFAULT NULL,
  p_first_shift_time time DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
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

  PERFORM public.validate_rotation_assignment_fields(
    p_position_id,
    v_hire_date,
    p_plaza_number,
    p_first_shift_date,
    p_first_shift_time,
    NULL,
    false,
    NULL
  );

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
    INSERT INTO public.worker_position_assignments (
      worker_id, position_id, start_date, end_date, is_current, position_work_content_id,
      plaza_number, first_shift_date, first_shift_time
    )
    VALUES (
      v_worker_id, p_position_id, v_hire_date, NULL, true, p_position_work_content_id,
      p_plaza_number, p_first_shift_date, p_first_shift_time
    )
    RETURNING id INTO v_assignment_id;

    PERFORM public.ensure_position_rotation_version_on_first_shift(
      p_position_id, p_first_shift_date, p_plaza_number
    );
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
    worker_id, movement_type, previous_assignment_id, new_assignment_id,
    previous_contract_id, new_contract_id, effective_date, reason, notes, created_by
  ) VALUES (
    v_worker_id, 'ALTA', NULL, v_assignment_id,
    NULL, v_contract_id, v_hire_date,
    COALESCE(v_contract_type.name, v_job.name, v_position.name, 'Incorporación inicial'),
    NULL, auth.uid()
  );

  IF v_is_cuadro THEN
    PERFORM public.create_payroll_movement(
      v_worker_id, 'ALTA', v_hire_date, p_position_id, NULL,
      v_assignment_id, v_assignment_id, NULL, NULL, NULL, NULL,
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
$function$;
REVOKE ALL ON FUNCTION public.create_worker_with_position(uuid, jsonb, uuid, date, uuid, date, date, uuid, text[], date, text, uuid, jsonb, text, uuid, integer, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_worker_with_position(uuid, jsonb, uuid, date, uuid, date, date, uuid, text[], date, text, uuid, jsonb, text, uuid, integer, date, time) TO authenticated, service_role;

-- 7. migration_create_worker (puede omitir primer turno; queda marcado "Falta el primer turno")
CREATE OR REPLACE FUNCTION public.migration_create_worker(p_entity_id uuid, p_row jsonb, p_batch_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
    v_tenant_id uuid;
    v_entity_name text;
    v_worker_id uuid;
    v_code text;
    v_assignment_id uuid;
    v_contract_id uuid;
    v_position public.organization_positions%rowtype;
    v_occ integer;
    v_ident text;
    v_start date;
    v_assign_start date;
    v_plaza_number integer;
    v_first_shift_date date;
    v_first_shift_time time;
    v_missing_first_shift boolean := false;
    v_balance numeric;
    v_cutoff date;
    v_contract jsonb;
    v_rep public.organization_representative_assignments%rowtype;
    v_scale_id uuid;
    v_group_id uuid;
    v_group_seq integer;
    v_attempt integer;
    v_contract_type_code text;
    v_contract_start date;
    v_contract_end date;
BEGIN
    v_position := NULL;
    v_rep := NULL;

    IF NOT public.can_access_entity(p_entity_id, 'workers.manage') THEN
        RAISE EXCEPTION 'No tiene permiso para gestionar trabajadores en esta entidad';
    END IF;

    SELECT company_client_id, name INTO v_tenant_id, v_entity_name
    FROM public.organization_entities
    WHERE id = p_entity_id AND is_active = true;
    IF v_tenant_id IS NULL THEN
        RAISE EXCEPTION 'La entidad no existe o no está activa';
    END IF;

    v_ident := NULLIF(btrim(COALESCE(p_row ->> 'identification', '')), '');
    IF v_ident IS NULL THEN
        RAISE EXCEPTION 'El carné de identidad es obligatorio';
    END IF;
    IF NULLIF(btrim(COALESCE(p_row ->> 'first_name', '')), '') IS NULL THEN
        RAISE EXCEPTION 'El nombre es obligatorio';
    END IF;
    IF NULLIF(btrim(COALESCE(p_row ->> 'first_surname', '')), '') IS NULL THEN
        RAISE EXCEPTION 'El primer apellido es obligatorio';
    END IF;

    v_start := NULLIF(btrim(COALESCE(p_row ->> 'employment_start_date', '')), '')::date;
    IF v_start IS NULL THEN
        RAISE EXCEPTION 'La fecha de incorporación es obligatoria';
    END IF;
    IF v_start > public.cuba_current_date() THEN
        RAISE EXCEPTION 'La fecha de incorporación no puede ser futura';
    END IF;

    IF NULLIF(btrim(COALESCE(p_row ->> 'position_id', '')), '') IS NOT NULL THEN
        SELECT op.*
        INTO v_position
        FROM public.organization_positions op
        WHERE op.id = (p_row ->> 'position_id')::uuid
          AND op.organization_entity_id = p_entity_id
          AND op.is_active = true;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Puesto no encontrado o inactivo en esta entidad';
        END IF;

        SELECT COUNT(*) INTO v_occ
        FROM public.worker_position_assignments a
        JOIN public.workers w ON w.id = a.worker_id
        WHERE a.position_id = v_position.id
          AND a.is_current = true AND a.start_date <= public.cuba_current_date() AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
          AND w.employment_status = 'active';

        IF v_occ >= v_position.authorized_quantity THEN
            RAISE EXCEPTION 'El puesto no tiene plazas disponibles (capacidad: %, ocupadas: %)',
                v_position.authorized_quantity, v_occ;
        END IF;

        v_assign_start := COALESCE(NULLIF(btrim(COALESCE(p_row ->> 'assignment_start_date', '')), '')::date, v_start);
        v_plaza_number := NULLIF(btrim(COALESCE(p_row ->> 'plaza_number', '')), '')::integer;
        v_first_shift_date := NULLIF(btrim(COALESCE(p_row ->> 'first_shift_date', '')), '')::date;
        v_first_shift_time := NULLIF(btrim(COALESCE(p_row ->> 'first_shift_time', '')), '')::time;

        PERFORM public.validate_rotation_assignment_fields(
            v_position.id,
            v_assign_start,
            v_plaza_number,
            v_first_shift_date,
            v_first_shift_time,
            NULL,
            true,
            NULL
        );

        IF COALESCE(v_position.schedule_mode, 'REGULAR') = 'ROTATIVO' AND v_first_shift_date IS NULL THEN
            v_missing_first_shift := true;
        END IF;
    END IF;

    FOR v_attempt IN 1..5 LOOP
        v_code := 'TRB-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
        BEGIN
            INSERT INTO public.workers (
                company_client_id, organization_entity_id, code,
                first_name, first_surname, second_surname, identification, birth_date,
                gender_id, marital_status_id, education_level_id, specialty, skin_color_id,
                profession_or_trade, address, province, municipality, phone, email,
                hire_date, employment_start_date, employment_status,
                origin, migrated_at, migration_batch_id
            ) VALUES (
                v_tenant_id, p_entity_id, v_code,
                btrim(p_row ->> 'first_name'),
                btrim(p_row ->> 'first_surname'),
                NULLIF(btrim(COALESCE(p_row ->> 'second_surname', '')), ''),
                v_ident,
                NULLIF(btrim(COALESCE(p_row ->> 'birth_date', '')), '')::date,
                NULLIF(btrim(COALESCE(p_row ->> 'gender_id', '')), ''),
                NULLIF(btrim(COALESCE(p_row ->> 'marital_status_id', '')), ''),
                NULLIF(btrim(COALESCE(p_row ->> 'education_level_id', '')), ''),
                NULLIF(btrim(COALESCE(p_row ->> 'specialty', '')), ''),
                NULLIF(btrim(COALESCE(p_row ->> 'skin_color_id', '')), ''),
                NULLIF(btrim(COALESCE(p_row ->> 'profession_or_trade', '')), ''),
                NULLIF(btrim(COALESCE(p_row ->> 'address', '')), ''),
                NULLIF(btrim(COALESCE(p_row ->> 'province', '')), ''),
                NULLIF(btrim(COALESCE(p_row ->> 'municipality', '')), ''),
                NULLIF(btrim(COALESCE(p_row ->> 'phone', '')), ''),
                NULLIF(btrim(COALESCE(p_row ->> 'email', '')), ''),
                v_start, v_start, 'active',
                'MIGRATION', now(), p_batch_id
            ) RETURNING id INTO v_worker_id;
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

    IF jsonb_typeof(p_row -> 'driving_license_category_ids') = 'array' THEN
        INSERT INTO public.worker_driving_license_categories (worker_id, driving_license_category_id)
        SELECT DISTINCT v_worker_id, d.id
        FROM jsonb_array_elements_text(p_row -> 'driving_license_category_ids') AS c
        JOIN public.driving_license_categories d ON d.id = btrim(c)
        WHERE NULLIF(btrim(c), '') IS NOT NULL
        ON CONFLICT DO NOTHING;
    END IF;

    IF v_position.id IS NOT NULL THEN
        INSERT INTO public.worker_position_assignments (
            worker_id, position_id, start_date, end_date, is_current,
            plaza_number, first_shift_date, first_shift_time
        )
        VALUES (
            v_worker_id,
            v_position.id,
            v_assign_start,
            NULL,
            true,
            v_plaza_number,
            v_first_shift_date,
            v_first_shift_time
        )
        RETURNING id INTO v_assignment_id;

        IF v_first_shift_date IS NOT NULL THEN
            PERFORM public.ensure_position_rotation_version_on_first_shift(
                v_position.id,
                v_first_shift_date,
                v_plaza_number
            );
        END IF;
    END IF;

    v_contract := p_row -> 'contract';
    IF v_assignment_id IS NOT NULL
       AND v_contract IS NOT NULL
       AND jsonb_typeof(v_contract) = 'object'
       AND NULLIF(btrim(COALESCE(v_contract ->> 'contract_type_id', '')), '') IS NOT NULL THEN

        v_contract_start := NULLIF(btrim(COALESCE(v_contract ->> 'start_date', '')), '')::date;
        v_contract_end := NULLIF(btrim(COALESCE(v_contract ->> 'end_date', '')), '')::date;
        IF v_contract_start IS NULL THEN
            RAISE EXCEPTION 'El contrato migrado requiere fecha de inicio';
        END IF;

        SELECT code INTO v_contract_type_code
        FROM public.employment_contract_types
        WHERE id = (v_contract ->> 'contract_type_id')::uuid AND is_active = true;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Tipo de contrato no encontrado o inactivo';
        END IF;
        IF v_contract_type_code = 'DETERMINADO' AND v_contract_end IS NULL THEN
            RAISE EXCEPTION 'El contrato por tiempo determinado requiere una fecha de fin';
        END IF;
        IF v_contract_end IS NOT NULL AND v_contract_end <= v_contract_start THEN
            RAISE EXCEPTION 'La fecha de fin del contrato debe ser posterior a su inicio';
        END IF;

        SELECT j.salary_group_id, sg.sequence_number
        INTO v_group_id, v_group_seq
        FROM public.organization_positions op
        JOIN public.organization_jobs j ON j.id = op.job_id
        LEFT JOIN public.salary_groups sg ON sg.id = j.salary_group_id
        WHERE op.id = v_position.id;

        v_scale_id := public.resolve_salary_scale_for_entity(p_entity_id);

        IF NULLIF(btrim(COALESCE(v_contract ->> 'representative_assignment_id', '')), '') IS NOT NULL THEN
            SELECT ora.person_name, rp.title
            INTO v_rep
            FROM public.organization_representative_assignments ora
            JOIN public.organization_representative_positions rp
              ON rp.id = ora.representative_position_id
            WHERE ora.id = (v_contract ->> 'representative_assignment_id')::uuid
              AND ora.organization_entity_id = p_entity_id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Representante no válido para esta entidad';
            END IF;
        END IF;

        INSERT INTO public.employment_contracts (
            company_client_id, organization_entity_id, worker_id, assignment_id,
            contract_type_id, start_date, end_date, is_current,
            salary_group_id, salary_scale_id, salary_amount, salary_currency_code,
            salary_effective_date, salary_captured_at, salary_snapshot_status,
            representative_assignment_id, representative_name_snapshot,
            representative_position_snapshot, representative_captured_at,
            entity_name_snapshot,
            signature_date, signature_place, payment_method_id, payment_schedule_text,
            total_compensation_snapshot, conditions_captured_at
        ) VALUES (
            v_tenant_id, p_entity_id, v_worker_id, v_assignment_id,
            (v_contract ->> 'contract_type_id')::uuid, v_contract_start, v_contract_end, true,
            v_group_id, v_scale_id,
            NULLIF(btrim(COALESCE(v_contract ->> 'salary_amount', '')), '')::numeric,
            COALESCE(NULLIF(btrim(COALESCE(v_contract ->> 'salary_currency', '')), ''), 'CUP'),
            v_contract_start, now(), 'CAPTURED',
            (v_contract ->> 'representative_assignment_id')::uuid,
            v_rep.person_name, v_rep.title, now(),
            v_entity_name,
            NULLIF(btrim(COALESCE(v_contract ->> 'signature_date', '')), '')::date,
            NULLIF(btrim(COALESCE(v_contract ->> 'signature_place', '')), ''),
            NULLIF(btrim(COALESCE(v_contract ->> 'payment_method_id', '')), '')::uuid,
            NULLIF(btrim(COALESCE(v_contract ->> 'payment_schedule_text', '')), ''),
            NULLIF(btrim(COALESCE(v_contract ->> 'salary_amount', '')), '')::numeric,
            now()
        ) RETURNING id INTO v_contract_id;

        IF NULLIF(btrim(COALESCE(v_contract ->> 'salary_amount', '')), '') IS NOT NULL THEN
            PERFORM public.record_worker_salary_event(
                v_worker_id, v_contract_id, v_assignment_id,
                v_group_id, v_scale_id, NULL,
                NULL,
                (v_contract ->> 'salary_amount')::numeric,
                COALESCE(NULLIF(btrim(COALESCE(v_contract ->> 'salary_currency', '')), ''), 'CUP'),
                v_contract_start,
                'INITIAL_CONTRACT',
                'Contrato migrado (estado inicial)'
            );
        END IF;
    END IF;

    IF NULLIF(btrim(COALESCE(p_row ->> 'initial_vacation_balance', '')), '') IS NOT NULL THEN
        v_balance := (p_row ->> 'initial_vacation_balance')::numeric;
        v_cutoff := COALESCE(
            NULLIF(btrim(COALESCE(p_row ->> 'vacation_cutoff_date', '')), '')::date,
            v_start
        );
        IF v_balance < 0 OR v_balance > 24 THEN
            RAISE EXCEPTION 'El saldo inicial de vacaciones debe estar entre 0 y 24 días';
        END IF;

        INSERT INTO public.worker_vacation_movements (
            company_client_id, organization_entity_id, worker_id,
            movement_type, amount, calculated_amount, effective_date,
            description, created_by
        ) VALUES (
            v_tenant_id, p_entity_id, v_worker_id,
            'INITIAL_BALANCE', round(v_balance, 4), round(v_balance, 4), v_cutoff,
            format('Saldo inicial a %s', to_char(v_cutoff, 'DD/MM/YYYY')), auth.uid()
        );
    END IF;

    RETURN jsonb_build_object(
        'worker_id', v_worker_id,
        'code', v_code,
        'assignment_id', v_assignment_id,
        'contract_id', v_contract_id,
        'missing_first_shift', v_missing_first_shift
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.migration_create_worker(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.migration_create_worker(uuid, jsonb, text) TO authenticated, service_role;


-- =============================================================================
-- A9: Corregir plaza y primer turno (update_assignment_first_shift)
-- =============================================================================
DROP FUNCTION IF EXISTS public.update_assignment_first_shift(uuid, integer, date, time without time zone);

CREATE OR REPLACE FUNCTION public.update_assignment_first_shift(
  p_assignment_id uuid,
  p_plaza_number integer,
  p_first_shift_date date,
  p_first_shift_time time without time zone
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_assignment public.worker_position_assignments%ROWTYPE;
  v_pos public.organization_positions%ROWTYPE;
  v_worker public.workers%ROWTYPE;
  v_ver_count integer := 0;
  v_other_count integer := 0;
  v_actor_name text;
  v_actor_username text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF to_regprocedure('public.assert_password_change_allowed()') IS NOT NULL THEN
    PERFORM public.assert_password_change_allowed();
  END IF;
  IF p_assignment_id IS NULL THEN
    RAISE EXCEPTION 'La asignación es obligatoria';
  END IF;

  SELECT * INTO v_assignment
  FROM public.worker_position_assignments
  WHERE id = p_assignment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Asignación no encontrada';
  END IF;

  SELECT * INTO v_pos
  FROM public.organization_positions
  WHERE id = v_assignment.position_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Puesto no encontrado';
  END IF;

  IF NOT public.can_access_entity(v_pos.organization_entity_id, 'workers.manage') THEN
    RAISE EXCEPTION 'No tiene permiso para modificar el primer turno de los trabajadores de esta entidad';
  END IF;

  IF NOT public.is_rotativo_schedule_enabled() THEN
    RAISE EXCEPTION 'La modalidad de turnos ROTATIVO está deshabilitada temporalmente; no se puede modificar el primer turno';
  END IF;

  IF COALESCE(v_pos.schedule_mode, 'REGULAR') <> 'ROTATIVO' THEN
    RAISE EXCEPTION 'Solo se puede configurar el primer turno en puestos de modalidad ROTATIVO';
  END IF;

  SELECT * INTO v_worker
  FROM public.workers
  WHERE id = v_assignment.worker_id;

  SELECT COUNT(*) INTO v_ver_count
  FROM public.position_rotation_versions rv
  WHERE rv.position_id = v_pos.id;

  -- Contar cualquier otra asignación del puesto (activa o no) que haya tenido primer turno
  SELECT COUNT(*) INTO v_other_count
  FROM public.worker_position_assignments a
  WHERE a.position_id = v_pos.id
    AND a.id <> p_assignment_id
    AND a.first_shift_date IS NOT NULL;

  PERFORM public.validate_rotation_assignment_fields(
    v_pos.id,
    v_assignment.start_date,
    p_plaza_number,
    p_first_shift_date,
    p_first_shift_time,
    p_assignment_id,
    false,
    v_assignment.end_date
  );

  -- Si es el único trabajador con primer turno y solo hay una versión, debe ser plaza 1 y se mueve effective_from
  IF v_other_count = 0 AND v_ver_count = 1 THEN
    IF p_plaza_number IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'El único trabajador de la rotación debe ocupar la plaza 1';
    END IF;
  END IF;

  UPDATE public.worker_position_assignments
  SET plaza_number = p_plaza_number,
      first_shift_date = p_first_shift_date,
      first_shift_time = p_first_shift_time,
      updated_at = now()
  WHERE id = p_assignment_id;

  IF v_other_count = 0 AND v_ver_count = 1 THEN
    UPDATE public.position_rotation_versions
    SET effective_from = p_first_shift_date,
        initial_plaza = 1,
        updated_at = now()
    WHERE position_id = v_pos.id;
  ELSE
    PERFORM public.ensure_position_rotation_version_on_first_shift(
      v_pos.id,
      p_first_shift_date,
      p_plaza_number
    );
  END IF;

  IF to_regclass('public.audit_events') IS NOT NULL THEN
    SELECT
      COALESCE(NULLIF(btrim(u.raw_user_meta_data->>'full_name'), ''), u.email),
      u.email
    INTO v_actor_name, v_actor_username
    FROM auth.users u
    WHERE u.id = auth.uid();

    INSERT INTO public.audit_events (
      id,
      occurred_at,
      actor_user_id,
      actor_full_name,
      actor_username,
      scope,
      organization_entity_id,
      entity_name,
      company_client_id,
      module,
      action,
      entity_type,
      record_id,
      description,
      old_values,
      new_values,
      result
    ) VALUES (
      gen_random_uuid(),
      now(),
      auth.uid(),
      v_actor_name,
      v_actor_username,
      'ENTITY',
      v_pos.organization_entity_id,
      (SELECT name FROM public.organization_entities WHERE id = v_pos.organization_entity_id),
      v_worker.company_client_id,
      'workers',
      'update_assignment_first_shift',
      'worker_position_assignments',
      p_assignment_id::text,
      format(
        'Actualizó plaza y primer turno de %s en %s',
        concat_ws(' ', v_worker.first_name, v_worker.first_surname, v_worker.second_surname),
        v_pos.name
      ),
      jsonb_build_object(
        'plaza_number', v_assignment.plaza_number,
        'first_shift_date', v_assignment.first_shift_date,
        'first_shift_time', CASE WHEN v_assignment.first_shift_time IS NOT NULL THEN to_char(v_assignment.first_shift_time, 'HH24:MI') ELSE NULL END
      ),
      jsonb_build_object(
        'plaza_number', p_plaza_number,
        'first_shift_date', p_first_shift_date,
        'first_shift_time', to_char(p_first_shift_time, 'HH24:MI')
      ),
      'SUCCESS'
    );
  END IF;

  RETURN jsonb_build_object(
    'assignment_id', p_assignment_id,
    'position_id', v_pos.id,
    'plaza_number', p_plaza_number,
    'first_shift_date', p_first_shift_date,
    'first_shift_time', to_char(p_first_shift_time, 'HH24:MI')
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.update_assignment_first_shift(uuid, integer, date, time without time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_assignment_first_shift(uuid, integer, date, time without time zone) TO authenticated, service_role;

COMMIT;
