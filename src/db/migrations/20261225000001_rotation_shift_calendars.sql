-- =============================================================================
-- 20261225000001_rotation_shift_calendars.sql
-- Fase B — Calendarios de turnos rotativos (B1–B6)
-- =============================================================================
-- Depende de 20261224000001_position_schedule_modes_v2.sql (Fase A).
-- No modifica 20261223000001_regular_prenomina_exclude_holidays.sql ni Fase A.
-- Mantiene public.is_rotativo_schedule_enabled() = false.
--
-- Incluye:
--   B1. Calendario teórico por fecha (usa la versión vigente cada día).
--   B2. Tabla public.position_shifts (shift_date, start_at, end_at, source,
--       trigger de no-solapamiento que permite tramos distintos el mismo día).
--   B3. Generador en SQL en 2 pasos (sin EXECUTE para PUBLIC/anon/authenticated):
--       Paso 1: rotación base (sin ausencias, respetando first_shift_date y
--               no-días-consecutivos).
--       Paso 2: calendario real (respeta MANUAL salvo ausencia; víspera no
--               asignada cuando el turno cruza medianoche; reparto cíclico
--               equitativo durante ausencias; retorno inmediato al orden base
--               cuando todos están presentes; sin días consecutivos).
--   B4. Recálculo automático en la misma transacción vía triggers + resumen de
--       impacto en register_worker_vacation + cancel_worker_vacation +
--       auditoría en public.audit_events + función única de turno bloqueado
--       public.is_rotation_shift_locked().
--   B5. RPCs públicas para «Calendario de turnos» (staffing.view / staffing.manage).
--   B6. Conteo de horas exacto con división por mes (incluye turno del último
--       día del mes anterior, alta a mitad de mes, primer turno tardío y plazas
--       vacantes; las ausencias no bajan horas teóricas).
-- =============================================================================

BEGIN;

-- =============================================================================
-- B2. Tabla public.position_shifts
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.position_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_client_id uuid REFERENCES public.company_clients(id) ON DELETE SET NULL,
  organization_entity_id uuid NOT NULL REFERENCES public.organization_entities(id) ON DELETE CASCADE,
  position_id uuid NOT NULL REFERENCES public.organization_positions(id) ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES public.worker_position_assignments(id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.workers(id) ON DELETE CASCADE,
  shift_date date NOT NULL,
  start_at timestamp without time zone NOT NULL,
  end_at timestamp without time zone NOT NULL,
  source text NOT NULL DEFAULT 'AUTO',
  notes text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT position_shifts_time_order_check CHECK (end_at > start_at),
  CONSTRAINT position_shifts_source_check CHECK (source IN ('AUTO', 'MANUAL'))
);

CREATE INDEX IF NOT EXISTS idx_position_shifts_entity
  ON public.position_shifts (organization_entity_id);
CREATE INDEX IF NOT EXISTS idx_position_shifts_pos_date
  ON public.position_shifts (position_id, shift_date);
