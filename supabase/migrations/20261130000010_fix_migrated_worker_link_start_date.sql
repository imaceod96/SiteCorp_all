-- ============================================================================
-- Migración: Preservar fecha de incorporación al vincular trabajadores migrados
-- Resuelve:
-- 1. public.link_worker_to_position ahora usa la fecha de incorporación del
--    trabajador (employment_start_date / hire_date / período laboral activo)
--    cuando p_start_date es NULL, en lugar de cuba_current_date().
-- 2. Repara asignaciones iniciales de trabajadores migrados ya vinculados
--    cuya start_date quedó guardada con la fecha de vinculación en vez de su
--    fecha de incorporación.
-- 3. Amplía worker_prenomina_auto_refresh_trg a cambios de fechas e indicadores
--    y refresca las prenóminas en BORRADOR de entidades con trabajadores migrados.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.link_worker_to_position(
    p_worker_id uuid,
    p_position_id uuid,
    p_start_date date DEFAULT NULL::date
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
    v_period_hire_date date;
    v_incorporation_date date;
    v_start date;
BEGIN
    SELECT *
    INTO v_worker
    FROM public.workers
    WHERE id = p_worker_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Trabajador no encontrado';
    END IF;

    IF NOT public.can_access_entity(v_worker.organization_entity_id, 'workers.manage') THEN
        RAISE EXCEPTION 'No tiene permiso para gestionar trabajadores en esta entidad';
    END IF;

    IF v_worker.employment_status <> 'active' THEN
        RAISE EXCEPTION 'Solo se pueden vincular trabajadores activos';
    END IF;

    -- No inventar historial: solo se admite una vinculación inicial.
    IF EXISTS (
        SELECT 1
        FROM public.worker_position_assignments a
        WHERE a.worker_id = p_worker_id
          AND a.is_current = true
          AND a.start_date <= public.cuba_current_date()
          AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
    ) THEN
        RAISE EXCEPTION 'El trabajador ya tiene un puesto actual asignado';
    END IF;

    SELECT op.*
    INTO v_position
    FROM public.organization_positions op
    WHERE op.id = p_position_id
      AND op.organization_entity_id = v_worker.organization_entity_id
      AND op.is_active = true;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Puesto no encontrado, inactivo o de otra entidad';
    END IF;

    SELECT COUNT(*)
    INTO v_occ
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

    SELECT ep.hire_date
    INTO v_period_hire_date
    FROM public.worker_employment_periods ep
    WHERE ep.worker_id = p_worker_id
      AND ep.status = 'ACTIVE'
    ORDER BY ep.period_sequence DESC
    LIMIT 1;

    v_incorporation_date := COALESCE(
        v_period_hire_date,
        v_worker.hire_date,
        v_worker.employment_start_date
    );

    -- La vinculación parte de la fecha de incorporación del trabajador
    -- cuando no se pasa una fecha explícita de asignación.
    v_start := COALESCE(
        p_start_date,
        v_incorporation_date,
        public.cuba_current_date()
    );

    IF v_worker.hire_date IS NOT NULL AND v_start < v_worker.hire_date THEN
        v_start := v_worker.hire_date;
    ELSIF v_incorporation_date IS NOT NULL AND v_start < v_incorporation_date THEN
        v_start := v_incorporation_date;
    END IF;

    INSERT INTO public.worker_position_assignments (
        worker_id,
        position_id,
        start_date,
        end_date,
        is_current
    )
    VALUES (p_worker_id, v_position.id, v_start, NULL, true)
    RETURNING id INTO v_assignment_id;

    RETURN jsonb_build_object(
        'assignment_id', v_assignment_id,
        'position_id', v_position.id,
        'position_name', v_position.name,
        'start_date', v_start
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.link_worker_to_position(uuid, uuid, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_worker_to_position(uuid, uuid, date) TO service_role;

-- Actualizar trigger en workers para refrescar prenómina ante cambios de fecha de incorporación
DROP TRIGGER IF EXISTS worker_prenomina_auto_refresh_trg ON public.workers;
CREATE TRIGGER worker_prenomina_auto_refresh_trg
    AFTER INSERT OR UPDATE OF hire_date, employment_start_date, has_masters_degree, has_doctorate_degree ON public.workers
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_worker_prenomina_auto_refresh();

-- Reparar asignaciones iniciales existentes de trabajadores migrados cuya fecha
-- quedó registrada con el día de la vinculación en lugar de su fecha de incorporación.
UPDATE public.worker_position_assignments a
SET start_date = COALESCE(w.hire_date, w.employment_start_date),
    updated_at = now()
FROM public.workers w
WHERE a.worker_id = w.id
  AND w.origin = 'MIGRATION'
  AND COALESCE(w.hire_date, w.employment_start_date) IS NOT NULL
  AND a.start_date > COALESCE(w.hire_date, w.employment_start_date)
  AND NOT EXISTS (
    SELECT 1
    FROM public.worker_employment_movements m
    WHERE m.worker_id = w.id
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.worker_position_assignments a2
    WHERE a2.worker_id = w.id
      AND a2.id <> a.id
  );

-- Recalcular prenóminas en BORRADOR de entidades con trabajadores migrados
DO $$
DECLARE
  v_period record;
BEGIN
  FOR v_period IN
    SELECT DISTINCT pp.id
    FROM public.prenomina_periods pp
    JOIN public.workers w ON w.organization_entity_id = pp.organization_entity_id
    WHERE pp.status = 'BORRADOR'
      AND w.origin = 'MIGRATION'
  LOOP
    PERFORM public.prenomina_refresh_workers(v_period.id);
  END LOOP;
END $$;
