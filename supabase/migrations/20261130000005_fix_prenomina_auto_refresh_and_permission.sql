-- ============================================================================
-- Migración: Función can_manage_prenomina y auto-actualización de prenómina al migrar/vincular trabajadores
-- ============================================================================

-- 1. Crear la función auxiliar de permisos para la prenómina faltante
CREATE OR REPLACE FUNCTION public.can_manage_prenomina(p_entity_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
  SELECT public.can_access_entity(p_entity_id, 'prenomina.manage')
      OR public.can_access_entity(p_entity_id, 'workers.manage');
$function$;

GRANT EXECUTE ON FUNCTION public.can_manage_prenomina(uuid) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_manage_prenomina(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_prenomina(uuid) TO service_role;

-- 2. Trigger para actualizar automáticamente la prenómina (periodos en BORRADOR)
-- cuando se registra un trabajador o se crea/modifica una asignación a la plantilla.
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
    END IF;

    IF v_entity_id IS NOT NULL THEN
        FOR v_period IN
            SELECT id FROM public.prenomina_periods
            WHERE organization_entity_id = v_entity_id
              AND status = 'BORRADOR'
        LOOP
            PERFORM public.prenomina_refresh_workers(v_period.id);
        END LOOP;
    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS worker_prenomina_auto_refresh_trg ON public.workers;
CREATE TRIGGER worker_prenomina_auto_refresh_trg
    AFTER INSERT ON public.workers
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_worker_prenomina_auto_refresh();

DROP TRIGGER IF EXISTS assignment_prenomina_auto_refresh_trg ON public.worker_position_assignments;
CREATE TRIGGER assignment_prenomina_auto_refresh_trg
    AFTER INSERT OR UPDATE OF position_id, start_date, end_date, is_current ON public.worker_position_assignments
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_worker_prenomina_auto_refresh();