CREATE INDEX IF NOT EXISTS idx_position_shifts_pos_range
  ON public.position_shifts (position_id, start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_position_shifts_worker_date
  ON public.position_shifts (worker_id, shift_date);
CREATE INDEX IF NOT EXISTS idx_position_shifts_assignment_date
  ON public.position_shifts (assignment_id, shift_date);

CREATE OR REPLACE FUNCTION public.position_shifts_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pos_entity uuid;
  v_pos_company uuid;
  v_asg_worker uuid;
  v_asg_position uuid;
BEGIN
  SELECT op.organization_entity_id, oe.company_client_id
  INTO v_pos_entity, v_pos_company
  FROM public.organization_positions op
  JOIN public.organization_entities oe ON oe.id = op.organization_entity_id
  WHERE op.id = NEW.position_id;

  IF v_pos_entity IS NULL THEN
    RAISE EXCEPTION 'Puesto no encontrado';
  END IF;

  IF NEW.organization_entity_id IS NULL THEN
    NEW.organization_entity_id := v_pos_entity;
  ELSIF NEW.organization_entity_id <> v_pos_entity THEN
    RAISE EXCEPTION 'La entidad del turno no coincide con la del puesto';
  END IF;

  NEW.company_client_id := COALESCE(NEW.company_client_id, v_pos_company);

  SELECT wpa.worker_id, wpa.position_id
  INTO v_asg_worker, v_asg_position
  FROM public.worker_position_assignments wpa
  WHERE wpa.id = NEW.assignment_id;

  IF v_asg_worker IS NULL THEN
    RAISE EXCEPTION 'Asignación no encontrada';
  END IF;

  IF v_asg_position <> NEW.position_id THEN
    RAISE EXCEPTION 'La asignación no pertenece al puesto indicado';
  END IF;

  IF NEW.worker_id IS NULL THEN
    NEW.worker_id := v_asg_worker;
  ELSIF NEW.worker_id <> v_asg_worker THEN
    RAISE EXCEPTION 'El trabajador no coincide con la asignación';
  END IF;

  IF NEW.end_at <= NEW.start_at THEN
    RAISE EXCEPTION 'La hora de fin del turno debe ser posterior a la hora de inicio';
  END IF;

  -- Permite varios tramos el mismo shift_date siempre que NO se solapen.
  IF EXISTS (
    SELECT 1
    FROM public.position_shifts ps
    WHERE ps.position_id = NEW.position_id
      AND ps.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
      AND ps.start_at < NEW.end_at
      AND ps.end_at > NEW.start_at
  ) THEN
    RAISE EXCEPTION 'El turno se solapa con otro turno existente en este puesto (% a %)',
      to_char(NEW.start_at, 'DD/MM/YYYY HH24:MI'),
      to_char(NEW.end_at, 'DD/MM/YYYY HH24:MI')
      USING errcode = '23P01';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.created_at := COALESCE(NEW.created_at, now());
    NEW.created_by := COALESCE(NEW.created_by, auth.uid());
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.position_shifts_before_write() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.position_shifts_before_write() TO service_role;

DROP TRIGGER IF EXISTS trg_position_shifts_before_write ON public.position_shifts;
CREATE TRIGGER trg_position_shifts_before_write
  BEFORE INSERT OR UPDATE ON public.position_shifts
  FOR EACH ROW
  EXECUTE FUNCTION public.position_shifts_before_write();

ALTER TABLE public.position_shifts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS position_shifts_select ON public.position_shifts;
CREATE POLICY position_shifts_select
  ON public.position_shifts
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

REVOKE ALL ON TABLE public.position_shifts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.position_shifts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.position_shifts TO service_role;

-- =============================================================================
-- B4. Función única de turno bloqueado (período ROTATION cerrado en prenómina)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.is_rotation_shift_locked(
  p_position_id uuid,
  p_start_at timestamp without time zone,
  p_end_at timestamp without time zone
)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_entity_id uuid;
  v_last_instant timestamp without time zone;
  v_month_cursor date;
  v_last_month date;
BEGIN
  IF p_position_id IS NULL OR p_start_at IS NULL OR p_end_at IS NULL OR p_end_at <= p_start_at THEN
    RETURN false;
  END IF;

  SELECT op.organization_entity_id INTO v_entity_id
  FROM public.organization_positions op
  WHERE op.id = p_position_id;

  IF v_entity_id IS NULL THEN
    RETURN false;
  END IF;

  -- Un turno que termina exactamente a las 00:00 del día 1 no consume horas del mes nuevo.
  v_last_instant := p_end_at - interval '1 microsecond';
  v_month_cursor := date_trunc('month', p_start_at)::date;
  v_last_month := date_trunc('month', v_last_instant)::date;

  WHILE v_month_cursor <= v_last_month LOOP
    IF EXISTS (
      SELECT 1
      FROM public.prenomina_periods pp
      WHERE pp.organization_entity_id = v_entity_id
        AND pp.period_year = extract(year FROM v_month_cursor)::integer
        AND pp.period_month = extract(month FROM v_month_cursor)::integer
        AND COALESCE(pp.period_type, 'REGULAR') = 'ROTATION'
        AND pp.status = 'CERRADA'
    ) THEN
      RETURN true;
    END IF;
    v_month_cursor := (v_month_cursor + interval '1 month')::date;
  END LOOP;

  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.is_rotation_shift_locked(uuid, timestamp without time zone, timestamp without time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_rotation_shift_locked(uuid, timestamp without time zone, timestamp without time zone) TO service_role;

-- =============================================================================
-- Helpers internos (sin EXECUTE para PUBLIC, anon ni authenticated)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.write_rotation_audit_event(
  p_entity_id uuid,
  p_company_client_id uuid,
  p_action text,
  p_record_id text,
  p_description text,
  p_old_values jsonb DEFAULT NULL,
  p_new_values jsonb DEFAULT NULL
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_actor_name text;
  v_actor_username text;
  v_entity_name text;
BEGIN
  IF p_entity_id IS NULL THEN
    RETURN;
  END IF;

  SELECT name INTO v_entity_name
  FROM public.organization_entities
  WHERE id = p_entity_id;

  IF auth.uid() IS NOT NULL THEN
    SELECT
      COALESCE(NULLIF(btrim(u.raw_user_meta_data->>'full_name'), ''), u.email),
      u.email
    INTO v_actor_name, v_actor_username
    FROM auth.users u
    WHERE u.id = auth.uid();
  ELSE
    v_actor_name := 'Sistema';
    v_actor_username := 'system';
  END IF;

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
    p_entity_id,
    v_entity_name,
    p_company_client_id,
    'staffing',
    p_action,
    'position_shifts',
    p_record_id,
    p_description,
    p_old_values,
    p_new_values,
    'SUCCESS'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.write_rotation_audit_event(uuid, uuid, text, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.write_rotation_audit_event(uuid, uuid, text, text, text, jsonb, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.get_rotation_version_on(
  p_position_id uuid,
  p_date date
)
 RETURNS public.position_rotation_versions
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ver public.position_rotation_versions%ROWTYPE;
  v_first public.position_rotation_versions%ROWTYPE;
  v_anchor date;
BEGIN
  IF p_position_id IS NULL OR p_date IS NULL THEN
    RETURN NULL;
  END IF;

  -- Punto 4: antes del inicio real de la rotación no hay versión vigente ni horas teóricas.
  SELECT LEAST(
    (SELECT MIN(rv.effective_from) FROM public.position_rotation_versions rv WHERE rv.position_id = p_position_id),
    (SELECT MIN(wpa.first_shift_date) FROM public.worker_position_assignments wpa WHERE wpa.position_id = p_position_id AND wpa.first_shift_date IS NOT NULL)
  ) INTO v_anchor;

  IF v_anchor IS NULL OR p_date < v_anchor THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_ver
  FROM public.position_rotation_versions rv
  WHERE rv.position_id = p_position_id
    AND rv.effective_from <= p_date
    AND (rv.effective_to IS NULL OR rv.effective_to >= p_date)
  ORDER BY rv.effective_from DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN v_ver;
  END IF;

  SELECT * INTO v_first
  FROM public.position_rotation_versions rv
  WHERE rv.position_id = p_position_id
  ORDER BY rv.effective_from ASC
  LIMIT 1;

  IF FOUND AND p_date >= v_anchor AND p_date < v_first.effective_from THEN
    RETURN v_first;
  END IF;

  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_rotation_version_on(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_rotation_version_on(uuid, date) TO service_role;

CREATE OR REPLACE FUNCTION public.rotation_shift_bounds(
  p_shift_date date,
  p_shift_start time without time zone,
  p_shift_end time without time zone,
  p_override_start time without time zone DEFAULT NULL
)
 RETURNS TABLE(
  start_at timestamp without time zone,
  end_at timestamp without time zone,
  crosses_midnight boolean
)
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cross boolean;
  v_eff_start time without time zone;
  v_start_date date;
BEGIN
  v_cross := (p_shift_end <= p_shift_start);
  v_eff_start := p_shift_start;
  v_start_date := p_shift_date;

  IF p_override_start IS NOT NULL AND public.is_time_within_shift_window(p_override_start, p_shift_start, p_shift_end) THEN
    v_eff_start := p_override_start;
    IF v_cross AND p_override_start < p_shift_start THEN
      v_start_date := p_shift_date + 1;
    END IF;
  END IF;

  start_at := v_start_date + v_eff_start;
  end_at := (p_shift_date + CASE WHEN v_cross THEN 1 ELSE 0 END) + p_shift_end;
  crosses_midnight := v_cross;
  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.rotation_shift_bounds(date, time without time zone, time without time zone, time without time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rotation_shift_bounds(date, time without time zone, time without time zone, time without time zone) TO service_role;

CREATE OR REPLACE FUNCTION public.rotation_shift_bounds_for_day(
  p_position_id uuid,
  p_shift_date date,
  p_ver public.position_rotation_versions,
  p_override_start time without time zone DEFAULT NULL
)
 RETURNS TABLE(
  start_at timestamp without time zone,
  end_at timestamp without time zone,
  crosses_midnight boolean
)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_next_ver public.position_rotation_versions%ROWTYPE;
  v_next_start timestamp without time zone;
  v_old_next_start timestamp without time zone;
BEGIN
  SELECT rb.start_at, rb.end_at, rb.crosses_midnight
  INTO start_at, end_at, crosses_midnight
  FROM public.rotation_shift_bounds(p_shift_date, p_ver.shift_start_time, p_ver.shift_end_time, p_override_start) rb;

  -- Punto 5: transición entre dos versiones de horario al día siguiente.
  v_next_ver := public.get_rotation_version_on(p_position_id, p_shift_date + 1);
  IF v_next_ver.id IS NOT NULL AND v_next_ver.id IS DISTINCT FROM p_ver.id THEN
    v_next_start := (p_shift_date + 1) + v_next_ver.shift_start_time;
    v_old_next_start := (p_shift_date + 1) + p_ver.shift_start_time;
    IF p_ver.shift_end_time = p_ver.shift_start_time AND end_at = v_old_next_start THEN
      -- Turno continuo de 24h (ej. 07:00-07:00 -> 06:00 o 08:00): el último termina cuando empieza el nuevo.
      IF v_next_start > start_at THEN
        end_at := v_next_start;
      END IF;
    ELSIF end_at > v_next_start AND v_next_start > start_at THEN
      -- Horario con hueco previo (ej. 19:00-07:00): solo recortar si se solapa, nunca alargar.
      end_at := v_next_start;
    END IF;
  END IF;

  RETURN NEXT;
END;
$function$;

REVOKE ALL ON FUNCTION public.rotation_shift_bounds_for_day(uuid, date, public.position_rotation_versions, time without time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rotation_shift_bounds_for_day(uuid, date, public.position_rotation_versions, time without time zone) TO service_role;

DROP FUNCTION IF EXISTS public.is_worker_absent_for_shift(uuid, date, boolean);
CREATE OR REPLACE FUNCTION public.is_worker_absent_for_shift(
  p_worker_id uuid,
  p_shift_date date,
  p_crosses_midnight boolean,
  p_assignment_id uuid DEFAULT NULL
)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Punto 2: la víspera solo se descuenta en vacaciones, NO en certificados médicos.
  -- Punto 6: las vacaciones solo aplican a esa asignación (o si no tienen assignment_id);
  --          los certificados aplican a todos los puestos del trabajador.
  SELECT EXISTS (
    SELECT 1
    FROM public.worker_vacations v
    WHERE v.worker_id = p_worker_id
      AND v.status <> 'CANCELLED'
      AND (v.assignment_id IS NULL OR p_assignment_id IS NULL OR v.assignment_id = p_assignment_id)
      AND (v.start_date - CASE WHEN p_crosses_midnight THEN 1 ELSE 0 END) <= p_shift_date
      AND v.end_date >= p_shift_date
  )
  OR EXISTS (
    SELECT 1
    FROM public.worker_medical_certificates mc
    WHERE mc.worker_id = p_worker_id
      AND mc.start_date <= p_shift_date
      AND mc.return_date > p_shift_date
  );
$function$;

REVOKE ALL ON FUNCTION public.is_worker_absent_for_shift(uuid, date, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_worker_absent_for_shift(uuid, date, boolean, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.compute_rotation_horizon(
  p_position_id uuid,
  p_min_end date DEFAULT NULL
)
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_today date := public.cuba_current_date();
  v_horizon date;
  v_max_abs date;
BEGIN
  -- Fin del mes siguiente al actual
  v_horizon := (date_trunc('month', v_today)::date + interval '2 months' - interval '1 day')::date;

  -- Si hay una ausencia más allá, cubrir hasta 1 mes después de la última ausencia
  SELECT MAX(abs_end) INTO v_max_abs
  FROM (
    SELECT v.end_date AS abs_end
    FROM public.worker_vacations v
    JOIN public.worker_position_assignments wpa ON wpa.worker_id = v.worker_id
    WHERE wpa.position_id = p_position_id
      AND v.status <> 'CANCELLED'
    UNION ALL
    SELECT (mc.return_date - 1) AS abs_end
    FROM public.worker_medical_certificates mc
    JOIN public.worker_position_assignments wpa ON wpa.worker_id = mc.worker_id
    WHERE wpa.position_id = p_position_id
  ) t;

  IF v_max_abs IS NOT NULL THEN
    v_horizon := GREATEST(
      v_horizon,
      (date_trunc('month', v_max_abs)::date + interval '2 months' - interval '1 day')::date
    );
  END IF;

  IF p_min_end IS NOT NULL THEN
    v_horizon := GREATEST(v_horizon, p_min_end);
  END IF;

  RETURN v_horizon;
END;
$function$;

REVOKE ALL ON FUNCTION public.compute_rotation_horizon(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_rotation_horizon(uuid, date) TO service_role;

-- =============================================================================
-- B3. Generador en SQL (2 pasos) — sin EXECUTE para PUBLIC/anon/authenticated
-- =============================================================================
CREATE OR REPLACE FUNCTION public.generate_position_shifts(
  p_position_id uuid,
  p_from date,
  p_to date,
  p_actor_reason text DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos public.organization_positions%ROWTYPE;
  v_company_id uuid;
  v_anchor date;
  v_eff_from date;
  v_d date;
  v_ver public.position_rotation_versions%ROWTYPE;
  v_has_ver boolean;
  v_ver_next public.position_rotation_versions%ROWTYPE;
  v_tp integer;
  v_tp_next integer;
  v_cross boolean;
  v_start_at timestamp without time zone;
  v_end_at timestamp without time zone;
  v_override_start time without time zone;

  -- Estado paso 1 (base)
  v_base_map jsonb := '{}'::jsonb;
  v_last_base_real uuid;
  v_last_base_any uuid;
  v_act_ids uuid[];
  v_act_plazas integer[];
  v_act_firsts date[];
  v_act_workers uuid[];
  v_act_first_times time without time zone[];
  v_act_count integer;
  v_first_today_idx integer;
  v_base_chosen uuid;
  v_tw uuid;
  v_idx integer;
  v_start_idx integer;
  v_cand uuid;
  v_k integer;

  -- Estado paso 2 (real)
  v_last_real uuid;
  v_last_any uuid;
  v_present_ids uuid[];
  v_avail_ids uuid[];
  v_present_count integer;
  v_avail_count integer;
  v_base_today uuid;
  v_base_next uuid;
  v_real_chosen uuid;
  v_chosen_worker uuid;
  v_chosen_first_date date;
  v_chosen_first_time time without time zone;
  v_non_next_cand uuid;
  v_existing_auto record;
  v_manual_row record;
  v_has_valid_manual boolean;
  v_has_locked_row boolean;
  v_worker_name text;

  -- Contadores / auditoría
  v_created integer := 0;
  v_updated integer := 0;
  v_deleted integer := 0;
  v_reverted_manual integer := 0;
  v_warnings jsonb := '[]'::jsonb;
BEGIN
  IF p_position_id IS NULL OR p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN
    RETURN jsonb_build_object(
      'generated', 0, 'updated', 0, 'deleted', 0,
      'reverted_manual', 0, 'warnings', '[]'::jsonb
    );
  END IF;

  SELECT * INTO v_pos
  FROM public.organization_positions
  WHERE id = p_position_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'generated', 0, 'updated', 0, 'deleted', 0,
      'reverted_manual', 0, 'warnings', '[]'::jsonb
    );
  END IF;

  SELECT company_client_id INTO v_company_id
  FROM public.organization_entities
  WHERE id = v_pos.organization_entity_id;

  -- Si el puesto no es ROTATIVO o no tiene ninguna versión de rotación, limpiar AUTO no bloqueados.
  IF COALESCE(v_pos.schedule_mode, 'REGULAR') <> 'ROTATIVO'
     OR NOT EXISTS (SELECT 1 FROM public.position_rotation_versions rv WHERE rv.position_id = p_position_id)
  THEN
    FOR v_existing_auto IN
      SELECT ps.id, ps.start_at, ps.end_at
      FROM public.position_shifts ps
      WHERE ps.position_id = p_position_id
        AND ps.source = 'AUTO'
        AND ps.shift_date BETWEEN p_from AND p_to
    LOOP
      IF NOT public.is_rotation_shift_locked(p_position_id, v_existing_auto.start_at, v_existing_auto.end_at) THEN
        DELETE FROM public.position_shifts WHERE id = v_existing_auto.id;
        v_deleted := v_deleted + 1;
      END IF;
    END LOOP;

    IF v_deleted > 0 THEN
      PERFORM public.write_rotation_audit_event(
        v_pos.organization_entity_id,
        v_company_id,
        'recalculate_position_shifts',
        p_position_id::text,
        format('Limpieza de %s turno(s) automáticos en %s (%s)', v_deleted, v_pos.name, COALESCE(p_actor_reason, 'modo_regular')),
        NULL,
        jsonb_build_object('from', p_from, 'to', p_to, 'deleted', v_deleted, 'reason', p_actor_reason)
      );
    END IF;

    RETURN jsonb_build_object(
      'generated', 0, 'updated', 0, 'deleted', v_deleted,
      'reverted_manual', 0, 'warnings', '[]'::jsonb
    );
  END IF;

  -- Fecha ancla para calcular la rotación base continua (nunca reinicia el día 1)
  SELECT LEAST(
    COALESCE((SELECT MIN(rv.effective_from) FROM public.position_rotation_versions rv WHERE rv.position_id = p_position_id), p_from),
    COALESCE((SELECT MIN(wpa.first_shift_date) FROM public.worker_position_assignments wpa WHERE wpa.position_id = p_position_id AND wpa.first_shift_date IS NOT NULL), p_from)
  ) INTO v_anchor;

  v_eff_from := p_from;
  IF p_from > v_anchor AND NOT EXISTS (
    SELECT 1 FROM public.position_shifts ps
    WHERE ps.position_id = p_position_id AND ps.shift_date < p_from
  ) THEN
    v_eff_from := v_anchor;
  END IF;

  -- =========================================================================
  -- PASO 1: Rotación base desde v_anchor hasta p_to + 1 (sin ausencias)
  -- =========================================================================
  v_last_base_real := NULL;
  v_last_base_any := NULL;
  v_d := v_anchor;

  WHILE v_d <= p_to + 1 LOOP
    v_ver := public.get_rotation_version_on(p_position_id, v_d);
    v_has_ver := (v_ver.id IS NOT NULL);

    IF NOT v_has_ver THEN
      v_base_map := jsonb_set(v_base_map, ARRAY[v_d::text], 'null'::jsonb);
      v_last_base_real := NULL;
      v_d := v_d + 1;
      CONTINUE;
    END IF;

    v_tp := public.compute_theoretical_plaza(p_position_id, v_d);

    SELECT
      COALESCE(array_agg(t.id ORDER BY t.plaza_number ASC, t.first_shift_date ASC, t.id ASC), ARRAY[]::uuid[]),
      COALESCE(array_agg(t.plaza_number ORDER BY t.plaza_number ASC, t.first_shift_date ASC, t.id ASC), ARRAY[]::integer[]),
      COALESCE(array_agg(t.first_shift_date ORDER BY t.plaza_number ASC, t.first_shift_date ASC, t.id ASC), ARRAY[]::date[])
    INTO v_act_ids, v_act_plazas, v_act_firsts
    FROM (
      SELECT wpa.id, wpa.plaza_number, wpa.first_shift_date
      FROM public.worker_position_assignments wpa
      WHERE wpa.position_id = p_position_id
        AND wpa.first_shift_date IS NOT NULL
        AND wpa.plaza_number IS NOT NULL
        AND wpa.first_shift_date <= v_d
        AND (wpa.end_date IS NULL OR wpa.end_date >= v_d)
    ) t;

    v_act_count := COALESCE(array_length(v_act_ids, 1), 0);
    v_base_chosen := NULL;

    IF v_act_count > 0 THEN
      -- (a) Si alguien tiene su primer turno hoy, ese turno es suyo (si no trabajó ayer)
      v_first_today_idx := NULL;
      FOR v_k IN 1..v_act_count LOOP
        IF v_act_firsts[v_k] = v_d THEN
          v_first_today_idx := v_k;
          EXIT;
        END IF;
      END LOOP;

      IF v_first_today_idx IS NOT NULL THEN
        IF v_act_ids[v_first_today_idx] IS DISTINCT FROM v_last_base_real THEN
          v_base_chosen := v_act_ids[v_first_today_idx];
        END IF;
      -- (b) Si todas las plazas están cubiertas, le toca a la plaza teórica del día
      ELSIF v_act_count = v_ver.authorized_quantity THEN
        v_tw := NULL;
        FOR v_k IN 1..v_act_count LOOP
          IF v_act_plazas[v_k] = v_tp THEN
            v_tw := v_act_ids[v_k];
            EXIT;
          END IF;
        END LOOP;
        IF v_tw IS NOT NULL AND v_tw IS DISTINCT FROM v_last_base_real THEN
          v_base_chosen := v_tw;
        END IF;
      -- (c) Con plazas vacantes: siguiente plaza cubierta tras quien trabajó el último turno
      ELSE
        v_start_idx := 1;
        IF v_last_base_any IS NOT NULL THEN
          v_idx := array_position(v_act_ids, v_last_base_any);
          IF v_idx IS NOT NULL THEN
            v_start_idx := (v_idx % v_act_count) + 1;
          END IF;
        END IF;

        FOR v_k IN 0..(v_act_count - 1) LOOP
          v_idx := ((v_start_idx - 1 + v_k) % v_act_count) + 1;
          v_cand := v_act_ids[v_idx];
          IF v_cand IS DISTINCT FROM v_last_base_real THEN
            v_base_chosen := v_cand;
            EXIT;
          END IF;
        END LOOP;
      END IF;
    END IF;

    IF v_base_chosen IS NOT NULL THEN
      v_base_map := jsonb_set(v_base_map, ARRAY[v_d::text], to_jsonb(v_base_chosen::text));
      v_last_base_real := v_base_chosen;
      v_last_base_any := v_base_chosen;
    ELSE
      v_base_map := jsonb_set(v_base_map, ARRAY[v_d::text], 'null'::jsonb);
      v_last_base_real := NULL;
    END IF;

    v_d := v_d + 1;
  END LOOP;

  -- =========================================================================
  -- Estado previo al día v_eff_from para Paso 2 (continuidad entre meses)
  -- =========================================================================
  SELECT ps.assignment_id INTO v_last_real
  FROM public.position_shifts ps
  WHERE ps.position_id = p_position_id
    AND ps.shift_date = v_eff_from - 1
  ORDER BY ps.end_at DESC, ps.start_at DESC
  LIMIT 1;

  SELECT ps.assignment_id INTO v_last_any
  FROM public.position_shifts ps
  WHERE ps.position_id = p_position_id
    AND ps.shift_date < v_eff_from
  ORDER BY ps.shift_date DESC, ps.end_at DESC, ps.start_at DESC
  LIMIT 1;

  -- =========================================================================
  -- PASO 2: Calendario real día a día desde v_eff_from hasta p_to
  -- =========================================================================
  v_d := v_eff_from;

  WHILE v_d <= p_to LOOP
    v_ver := public.get_rotation_version_on(p_position_id, v_d);
    v_has_ver := (v_ver.id IS NOT NULL);

    -- Si no hay versión vigente (hueco tras cierre), limpiar AUTO no bloqueados
    IF NOT v_has_ver THEN
      FOR v_existing_auto IN
        SELECT ps.id, ps.start_at, ps.end_at
        FROM public.position_shifts ps
        WHERE ps.position_id = p_position_id
          AND ps.shift_date = v_d
          AND ps.source = 'AUTO'
      LOOP
        IF NOT public.is_rotation_shift_locked(p_position_id, v_existing_auto.start_at, v_existing_auto.end_at) THEN
          DELETE FROM public.position_shifts WHERE id = v_existing_auto.id;
          v_deleted := v_deleted + 1;
        END IF;
      END LOOP;
      v_last_real := NULL;
      v_d := v_d + 1;
      CONTINUE;
    END IF;

    v_cross := (v_ver.shift_end_time <= v_ver.shift_start_time);

    -- 1. Revisar si hay algún turno bloqueado en este día
    v_has_locked_row := false;
    FOR v_manual_row IN
      SELECT ps.*
      FROM public.position_shifts ps
      WHERE ps.position_id = p_position_id
        AND ps.shift_date = v_d
      ORDER BY ps.end_at DESC, ps.start_at DESC
    LOOP
      IF public.is_rotation_shift_locked(p_position_id, v_manual_row.start_at, v_manual_row.end_at) THEN
        v_has_locked_row := true;
        v_last_real := v_manual_row.assignment_id;
        v_last_any := v_manual_row.assignment_id;
        EXIT;
      END IF;
    END LOOP;

    IF v_has_locked_row THEN
      v_d := v_d + 1;
      CONTINUE;
    END IF;

    -- 2. Revisar turnos MANUAL en este día (respetar salvo ausencia o baja)
    v_has_valid_manual := false;
    FOR v_manual_row IN
      SELECT ps.*,
             wpa.end_date AS asg_end_date,
             wpa.first_shift_date AS asg_first_date,
             concat_ws(' ', w.first_name, w.first_surname, w.second_surname) AS worker_name
      FROM public.position_shifts ps
      JOIN public.worker_position_assignments wpa ON wpa.id = ps.assignment_id
      JOIN public.workers w ON w.id = ps.worker_id
      WHERE ps.position_id = p_position_id
        AND ps.shift_date = v_d
        AND ps.source = 'MANUAL'
      ORDER BY ps.end_at DESC, ps.start_at DESC
    LOOP
      IF public.is_worker_absent_for_shift(v_manual_row.worker_id, v_d, v_cross, v_manual_row.assignment_id) THEN
        -- Excepción B4: turno MANUAL de alguien que pasa a estar ausente vuelve a AUTO con aviso
        DELETE FROM public.position_shifts WHERE id = v_manual_row.id;
        v_reverted_manual := v_reverted_manual + 1;
        v_warnings := v_warnings || jsonb_build_array(jsonb_build_object(
          'shift_date', v_d,
          'worker_id', v_manual_row.worker_id,
          'worker_name', v_manual_row.worker_name,
          'reason', 'El turno manual volvió a automático porque el trabajador está ausente ese día'
        ));
      ELSIF v_manual_row.asg_end_date IS NOT NULL AND v_manual_row.asg_end_date < v_d THEN
        DELETE FROM public.position_shifts WHERE id = v_manual_row.id;
        v_reverted_manual := v_reverted_manual + 1;
        v_warnings := v_warnings || jsonb_build_array(jsonb_build_object(
          'shift_date', v_d,
          'worker_id', v_manual_row.worker_id,
          'worker_name', v_manual_row.worker_name,
          'reason', 'El turno manual volvió a automático porque el trabajador causó baja'
        ));
      ELSE
        v_has_valid_manual := true;
        v_last_real := v_manual_row.assignment_id;
        v_last_any := v_manual_row.assignment_id;
      END IF;
    END LOOP;

    IF v_has_valid_manual THEN
      -- Nunca inventar un AUTO encima de un día ya cubierto manualmente
      v_d := v_d + 1;
      CONTINUE;
    END IF;

    -- 3. Trabajadores activos hoy (ordenados por plaza)
    SELECT
      COALESCE(array_agg(t.id ORDER BY t.plaza_number ASC, t.first_shift_date ASC, t.id ASC), ARRAY[]::uuid[]),
      COALESCE(array_agg(t.worker_id ORDER BY t.plaza_number ASC, t.first_shift_date ASC, t.id ASC), ARRAY[]::uuid[]),
      COALESCE(array_agg(t.first_shift_date ORDER BY t.plaza_number ASC, t.first_shift_date ASC, t.id ASC), ARRAY[]::date[]),
      COALESCE(array_agg(t.first_shift_time ORDER BY t.plaza_number ASC, t.first_shift_date ASC, t.id ASC), ARRAY[]::time without time zone[])
    INTO v_act_ids, v_act_workers, v_act_firsts, v_act_first_times
    FROM (
      SELECT wpa.id, wpa.worker_id, wpa.plaza_number, wpa.first_shift_date, wpa.first_shift_time
      FROM public.worker_position_assignments wpa
      WHERE wpa.position_id = p_position_id
        AND wpa.first_shift_date IS NOT NULL
        AND wpa.plaza_number IS NOT NULL
        AND wpa.first_shift_date <= v_d
        AND (wpa.end_date IS NULL OR wpa.end_date >= v_d)
    ) t;

    v_act_count := COALESCE(array_length(v_act_ids, 1), 0);
    v_present_ids := ARRAY[]::uuid[];
    v_avail_ids := ARRAY[]::uuid[];

    FOR v_k IN 1..v_act_count LOOP
      IF NOT public.is_worker_absent_for_shift(v_act_workers[v_k], v_d, v_cross, v_act_ids[v_k]) THEN
        v_present_ids := array_append(v_present_ids, v_act_ids[v_k]);
        IF v_act_ids[v_k] IS DISTINCT FROM v_last_real THEN
          v_avail_ids := array_append(v_avail_ids, v_act_ids[v_k]);
        END IF;
      END IF;
    END LOOP;

    v_present_count := COALESCE(array_length(v_present_ids, 1), 0);
    v_avail_count := COALESCE(array_length(v_avail_ids, 1), 0);
    v_base_today := NULLIF(v_base_map->>v_d::text, '')::uuid;
    v_base_next := NULLIF(v_base_map->>(v_d + 1)::text, '')::uuid;
    v_real_chosen := NULL;

    IF v_avail_count > 0 THEN
      -- (a) Primer turno del trabajador (si disponible)
      v_first_today_idx := NULL;
      FOR v_k IN 1..v_act_count LOOP
        IF v_act_firsts[v_k] = v_d AND v_act_ids[v_k] = ANY(v_avail_ids) THEN
          v_first_today_idx := v_k;
          EXIT;
        END IF;
      END LOOP;

      IF v_first_today_idx IS NOT NULL THEN
        v_real_chosen := v_act_ids[v_first_today_idx];
      -- (f) Nadie ausente hoy y el trabajador base no trabajó ayer -> vuelve al orden base exacto
      ELSIF v_present_count = v_act_count
        AND v_base_today IS NOT NULL
        AND v_base_today = ANY(v_avail_ids)
      THEN
        v_real_chosen := v_base_today;
      -- (g/h) Durante ausencias (o si base trabajó ayer): siguiente disponible en orden de plaza
      --       tras quien hizo el último turno (reparte equitativamente las horas de ausencia).
      ELSE
        v_start_idx := 1;
        IF v_last_any IS NOT NULL THEN
          v_idx := array_position(v_act_ids, v_last_any);
          IF v_idx IS NOT NULL THEN
            v_start_idx := (v_idx % v_act_count) + 1;
          END IF;
        END IF;

        v_non_next_cand := NULL;
        FOR v_k IN 0..(v_act_count - 1) LOOP
          v_idx := ((v_start_idx - 1 + v_k) % v_act_count) + 1;
          v_cand := v_act_ids[v_idx];
          IF v_cand = ANY(v_avail_ids) THEN
            IF v_real_chosen IS NULL THEN
              v_real_chosen := v_cand;
            END IF;
            IF v_cand IS DISTINCT FROM v_base_next AND v_non_next_cand IS NULL THEN
              v_non_next_cand := v_cand;
            END IF;
          END IF;
        END LOOP;

        -- Si todos están presentes y base trabajó ayer, preferir a alguien distinto al base de mañana
        IF v_present_count = v_act_count
          AND v_base_today IS NOT NULL
          AND v_base_today = v_last_real
          AND v_non_next_cand IS NOT NULL
        THEN
          v_real_chosen := v_non_next_cand;
        END IF;
      END IF;
    END IF;

    IF v_real_chosen IS NULL THEN
      -- «Sin cubrir»: borrar cualquier turno AUTO no bloqueado de este día
      DELETE FROM public.position_shifts
      WHERE position_id = p_position_id
        AND shift_date = v_d
        AND source = 'AUTO';
      IF FOUND THEN
        v_deleted := v_deleted + 1;
      END IF;
      v_last_real := NULL;
      v_d := v_d + 1;
      CONTINUE;
    END IF;

    v_idx := array_position(v_act_ids, v_real_chosen);
    v_chosen_worker := v_act_workers[v_idx];
    v_chosen_first_date := v_act_firsts[v_idx];
    v_chosen_first_time := v_act_first_times[v_idx];
    v_override_start := CASE WHEN v_chosen_first_date = v_d THEN v_chosen_first_time ELSE NULL END;

    SELECT rb.start_at, rb.end_at
    INTO v_start_at, v_end_at
    FROM public.rotation_shift_bounds_for_day(p_position_id, v_d, v_ver, v_override_start) rb;

    -- Comprobar si el turno destino caería en un mes cerrado
    IF public.is_rotation_shift_locked(p_position_id, v_start_at, v_end_at) THEN
      v_last_real := v_real_chosen;
      v_last_any := v_real_chosen;
      v_d := v_d + 1;
      CONTINUE;
    END IF;

    -- Si ya existe exactamente el mismo turno AUTO en ese día, no reescribir
    IF EXISTS (
      SELECT 1
      FROM public.position_shifts ps
      WHERE ps.position_id = p_position_id
        AND ps.shift_date = v_d
        AND ps.source = 'AUTO'
        AND ps.assignment_id = v_real_chosen
        AND ps.worker_id = v_chosen_worker
        AND ps.start_at = v_start_at
        AND ps.end_at = v_end_at
    ) AND (
      SELECT count(*) FROM public.position_shifts ps
      WHERE ps.position_id = p_position_id AND ps.shift_date = v_d AND ps.source = 'AUTO'
    ) = 1 THEN
      v_last_real := v_real_chosen;
      v_last_any := v_real_chosen;
      v_d := v_d + 1;
      CONTINUE;
    END IF;

    -- Reemplazar AUTO previo del día (y limpiar AUTO futuro aún no regenerado si
    -- este turno se alarga al cambiar de horario, ej. 07:00 -> 08:00)
    DELETE FROM public.position_shifts
    WHERE position_id = p_position_id
      AND shift_date = v_d
      AND source = 'AUTO';

    IF FOUND THEN
      v_updated := v_updated + 1;
    ELSE
      v_created := v_created + 1;
    END IF;

    DELETE FROM public.position_shifts ps
    WHERE ps.position_id = p_position_id
      AND ps.shift_date > v_d
      AND ps.shift_date <= p_to
      AND ps.source = 'AUTO'
      AND ps.start_at < v_end_at
      AND ps.end_at > v_start_at
      AND NOT public.is_rotation_shift_locked(p_position_id, ps.start_at, ps.end_at);

    INSERT INTO public.position_shifts (
      company_client_id,
      organization_entity_id,
      position_id,
      assignment_id,
      worker_id,
      shift_date,
      start_at,
      end_at,
      source
    ) VALUES (
      v_company_id,
      v_pos.organization_entity_id,
      p_position_id,
      v_real_chosen,
      v_chosen_worker,
      v_d,
      v_start_at,
      v_end_at,
      'AUTO'
    );

    v_last_real := v_real_chosen;
    v_last_any := v_real_chosen;
    v_d := v_d + 1;
  END LOOP;

  IF v_created > 0 OR v_updated > 0 OR v_deleted > 0 OR v_reverted_manual > 0 THEN
    PERFORM public.write_rotation_audit_event(
      v_pos.organization_entity_id,
      v_company_id,
      'recalculate_position_shifts',
      p_position_id::text,
      format(
        'Recálculo de turnos en %s (%s a %s): %s creados, %s actualizados, %s eliminados, %s manuales revertidos',
        v_pos.name,
        to_char(v_eff_from, 'DD/MM/YYYY'),
        to_char(p_to, 'DD/MM/YYYY'),
        v_created, v_updated, v_deleted, v_reverted_manual
      ),
      NULL,
      jsonb_build_object(
        'from', v_eff_from,
        'to', p_to,
        'created', v_created,
        'updated', v_updated,
        'deleted', v_deleted,
        'reverted_manual', v_reverted_manual,
        'warnings', v_warnings,
        'reason', p_actor_reason
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'generated', v_created,
    'updated', v_updated,
    'deleted', v_deleted,
    'reverted_manual', v_reverted_manual,
    'warnings', v_warnings,
    'from', v_eff_from,
    'to', p_to
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.generate_position_shifts(uuid, date, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_position_shifts(uuid, date, date, text) TO service_role;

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

  RETURN public.generate_position_shifts(p_position_id, v_from, v_to, p_actor_reason);
END;
$function$;

REVOKE ALL ON FUNCTION public.recalculate_position_shifts_from(uuid, date, text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recalculate_position_shifts_from(uuid, date, text, date) TO service_role;

-- =============================================================================
-- B6. Conteo de horas exacto del mes (división por medianoche del día 1)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.compute_position_month_hours(
  p_position_id uuid,
  p_year integer,
  p_month integer
)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_month_start_date date;
  v_month_end_date date;
  v_month_start_ts timestamp without time zone;
  v_month_end_ts timestamp without time zone;
  v_entity_id uuid;
  v_d date;
  v_ver public.position_rotation_versions%ROWTYPE;
  v_tp integer;
  v_theo_asg jsonb := '{}'::jsonb;
  v_theo_asg_shifts jsonb := '{}'::jsonb;
  v_theo_asg_hol jsonb := '{}'::jsonb;
  v_theo_vac jsonb := '{}'::jsonb;
  v_theo_vac_shifts jsonb := '{}'::jsonb;
  v_theo_vac_hol jsonb := '{}'::jsonb;
  v_real_asg jsonb := '{}'::jsonb;
  v_real_asg_hol jsonb := '{}'::jsonb;
  v_plazas_seen integer[] := ARRAY[]::integer[];
  v_plaza_asg record;
  v_start_at timestamp without time zone;
  v_end_at timestamp without time zone;
  v_ov_start timestamp without time zone;
  v_ov_end timestamp without time zone;
  v_hrs numeric;
  v_hol_hrs numeric;
  v_cur numeric;
  v_cnt integer;
  v_shift record;
  v_hol_d date;
  v_h_start timestamp without time zone;
  v_h_end timestamp without time zone;
  v_plazas jsonb := '[]'::jsonb;
  v_asg_row record;
  v_p integer;
  v_th numeric;
  v_th_hol numeric;
  v_th_shifts integer;
  v_rh numeric;
  v_rh_hol numeric;
  v_key text;
  v_holidays date[] := ARRAY[]::date[];
BEGIN
  v_month_start_date := make_date(p_year, p_month, 1);
  v_month_end_date := (v_month_start_date + interval '1 month' - interval '1 day')::date;
  v_month_start_ts := v_month_start_date::timestamp;
  v_month_end_ts := (v_month_end_date + 1)::timestamp;

  SELECT organization_entity_id INTO v_entity_id
  FROM public.organization_positions
  WHERE id = p_position_id;

  IF v_entity_id IS NOT NULL AND to_regclass('public.entity_annual_holidays') IS NOT NULL THEN
    SELECT COALESCE(array_agg(h.holiday_date), ARRAY[]::date[])
    INTO v_holidays
    FROM public.entity_annual_holidays h
    WHERE h.organization_entity_id = v_entity_id
      AND h.holiday_date BETWEEN v_month_start_date AND v_month_end_date;
  END IF;

  -- Horas teóricas día a día (desde el último día del mes anterior).
  -- Punto 4: get_rotation_version_on devuelve NULL antes del inicio de la rotación.
  -- Punto 3: contabiliza por asignación y aparte los días VACANTES de cada plaza.
  v_d := v_month_start_date - 1;
  WHILE v_d <= v_month_end_date LOOP
    v_ver := public.get_rotation_version_on(p_position_id, v_d);
    IF v_ver.id IS NOT NULL THEN
      v_tp := public.compute_theoretical_plaza(p_position_id, v_d);
      IF v_tp IS NOT NULL THEN
        IF NOT (v_tp = ANY(v_plazas_seen)) THEN
          v_plazas_seen := array_append(v_plazas_seen, v_tp);
        END IF;

        SELECT wpa.id, wpa.worker_id, wpa.first_shift_date, wpa.first_shift_time, wpa.end_date
        INTO v_plaza_asg
        FROM public.worker_position_assignments wpa
        WHERE wpa.position_id = p_position_id
          AND wpa.plaza_number = v_tp
          AND wpa.first_shift_date IS NOT NULL
          AND wpa.first_shift_date <= v_d
          AND (wpa.end_date IS NULL OR wpa.end_date >= v_d)
        ORDER BY wpa.first_shift_date DESC
        LIMIT 1;

        IF FOUND THEN
          SELECT rb.start_at, rb.end_at INTO v_start_at, v_end_at
          FROM public.rotation_shift_bounds_for_day(
            p_position_id,
            v_d,
            v_ver,
            CASE WHEN v_plaza_asg.first_shift_date = v_d THEN v_plaza_asg.first_shift_time ELSE NULL END
          ) rb;
          v_key := v_plaza_asg.id::text;
        ELSIF EXISTS (
          -- Solo omitir si la plaza NUNCA tuvo ocupante antes (alta futura inicial, como P9).
          -- Si hubo un ocupante previo que ya salió (ej. W1 hasta 09/01, W5 desde 16/01), es VACANTE.
          SELECT 1
          FROM public.worker_position_assignments wpa
          WHERE wpa.position_id = p_position_id
            AND wpa.plaza_number = v_tp
            AND wpa.first_shift_date IS NOT NULL
            AND wpa.first_shift_date > v_d
            AND wpa.first_shift_date <= v_month_end_date
            AND (wpa.end_date IS NULL OR wpa.end_date >= v_d)
        ) AND NOT EXISTS (
          SELECT 1
          FROM public.worker_position_assignments wpa_prev
          WHERE wpa_prev.position_id = p_position_id
            AND wpa_prev.plaza_number = v_tp
            AND wpa_prev.first_shift_date IS NOT NULL
            AND wpa_prev.first_shift_date < v_d
            AND wpa_prev.end_date < v_d
        ) THEN
          v_start_at := NULL;
          v_end_at := NULL;
          v_key := NULL;
        ELSE
          SELECT rb.start_at, rb.end_at INTO v_start_at, v_end_at
          FROM public.rotation_shift_bounds_for_day(p_position_id, v_d, v_ver, NULL) rb;
          v_key := '__VACANT__:' || v_tp::text;
        END IF;

        IF v_start_at IS NOT NULL AND v_end_at IS NOT NULL THEN
          v_ov_start := GREATEST(v_start_at, v_month_start_ts);
          v_ov_end := LEAST(v_end_at, v_month_end_ts);
          IF v_ov_end > v_ov_start THEN
            v_hrs := extract(epoch FROM (v_ov_end - v_ov_start)) / 3600.0;
            v_hol_hrs := 0;
            IF array_length(v_holidays, 1) IS NOT NULL THEN
              FOREACH v_hol_d IN ARRAY v_holidays LOOP
                v_h_start := GREATEST(v_ov_start, v_hol_d::timestamp);
                v_h_end := LEAST(v_ov_end, (v_hol_d + 1)::timestamp);
                IF v_h_end > v_h_start THEN
                  v_hol_hrs := v_hol_hrs + extract(epoch FROM (v_h_end - v_h_start)) / 3600.0;
                END IF;
              END LOOP;
            END IF;

            IF v_key LIKE '__VACANT__:%' THEN
              v_cur := COALESCE((v_theo_vac->>v_tp::text)::numeric, 0);
              v_theo_vac := jsonb_set(v_theo_vac, ARRAY[v_tp::text], to_jsonb(round(v_cur + v_hrs, 2)));
              v_cur := COALESCE((v_theo_vac_hol->>v_tp::text)::numeric, 0);
              v_theo_vac_hol := jsonb_set(v_theo_vac_hol, ARRAY[v_tp::text], to_jsonb(round(v_cur + v_hol_hrs, 2)));
              v_cnt := COALESCE((v_theo_vac_shifts->>v_tp::text)::integer, 0);
              v_theo_vac_shifts := jsonb_set(v_theo_vac_shifts, ARRAY[v_tp::text], to_jsonb(v_cnt + 1));
            ELSE
              v_cur := COALESCE((v_theo_asg->>v_key)::numeric, 0);
              v_theo_asg := jsonb_set(v_theo_asg, ARRAY[v_key], to_jsonb(round(v_cur + v_hrs, 2)));
              v_cur := COALESCE((v_theo_asg_hol->>v_key)::numeric, 0);
              v_theo_asg_hol := jsonb_set(v_theo_asg_hol, ARRAY[v_key], to_jsonb(round(v_cur + v_hol_hrs, 2)));
              v_cnt := COALESCE((v_theo_asg_shifts->>v_key)::integer, 0);
              v_theo_asg_shifts := jsonb_set(v_theo_asg_shifts, ARRAY[v_key], to_jsonb(v_cnt + 1));
            END IF;
          END IF;
        END IF;
      END IF;
    END IF;
    v_d := v_d + 1;
  END LOOP;

  -- Sumar horas reales (y horas reales en feriado) de todos los turnos que caen en el mes
  FOR v_shift IN
    SELECT ps.assignment_id, ps.worker_id, ps.start_at, ps.end_at, wpa.plaza_number
    FROM public.position_shifts ps
    JOIN public.worker_position_assignments wpa ON wpa.id = ps.assignment_id
    WHERE ps.position_id = p_position_id
      AND ps.start_at < v_month_end_ts
      AND ps.end_at > v_month_start_ts
  LOOP
    IF v_shift.plaza_number IS NOT NULL AND NOT (v_shift.plaza_number = ANY(v_plazas_seen)) THEN
      v_plazas_seen := array_append(v_plazas_seen, v_shift.plaza_number);
    END IF;

    v_ov_start := GREATEST(v_shift.start_at, v_month_start_ts);
    v_ov_end := LEAST(v_shift.end_at, v_month_end_ts);
    IF v_ov_end > v_ov_start THEN
      v_hrs := extract(epoch FROM (v_ov_end - v_ov_start)) / 3600.0;
      v_hol_hrs := 0;
      IF array_length(v_holidays, 1) IS NOT NULL THEN
        FOREACH v_hol_d IN ARRAY v_holidays LOOP
          v_h_start := GREATEST(v_ov_start, v_hol_d::timestamp);
          v_h_end := LEAST(v_ov_end, (v_hol_d + 1)::timestamp);
          IF v_h_end > v_h_start THEN
            v_hol_hrs := v_hol_hrs + extract(epoch FROM (v_h_end - v_h_start)) / 3600.0;
          END IF;
        END LOOP;
      END IF;

      v_key := v_shift.assignment_id::text;
      v_cur := COALESCE((v_real_asg->>v_key)::numeric, 0);
      v_real_asg := jsonb_set(v_real_asg, ARRAY[v_key], to_jsonb(round(v_cur + v_hrs, 2)));
      v_cur := COALESCE((v_real_asg_hol->>v_key)::numeric, 0);
      v_real_asg_hol := jsonb_set(v_real_asg_hol, ARRAY[v_key], to_jsonb(round(v_cur + v_hol_hrs, 2)));
    END IF;
  END LOOP;

  -- Ordenar plazas ascendentemente; devolver una fila por asignación y una fila VACANTE si tuvo horas vacantes.
  FOR v_p IN SELECT unnest(v_plazas_seen) AS p_num ORDER BY p_num ASC LOOP
    FOR v_asg_row IN
      SELECT wpa.id AS assignment_id,
             wpa.worker_id,
             concat_ws(' ', w.first_name, w.first_surname, w.second_surname) AS worker_name,
             wpa.first_shift_date,
             wpa.end_date
      FROM public.worker_position_assignments wpa
      JOIN public.workers w ON w.id = wpa.worker_id
      WHERE wpa.position_id = p_position_id
        AND wpa.plaza_number = v_p
        AND (
          (v_theo_asg ? wpa.id::text)
          OR (v_real_asg ? wpa.id::text)
          OR (
            wpa.first_shift_date IS NOT NULL
            AND wpa.first_shift_date <= v_month_end_date
            AND (wpa.end_date IS NULL OR wpa.end_date >= v_month_start_date)
          )
        )
      ORDER BY wpa.first_shift_date ASC NULLS LAST, wpa.id ASC
    LOOP
      v_key := v_asg_row.assignment_id::text;
      v_th := round(COALESCE((v_theo_asg->>v_key)::numeric, 0), 2);
      v_th_hol := round(COALESCE((v_theo_asg_hol->>v_key)::numeric, 0), 2);
      v_th_shifts := COALESCE((v_theo_asg_shifts->>v_key)::integer, 0);
      v_rh := round(COALESCE((v_real_asg->>v_key)::numeric, 0), 2);
      v_rh_hol := round(COALESCE((v_real_asg_hol->>v_key)::numeric, 0), 2);

      v_plazas := v_plazas || jsonb_build_array(jsonb_build_object(
        'plaza_number', v_p,
        'assignment_id', v_asg_row.assignment_id,
        'worker_id', v_asg_row.worker_id,
        'worker_name', v_asg_row.worker_name,
        'is_vacant', false,
        'theoretical_shifts', v_th_shifts,
        'horas_teoricas', v_th,
        'horas_teoricas_feriado', v_th_hol,
        'horas_reales', v_rh,
        'horas_reales_feriado', v_rh_hol,
        'exceso', round(GREATEST(0, (v_rh - v_rh_hol) - (v_th - v_th_hol)), 2),
        'diferencia', round((v_rh - v_rh_hol) - (v_th - v_th_hol), 2)
      ));
    END LOOP;

    v_th := round(COALESCE((v_theo_vac->>v_p::text)::numeric, 0), 2);
    v_th_hol := round(COALESCE((v_theo_vac_hol->>v_p::text)::numeric, 0), 2);
    v_th_shifts := COALESCE((v_theo_vac_shifts->>v_p::text)::integer, 0);
    IF v_th > 0 THEN
      v_plazas := v_plazas || jsonb_build_array(jsonb_build_object(
        'plaza_number', v_p,
        'assignment_id', NULL,
        'worker_id', NULL,
        'worker_name', NULL,
        'is_vacant', true,
        'theoretical_shifts', v_th_shifts,
        'horas_teoricas', v_th,
        'horas_teoricas_feriado', v_th_hol,
        'horas_reales', 0,
        'horas_reales_feriado', 0,
        'exceso', 0,
        'diferencia', round(-(v_th - v_th_hol), 2)
      ));
    END IF;
  END LOOP;

  RETURN v_plazas;
END;
$function$;

REVOKE ALL ON FUNCTION public.compute_position_month_hours(uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_position_month_hours(uuid, integer, integer) TO service_role;

-- =============================================================================
-- B4. Triggers de recálculo automático en la misma transacción (sin pg_cron)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.trg_recalc_shifts_on_rotation_version()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos_id uuid;
  v_from date;
BEGIN
  IF COALESCE(current_setting('app.skip_rotation_recalc', true), 'false') = 'true' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_pos_id := OLD.position_id;
    v_from := OLD.effective_from;
  ELSIF TG_OP = 'INSERT' THEN
    v_pos_id := NEW.position_id;
    v_from := NEW.effective_from;
  ELSE
    v_pos_id := NEW.position_id;
    v_from := LEAST(
      OLD.effective_from,
      NEW.effective_from,
      COALESCE(OLD.effective_to + 1, NEW.effective_from),
      COALESCE(NEW.effective_to + 1, NEW.effective_from)
    );
  END IF;

  -- Punto 5: incluir el día anterior (v_from - 1) para ajustar la hora de fin del último turno del horario previo.
  PERFORM public.recalculate_position_shifts_from(v_pos_id, v_from - 1, 'rotation_version_change');
  RETURN COALESCE(NEW, OLD);
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_recalc_shifts_on_rotation_version() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trg_recalc_shifts_on_rotation_version() TO service_role;

DROP TRIGGER IF EXISTS trg_position_rotation_versions_recalc_shifts ON public.position_rotation_versions;
CREATE TRIGGER trg_position_rotation_versions_recalc_shifts
  AFTER INSERT OR UPDATE OR DELETE ON public.position_rotation_versions
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_recalc_shifts_on_rotation_version();

CREATE OR REPLACE FUNCTION public.trg_recalc_shifts_on_assignment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_from date;
  v_old_mode text;
  v_new_mode text;
BEGIN
  IF COALESCE(current_setting('app.skip_rotation_recalc', true), 'false') = 'true' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    SELECT schedule_mode INTO v_old_mode FROM public.organization_positions WHERE id = OLD.position_id;
    IF COALESCE(v_old_mode, 'REGULAR') = 'ROTATIVO' THEN
      PERFORM public.recalculate_position_shifts_from(
        OLD.position_id,
        COALESCE(OLD.first_shift_date, OLD.start_date),
        'assignment_deleted'
      );
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT schedule_mode INTO v_new_mode FROM public.organization_positions WHERE id = NEW.position_id;
    IF COALESCE(v_new_mode, 'REGULAR') = 'ROTATIVO' AND NEW.first_shift_date IS NOT NULL THEN
      PERFORM public.recalculate_position_shifts_from(
        NEW.position_id,
        NEW.first_shift_date,
        'assignment_created'
      );
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE: cubrir cambios de puesto, plaza, primer turno o baja
  IF OLD.position_id IS DISTINCT FROM NEW.position_id THEN
    SELECT schedule_mode INTO v_old_mode FROM public.organization_positions WHERE id = OLD.position_id;
    IF COALESCE(v_old_mode, 'REGULAR') = 'ROTATIVO' THEN
      PERFORM public.recalculate_position_shifts_from(
        OLD.position_id,
        COALESCE(OLD.first_shift_date, OLD.start_date),
        'assignment_moved_out'
      );
    END IF;
  END IF;

  IF OLD.position_id IS DISTINCT FROM NEW.position_id
     OR OLD.plaza_number IS DISTINCT FROM NEW.plaza_number
     OR OLD.first_shift_date IS DISTINCT FROM NEW.first_shift_date
     OR OLD.first_shift_time IS DISTINCT FROM NEW.first_shift_time
     OR OLD.start_date IS DISTINCT FROM NEW.start_date
     OR OLD.end_date IS DISTINCT FROM NEW.end_date
     OR OLD.is_current IS DISTINCT FROM NEW.is_current
  THEN
    SELECT schedule_mode INTO v_new_mode FROM public.organization_positions WHERE id = NEW.position_id;
    IF COALESCE(v_new_mode, 'REGULAR') = 'ROTATIVO' THEN
      IF OLD.plaza_number IS DISTINCT FROM NEW.plaza_number
         OR OLD.first_shift_date IS DISTINCT FROM NEW.first_shift_date
         OR OLD.first_shift_time IS DISTINCT FROM NEW.first_shift_time
         OR OLD.position_id IS DISTINCT FROM NEW.position_id
         OR OLD.start_date IS DISTINCT FROM NEW.start_date
      THEN
        v_from := LEAST(
          COALESCE(OLD.first_shift_date, NEW.first_shift_date, OLD.start_date, NEW.start_date),
          COALESCE(NEW.first_shift_date, OLD.first_shift_date, NEW.start_date, OLD.start_date)
        );
      ELSE
        v_from := LEAST(
          COALESCE(OLD.end_date, NEW.end_date, public.cuba_current_date()),
          COALESCE(NEW.end_date, OLD.end_date, public.cuba_current_date())
        );
      END IF;
      PERFORM public.recalculate_position_shifts_from(NEW.position_id, v_from, 'assignment_updated');
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_recalc_shifts_on_assignment() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trg_recalc_shifts_on_assignment() TO service_role;

DROP TRIGGER IF EXISTS trg_worker_assignments_recalc_shifts ON public.worker_position_assignments;
CREATE TRIGGER trg_worker_assignments_recalc_shifts
  AFTER INSERT OR UPDATE OF position_id, start_date, end_date, is_current, plaza_number, first_shift_date, first_shift_time
  OR DELETE ON public.worker_position_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_recalc_shifts_on_assignment();

CREATE OR REPLACE FUNCTION public.trg_recalc_shifts_on_vacation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_worker_id uuid;
  v_asg_id uuid;
  v_from date;
  v_pos record;
BEGIN
  IF COALESCE(current_setting('app.skip_rotation_recalc', true), 'false') = 'true' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_worker_id := OLD.worker_id;
    v_asg_id := OLD.assignment_id;
    v_from := OLD.start_date - 1;
  ELSIF TG_OP = 'INSERT' THEN
    v_worker_id := NEW.worker_id;
    v_asg_id := NEW.assignment_id;
    v_from := NEW.start_date - 1;
  ELSE
    v_worker_id := NEW.worker_id;
    v_asg_id := COALESCE(NEW.assignment_id, OLD.assignment_id);
    v_from := LEAST(OLD.start_date, NEW.start_date) - 1;
  END IF;

  -- Punto 6: solo afectar puestos ROTATIVO de esa asignación (o todos si la vacación no tiene assignment_id).
  FOR v_pos IN
    SELECT DISTINCT wpa.position_id
    FROM public.worker_position_assignments wpa
    JOIN public.organization_positions op ON op.id = wpa.position_id
    WHERE wpa.worker_id = v_worker_id
      AND COALESCE(op.schedule_mode, 'REGULAR') = 'ROTATIVO'
      AND (v_asg_id IS NULL OR wpa.id = v_asg_id)
  LOOP
    PERFORM public.recalculate_position_shifts_from(
      v_pos.position_id,
      v_from,
      CASE TG_OP WHEN 'DELETE' THEN 'vacation_deleted' WHEN 'INSERT' THEN 'vacation_created' ELSE 'vacation_updated' END
    );
  END LOOP;

  RETURN COALESCE(NEW, OLD);
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_recalc_shifts_on_vacation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trg_recalc_shifts_on_vacation() TO service_role;

DROP TRIGGER IF EXISTS trg_worker_vacations_recalc_shifts ON public.worker_vacations;
CREATE TRIGGER trg_worker_vacations_recalc_shifts
  AFTER INSERT OR UPDATE OF start_date, end_date, status, worker_id, assignment_id OR DELETE ON public.worker_vacations
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_recalc_shifts_on_vacation();

CREATE OR REPLACE FUNCTION public.trg_recalc_shifts_on_medical_certificate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_worker_id uuid;
  v_from date;
  v_pos record;
BEGIN
  IF COALESCE(current_setting('app.skip_rotation_recalc', true), 'false') = 'true' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Punto 2: los certificados no quitan la víspera, empiezan en start_date.
  IF TG_OP = 'DELETE' THEN
    v_worker_id := OLD.worker_id;
    v_from := OLD.start_date;
  ELSIF TG_OP = 'INSERT' THEN
    v_worker_id := NEW.worker_id;
    v_from := NEW.start_date;
  ELSE
    v_worker_id := NEW.worker_id;
    v_from := LEAST(OLD.start_date, NEW.start_date);
  END IF;

  FOR v_pos IN
    SELECT DISTINCT wpa.position_id
    FROM public.worker_position_assignments wpa
    JOIN public.organization_positions op ON op.id = wpa.position_id
    WHERE wpa.worker_id = v_worker_id
      AND COALESCE(op.schedule_mode, 'REGULAR') = 'ROTATIVO'
  LOOP
    PERFORM public.recalculate_position_shifts_from(
      v_pos.position_id,
      v_from,
      CASE TG_OP WHEN 'DELETE' THEN 'medical_certificate_deleted' WHEN 'INSERT' THEN 'medical_certificate_created' ELSE 'medical_certificate_updated' END
    );
  END LOOP;

  RETURN COALESCE(NEW, OLD);
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_recalc_shifts_on_medical_certificate() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trg_recalc_shifts_on_medical_certificate() TO service_role;

DROP TRIGGER IF EXISTS trg_worker_medical_certificates_recalc_shifts ON public.worker_medical_certificates;
CREATE TRIGGER trg_worker_medical_certificates_recalc_shifts
  AFTER INSERT OR UPDATE OF start_date, return_date, worker_id OR DELETE ON public.worker_medical_certificates
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_recalc_shifts_on_medical_certificate();

-- =============================================================================
-- B4. Vacaciones: register_worker_vacation devuelve resumen de impacto rotativo
-- =============================================================================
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
AS $function$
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
  -- Resumen de impacto en rotación
  v_rot_pos record;
  v_recalc_res jsonb;
  v_pre_shift record;
  v_after_worker_id uuid;
  v_after_worker_name text;
  v_after_found boolean;
  v_affected_shifts jsonb;
  v_pre_shifts jsonb;
  v_pre_item jsonb;
  v_return_date date;
  v_rotation_impact jsonb := '[]'::jsonb;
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
      RETURN jsonb_build_object('status','exists','vacation_id',v_existing.id,'charged_days',v_existing.charged_days,'rotation_impact','[]'::jsonb);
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

  -- Punto 6: capturar/recalcular solo puestos ROTATIVO del contrato afectado (o todos si v_assignment es NULL).
  FOR v_rot_pos IN
    SELECT DISTINCT op.id AS position_id, op.name AS position_name
    FROM public.worker_position_assignments wpa
    JOIN public.organization_positions op ON op.id = wpa.position_id
    WHERE wpa.worker_id = p_worker_id
      AND COALESCE(op.schedule_mode, 'REGULAR') = 'ROTATIVO'
      AND (v_assignment IS NULL OR wpa.id = v_assignment)
  LOOP
    PERFORM public.recalculate_position_shifts_from(
      v_rot_pos.position_id,
      NULL,
      'vacation_precheck',
      (p_end_date + 31)
    );
  END LOOP;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'position_id', ps.position_id,
    'shift_date', ps.shift_date,
    'start_at', to_char(ps.start_at, 'YYYY-MM-DD"T"HH24:MI'),
    'end_at', to_char(ps.end_at, 'YYYY-MM-DD"T"HH24:MI'),
    'source', ps.source
  ) ORDER BY ps.shift_date, ps.start_at), '[]'::jsonb)
  INTO v_pre_shifts
  FROM public.position_shifts ps
  JOIN public.organization_positions op ON op.id = ps.position_id
  WHERE ps.worker_id = p_worker_id
    AND (v_assignment IS NULL OR ps.assignment_id = v_assignment)
    AND COALESCE(op.schedule_mode, 'REGULAR') = 'ROTATIVO'
    AND ps.shift_date BETWEEN (p_start_date - 1) AND p_end_date;

  PERFORM set_config('app.skip_rotation_recalc', 'true', true);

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

  PERFORM set_config('app.skip_rotation_recalc', 'false', true);

  -- Recalcular cada puesto ROTATIVO afectado y construir el resumen para RRHH
  FOR v_rot_pos IN
    SELECT DISTINCT op.id AS position_id, op.name AS position_name
    FROM public.worker_position_assignments wpa
    JOIN public.organization_positions op ON op.id = wpa.position_id
    WHERE wpa.worker_id = p_worker_id
      AND COALESCE(op.schedule_mode, 'REGULAR') = 'ROTATIVO'
      AND (v_assignment IS NULL OR wpa.id = v_assignment)
  LOOP
    v_recalc_res := public.recalculate_position_shifts_from(
      v_rot_pos.position_id,
      p_start_date - 1,
      'vacation_created',
      (p_end_date + 31)
    );

    v_affected_shifts := '[]'::jsonb;
    FOR v_pre_item IN
      SELECT elem FROM jsonb_array_elements(v_pre_shifts) AS elem
      WHERE (elem->>'position_id')::uuid = v_rot_pos.position_id
    LOOP
      v_after_worker_id := NULL;
      v_after_worker_name := NULL;
      SELECT ps.worker_id,
             concat_ws(' ', w.first_name, w.first_surname, w.second_surname) AS worker_name
      INTO v_after_worker_id, v_after_worker_name
      FROM public.position_shifts ps
      JOIN public.workers w ON w.id = ps.worker_id
      WHERE ps.position_id = v_rot_pos.position_id
        AND ps.shift_date = (v_pre_item->>'shift_date')::date
      ORDER BY ps.start_at ASC
      LIMIT 1;
      v_after_found := FOUND;

      v_affected_shifts := v_affected_shifts || jsonb_build_array(jsonb_build_object(
        'shift_date', v_pre_item->>'shift_date',
        'start_at', v_pre_item->>'start_at',
        'end_at', v_pre_item->>'end_at',
        'covered_by_worker_id', CASE WHEN v_after_found THEN v_after_worker_id ELSE NULL END,
        'covered_by_worker_name', CASE WHEN v_after_found THEN v_after_worker_name ELSE NULL END,
        'uncovered', NOT v_after_found,
        'was_manual_reverted', (v_pre_item->>'source' = 'MANUAL' AND (NOT v_after_found OR v_after_worker_id IS DISTINCT FROM p_worker_id))
      ));
    END LOOP;

    SELECT MIN(ps.shift_date) INTO v_return_date
    FROM public.position_shifts ps
    WHERE ps.position_id = v_rot_pos.position_id
      AND ps.worker_id = p_worker_id
      AND ps.shift_date > p_end_date;

    v_rotation_impact := v_rotation_impact || jsonb_build_array(jsonb_build_object(
      'position_id', v_rot_pos.position_id,
      'position_name', v_rot_pos.position_name,
      'affected_shifts', v_affected_shifts,
      'return_date', v_return_date,
      'warnings', COALESCE(v_recalc_res->'warnings', '[]'::jsonb)
    ));
  END LOOP;

  RETURN jsonb_build_object(
    'status', 'created',
    'vacation_id', v_id,
    'assignment_id', v_assignment,
    'natural_days', v_natural,
    'charged_days', v_charged,
    'balance', round(v_balance - v_charged, 4),
    'rotation_impact', v_rotation_impact
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.register_worker_vacation(uuid, date, date, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_worker_vacation(uuid, date, date, text, uuid, uuid) TO authenticated, service_role;

-- =============================================================================
-- B5. RPCs públicas del «Calendario de turnos»
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_position_rotation_calendar(
  p_position_id uuid,
  p_year integer,
  p_month integer
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos public.organization_positions%ROWTYPE;
  v_month_start date;
  v_month_end date;
  v_month_start_ts timestamp without time zone;
  v_month_end_ts timestamp without time zone;
  v_d date;
  v_tp integer;
  v_ver public.position_rotation_versions%ROWTYPE;
  v_tp_worker_id uuid;
  v_tp_worker_name text;
  v_day_shifts jsonb;
  v_days jsonb := '[]'::jsonb;
  v_plazas jsonb;
  v_workers jsonb;
  v_recalc jsonb;
  v_can_manage boolean;
  v_is_enabled boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  PERFORM public.assert_password_change_allowed();

  IF p_position_id IS NULL OR p_year IS NULL OR p_month IS NULL OR p_month < 1 OR p_month > 12 THEN
    RAISE EXCEPTION 'Parámetros de calendario inválidos';
  END IF;

  SELECT * INTO v_pos
  FROM public.organization_positions
  WHERE id = p_position_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Puesto no encontrado';
  END IF;

  IF NOT (
    public.can_access_entity(v_pos.organization_entity_id, 'staffing.view')
    OR public.can_access_entity(v_pos.organization_entity_id, 'staffing.manage')
  ) THEN
    RAISE EXCEPTION 'Permission denied: staffing.view is required in this entity';
  END IF;

  v_can_manage := public.can_access_entity(v_pos.organization_entity_id, 'staffing.manage');
  v_is_enabled := public.is_rotativo_schedule_enabled();

  v_month_start := make_date(p_year, p_month, 1);
  v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;
  v_month_start_ts := v_month_start::timestamp;
  v_month_end_ts := (v_month_end + 1)::timestamp;

  IF COALESCE(v_pos.schedule_mode, 'REGULAR') = 'ROTATIVO'
     AND EXISTS (SELECT 1 FROM public.position_rotation_versions rv WHERE rv.position_id = p_position_id)
  THEN
    -- Generar bajo demanda hasta cubrir el mes solicitado (y el horizonte estándar)
    v_recalc := public.recalculate_position_shifts_from(
      p_position_id,
      NULL,
      'calendar_open',
      v_month_end
    );
  ELSE
    v_recalc := jsonb_build_object('warnings', '[]'::jsonb);
  END IF;

  -- Construir días del mes (2 líneas: teórico vs real)
  v_d := v_month_start;
  WHILE v_d <= v_month_end LOOP
    v_ver := public.get_rotation_version_on(p_position_id, v_d);
    IF v_ver.id IS NOT NULL THEN
      v_tp := public.compute_theoretical_plaza(p_position_id, v_d);
    ELSE
      v_tp := NULL;
    END IF;

    v_tp_worker_id := NULL;
    v_tp_worker_name := NULL;
    IF v_tp IS NOT NULL THEN
      SELECT wpa.worker_id,
             concat_ws(' ', w.first_name, w.first_surname, w.second_surname)
      INTO v_tp_worker_id, v_tp_worker_name
      FROM public.worker_position_assignments wpa
      JOIN public.workers w ON w.id = wpa.worker_id
      WHERE wpa.position_id = p_position_id
        AND wpa.plaza_number = v_tp
        AND wpa.first_shift_date IS NOT NULL
        AND wpa.first_shift_date <= v_d
        AND (wpa.end_date IS NULL OR wpa.end_date >= v_d)
      ORDER BY wpa.first_shift_date DESC
      LIMIT 1;
    END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', ps.id,
      'assignment_id', ps.assignment_id,
      'worker_id', ps.worker_id,
      'worker_name', concat_ws(' ', w.first_name, w.first_surname, w.second_surname),
      'plaza_number', wpa.plaza_number,
      'start_at', to_char(ps.start_at, 'YYYY-MM-DD"T"HH24:MI'),
      'end_at', to_char(ps.end_at, 'YYYY-MM-DD"T"HH24:MI'),
      'source', ps.source,
      'notes', ps.notes,
      'is_locked', public.is_rotation_shift_locked(p_position_id, ps.start_at, ps.end_at),
      'hours_in_month', round(
        GREATEST(0, extract(epoch FROM (LEAST(ps.end_at, v_month_end_ts) - GREATEST(ps.start_at, v_month_start_ts))) / 3600.0)::numeric,
        2
      )
    ) ORDER BY ps.start_at ASC), '[]'::jsonb)
    INTO v_day_shifts
    FROM public.position_shifts ps
    JOIN public.worker_position_assignments wpa ON wpa.id = ps.assignment_id
    JOIN public.workers w ON w.id = ps.worker_id
    WHERE ps.position_id = p_position_id
      AND ps.shift_date = v_d;

    v_days := v_days || jsonb_build_array(jsonb_build_object(
      'date', v_d,
      'theoretical_plaza', v_tp,
      'theoretical_worker_id', v_tp_worker_id,
      'theoretical_worker_name', v_tp_worker_name,
      'theoretical_is_vacant', (v_tp IS NOT NULL AND v_tp_worker_id IS NULL),
      'shift_start_time', CASE WHEN v_ver.id IS NOT NULL THEN to_char(v_ver.shift_start_time, 'HH24:MI') ELSE NULL END,
      'shift_end_time', CASE WHEN v_ver.id IS NOT NULL THEN to_char(v_ver.shift_end_time, 'HH24:MI') ELSE NULL END,
      'shifts', v_day_shifts,
      'is_uncovered', (jsonb_array_length(v_day_shifts) = 0 AND v_ver.id IS NOT NULL)
    ));

    v_d := v_d + 1;
  END LOOP;

  v_plazas := public.compute_position_month_hours(p_position_id, p_year, p_month);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'assignment_id', wpa.id,
    'worker_id', wpa.worker_id,
    'worker_name', concat_ws(' ', w.first_name, w.first_surname, w.second_surname),
    'plaza_number', wpa.plaza_number,
    'first_shift_date', wpa.first_shift_date,
    'first_shift_time', CASE WHEN wpa.first_shift_time IS NOT NULL THEN to_char(wpa.first_shift_time, 'HH24:MI') ELSE NULL END,
    'end_date', wpa.end_date
  ) ORDER BY wpa.plaza_number ASC NULLS LAST, w.first_surname ASC, w.first_name ASC), '[]'::jsonb)
  INTO v_workers
  FROM public.worker_position_assignments wpa
  JOIN public.workers w ON w.id = wpa.worker_id
  WHERE wpa.position_id = p_position_id
    AND (wpa.end_date IS NULL OR wpa.end_date >= v_month_start)
    AND wpa.start_date <= v_month_end;

  RETURN jsonb_build_object(
    'position', jsonb_build_object(
      'id', v_pos.id,
      'name', v_pos.name,
      'schedule_mode', v_pos.schedule_mode,
      'authorized_quantity', v_pos.authorized_quantity,
      'shift_start_time', CASE WHEN v_pos.shift_start_time IS NOT NULL THEN to_char(v_pos.shift_start_time, 'HH24:MI') ELSE NULL END,
      'shift_end_time', CASE WHEN v_pos.shift_end_time IS NOT NULL THEN to_char(v_pos.shift_end_time, 'HH24:MI') ELSE NULL END
    ),
    'year', p_year,
    'month', p_month,
    'is_rotativo_enabled', v_is_enabled,
    'can_manage', v_can_manage,
    'days', v_days,
    'plazas', v_plazas,
    'workers', v_workers,
    'warnings', COALESCE(v_recalc->'warnings', '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_position_rotation_calendar(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_position_rotation_calendar(uuid, integer, integer) TO authenticated, service_role;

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

  RETURN jsonb_build_object('status', 'reverted', 'manual_deleted', v_deleted, 'recalc', v_recalc);
END;
$function$;

REVOKE ALL ON FUNCTION public.revert_position_shift_to_auto(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revert_position_shift_to_auto(uuid, date) TO authenticated, service_role;

COMMIT;
