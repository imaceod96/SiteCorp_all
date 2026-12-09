-- ============================================================================
-- Migración: 20261204000003_position_work_contents_catalog.sql
-- Descripción:
--   1. Crea el catálogo dedicado `public.position_work_contents` (1 Puesto -> N
--      perfiles de Funciones / contenido de trabajo con nombre editable).
--   2. Agrega `position_work_content_id` a `public.worker_position_assignments`
--      con validación de pertenencia al puesto y auto-asignación si el puesto
--      tiene exactamente 1 perfil activo.
--   3. Migra automáticamente el `work_content` existente de cada puesto como su
--      primer perfil (usando el nombre del puesto como nombre inicial) y enlaza
--      las asignaciones existentes de ese puesto.
--   4. Extiende las RPCs del ciclo laboral con `p_position_work_content_id`
--      opcional (DEFAULT NULL), actualiza Resoluciones (`{{r.fun}}`) y agrega
--      la variable contractual `{{c.fun}}` en Contratos.
-- ============================================================================

-- 1. Tabla catálogo de Funciones / contenido de trabajo por puesto (1:N)
CREATE TABLE IF NOT EXISTS public.position_work_contents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_entity_id uuid NOT NULL
    REFERENCES public.organization_entities(id) ON DELETE CASCADE,
  position_id uuid NOT NULL
    REFERENCES public.organization_positions(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  work_content text NOT NULL CHECK (btrim(work_content) <> ''),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pwc_entity_active
  ON public.position_work_contents (organization_entity_id, is_active, position_id);

CREATE INDEX IF NOT EXISTS idx_pwc_position_active
  ON public.position_work_contents (position_id, is_active, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pwc_position_active_name
  ON public.position_work_contents (position_id, lower(btrim(name)))
  WHERE is_active = true;

DROP TRIGGER IF EXISTS position_work_contents_updated_at ON public.position_work_contents;
CREATE TRIGGER position_work_contents_updated_at
  BEFORE UPDATE ON public.position_work_contents
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.position_work_contents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pwc_select_policy ON public.position_work_contents;
CREATE POLICY pwc_select_policy ON public.position_work_contents
  FOR SELECT TO authenticated
  USING (
    public.can_access_entity(organization_entity_id, 'staffing.view')
    OR public.can_access_entity(organization_entity_id, 'staffing.manage')
    OR public.can_access_entity(organization_entity_id, 'workers.view')
    OR public.can_access_entity(organization_entity_id, 'workers.manage')
    OR public.can_access_entity(organization_entity_id, 'recruitment.view')
    OR public.can_access_entity(organization_entity_id, 'recruitment.manage')
  );

DROP POLICY IF EXISTS pwc_insert_policy ON public.position_work_contents;
CREATE POLICY pwc_insert_policy ON public.position_work_contents
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_access_entity(organization_entity_id, 'staffing.manage')
    AND EXISTS (
      SELECT 1
      FROM public.organization_positions op
      WHERE op.id = position_id
        AND op.organization_entity_id = position_work_contents.organization_entity_id
    )
  );

DROP POLICY IF EXISTS pwc_update_policy ON public.position_work_contents;
CREATE POLICY pwc_update_policy ON public.position_work_contents
  FOR UPDATE TO authenticated
  USING (public.can_access_entity(organization_entity_id, 'staffing.manage'))
  WITH CHECK (
    public.can_access_entity(organization_entity_id, 'staffing.manage')
    AND EXISTS (
      SELECT 1
      FROM public.organization_positions op
      WHERE op.id = position_id
        AND op.organization_entity_id = position_work_contents.organization_entity_id
    )
  );

DROP POLICY IF EXISTS pwc_delete_policy ON public.position_work_contents;
CREATE POLICY pwc_delete_policy ON public.position_work_contents
  FOR DELETE TO authenticated
  USING (public.can_access_entity(organization_entity_id, 'staffing.manage'));

-- 2. Relación desde asignaciones de puesto hacia el perfil de funciones elegido
ALTER TABLE public.worker_position_assignments
  ADD COLUMN IF NOT EXISTS position_work_content_id uuid
    REFERENCES public.position_work_contents(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_wpa_position_work_content_id
  ON public.worker_position_assignments (position_work_content_id)
  WHERE position_work_content_id IS NOT NULL;

-- 3. Migración (backfill idempotente) de funciones existentes en puestos
INSERT INTO public.position_work_contents (
  organization_entity_id,
  position_id,
  name,
  work_content,
  is_active
)
SELECT
  op.organization_entity_id,
  op.id,
  COALESCE(nullif(btrim(op.name), ''), 'Funciones del puesto'),
  btrim(op.work_content),
  true
FROM public.organization_positions op
WHERE nullif(btrim(coalesce(op.work_content, '')), '') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.position_work_contents pwc
    WHERE pwc.position_id = op.id
  );

-- Enlazar asignaciones existentes al primer perfil migrado de su puesto
UPDATE public.worker_position_assignments wpa
SET position_work_content_id = first_pwc.id
FROM (
  SELECT DISTINCT ON (position_id) id, position_id
  FROM public.position_work_contents
  WHERE is_active = true
  ORDER BY position_id, created_at ASC, id ASC
) first_pwc
WHERE wpa.position_id = first_pwc.position_id
  AND wpa.position_work_content_id IS NULL;

-- 4. Trigger de integridad + auto-asignación si el puesto tiene exactamente 1 perfil activo
CREATE OR REPLACE FUNCTION public.trg_fn_wpa_validate_work_content()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_wc_position_id uuid;
  v_active_count integer;
  v_single_id uuid;
BEGIN
  IF NEW.position_work_content_id IS NOT NULL THEN
    SELECT position_id INTO v_wc_position_id
    FROM public.position_work_contents
    WHERE id = NEW.position_work_content_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'El perfil de Funciones / contenido de trabajo seleccionado no existe';
    END IF;
    IF v_wc_position_id <> NEW.position_id THEN
      RAISE EXCEPTION 'El perfil de Funciones / contenido de trabajo seleccionado no pertenece al puesto asignado';
    END IF;
  ELSIF TG_OP = 'INSERT' AND NEW.position_id IS NOT NULL THEN
    SELECT count(*), min(id::text)::uuid
    INTO v_active_count, v_single_id
    FROM public.position_work_contents
    WHERE position_id = NEW.position_id
      AND is_active = true;

    IF v_active_count = 1 THEN
      NEW.position_work_content_id := v_single_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_wpa_validate_work_content ON public.worker_position_assignments;
CREATE TRIGGER trg_wpa_validate_work_content
  BEFORE INSERT OR UPDATE OF position_id, position_work_content_id
  ON public.worker_position_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_wpa_validate_work_content();

-- 5. RPC para actualizar el perfil de funciones de una asignación existente desde el expediente
CREATE OR REPLACE FUNCTION public.set_worker_assignment_work_content(
  p_assignment_id uuid,
  p_position_work_content_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_assignment public.worker_position_assignments%ROWTYPE;
  v_worker public.workers%ROWTYPE;
  v_pwc public.position_work_contents%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT * INTO v_assignment
  FROM public.worker_position_assignments
  WHERE id = p_assignment_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Asignación de puesto no encontrada';
  END IF;

  SELECT * INTO v_worker FROM public.workers WHERE id = v_assignment.worker_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trabajador no encontrado';
  END IF;

  IF NOT public.can_access_entity(v_worker.organization_entity_id, 'workers.manage') THEN
    RAISE EXCEPTION 'No tiene permiso para modificar la asignación del trabajador en esta entidad';
  END IF;

  IF p_position_work_content_id IS NOT NULL THEN
    SELECT * INTO v_pwc
    FROM public.position_work_contents
    WHERE id = p_position_work_content_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'El perfil de Funciones / contenido de trabajo seleccionado no existe';
    END IF;
    IF v_pwc.position_id <> v_assignment.position_id THEN
      RAISE EXCEPTION 'El perfil de Funciones / contenido de trabajo no pertenece al puesto asignado';
    END IF;
  END IF;

  UPDATE public.worker_position_assignments
  SET position_work_content_id = p_position_work_content_id,
      updated_at = now()
  WHERE id = p_assignment_id;

  RETURN jsonb_build_object(
    'assignment_id', p_assignment_id,
    'position_work_content_id', p_position_work_content_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_worker_assignment_work_content(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_worker_assignment_work_content(uuid, uuid) TO authenticated, service_role;

-- 6. Catálogo SQL de variables documentales: registrar c.fun y actualizar r.fun
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'document_variables'
  ) THEN
    INSERT INTO public.document_variables (
      key, label, category, data_type, kind, document_types, description, sort_order
    ) VALUES (
      'c.fun',
      'Contrato · Funciones / contenido de trabajo',
      'Cargo y Puesto',
      'text',
      'SOURCE',
      ARRAY['EMPLOYMENT_CONTRACT_DETERMINED', 'EMPLOYMENT_CONTRACT_INDETERMINED', 'CONTRACT'],
      'Funciones y contenido de trabajo asignados al trabajador en el puesto.',
      823
    )
    ON CONFLICT (key) DO UPDATE SET
      label = EXCLUDED.label,
      category = EXCLUDED.category,
      description = EXCLUDED.description,
      document_types = EXCLUDED.document_types;

    UPDATE public.document_variables
    SET description = 'Funciones y contenido de trabajo asignados al trabajador en el puesto.'
    WHERE key = 'r.fun';
  END IF;
END $$;

-- 7. Extender RPCs del ciclo laboral y documentos (reemplazando firmas sin sobrecargas ambiguas)
DROP FUNCTION IF EXISTS public.change_worker_position(uuid, uuid, date, text, text, boolean, date, text, uuid, text, boolean, date, uuid);
CREATE OR REPLACE FUNCTION public.change_worker_position(p_worker_id uuid, p_new_position_id uuid, p_effective_date date, p_reason text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_create_addendum boolean DEFAULT true, p_signature_date date DEFAULT NULL::date, p_signature_place text DEFAULT NULL::text, p_representative_assignment_id uuid DEFAULT NULL::uuid, p_reason_code text DEFAULT NULL::text, p_require_formalized boolean DEFAULT false, p_resolution_date date DEFAULT NULL::date, p_target_assignment_id uuid DEFAULT NULL::uuid, p_position_work_content_id uuid DEFAULT NULL::uuid)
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

  SELECT id INTO v_contract_id
  FROM public.employment_contracts
  WHERE assignment_id = v_current.id AND is_current = true
  ORDER BY start_date DESC LIMIT 1;

  v_preview := public.position_change_preview(
    p_worker_id, p_new_position_id, p_effective_date, v_current.id
  );
  v_changes := coalesce(v_preview->'changes', '[]'::jsonb);

  IF v_is_future THEN
    -- Si la fecha efectiva es futura: la asignación actual sigue siendo la vigente hoy
    -- (`is_current = true`) con `end_date = p_effective_date - 1`, y la nueva asignación
    -- queda programada (`is_current = false`) hasta que llegue `p_effective_date`.
    UPDATE public.worker_position_assignments
    SET end_date = p_effective_date - 1,
        is_current = true,
        updated_at = now()
    WHERE id = v_current.id;

    INSERT INTO public.worker_position_assignments (
      worker_id, position_id, start_date, end_date, is_current, position_work_content_id
    )
    VALUES (
      p_worker_id, p_new_position_id, p_effective_date, NULL, false, p_position_work_content_id
    )
    RETURNING id INTO v_new_assignment_id;
  ELSE
    UPDATE public.worker_position_assignments
    SET end_date = p_effective_date - 1,
        is_current = false,
        updated_at = now()
    WHERE id = v_current.id;

    INSERT INTO public.worker_position_assignments (
      worker_id, position_id, start_date, end_date, is_current, position_work_content_id
    )
    VALUES (
      p_worker_id, p_new_position_id, p_effective_date, NULL, true, p_position_work_content_id
    )
    RETURNING id INTO v_new_assignment_id;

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
REVOKE ALL ON FUNCTION public.change_worker_position(uuid, uuid, date, text, text, boolean, date, text, uuid, text, boolean, date, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_worker_position(uuid, uuid, date, text, text, boolean, date, text, uuid, text, boolean, date, uuid, uuid) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.hire_candidate(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, date);
CREATE OR REPLACE FUNCTION public.hire_candidate(p_candidate_id uuid, p_position_id uuid, p_hire_date date, p_contract_type_id uuid DEFAULT NULL::uuid, p_contract_start_date date DEFAULT NULL::date, p_contract_end_date date DEFAULT NULL::date, p_notes text DEFAULT NULL::text, p_representative_assignment_id uuid DEFAULT NULL::uuid, p_signature_date date DEFAULT NULL::date, p_signature_place text DEFAULT NULL::text, p_payment_method_id uuid DEFAULT NULL::uuid, p_compensation_components jsonb DEFAULT NULL::jsonb, p_payment_schedule_text text DEFAULT NULL::text, p_resolution_date date DEFAULT NULL::date, p_position_work_content_id uuid DEFAULT NULL::uuid)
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

  -- Vacantes vigentes hoy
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

  -- Reincorporación vs Nuevo Trabajador (por worker_id vinculado o por CI en el cliente)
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

  -- Validación previa según modalidad: Especialista Principal (Resolución), Cuadro (sin contrato/firma) o Contrato estándar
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

  -- Crear o reactivar trabajador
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

  -- Sincronizar licencias de conducción (alta nueva y reincorporación desde candidato)
  INSERT INTO public.worker_driving_license_categories (worker_id, driving_license_category_id)
  SELECT v_worker_id, cdl.driving_license_category_id
  FROM public.candidate_driving_license_categories cdl
  WHERE cdl.candidate_id = p_candidate_id
  ON CONFLICT (worker_id, driving_license_category_id) DO NOTHING;

  -- Asignación de puesto
  INSERT INTO public.worker_position_assignments (
    worker_id, position_id, start_date, end_date, is_current, position_work_content_id
  ) VALUES (
    v_worker_id, p_position_id, p_hire_date, NULL, true, p_position_work_content_id
  )
  RETURNING id INTO v_assignment_id;

  -- Documento / Contrato según modalidad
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

  -- Bitácora laboral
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

  -- Movimiento de nómina ALTA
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

  -- Transferir documentos de candidato si existen (usa cd.original_file_name)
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

  -- Vincular el candidato al trabajador creado/reincorporado (sin eliminar su ficha histórica)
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
REVOKE ALL ON FUNCTION public.hire_candidate(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hire_candidate(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, date, uuid) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.link_worker_to_position(uuid, uuid, date);
CREATE OR REPLACE FUNCTION public.link_worker_to_position(p_worker_id uuid, p_position_id uuid, p_start_date date DEFAULT NULL::date, p_position_work_content_id uuid DEFAULT NULL::uuid)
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
          AND a.is_current = true AND a.start_date <= public.cuba_current_date() AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
    ) THEN
        RAISE EXCEPTION 'El trabajador ya tiene un puesto actual asignado';
    END IF;

    -- %ROWTYPE requiere cargar la fila completa con correspondencia exacta.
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
      AND a.is_current = true AND a.start_date <= public.cuba_current_date() AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
      AND w.employment_status = 'active';

    IF v_occ >= v_position.authorized_quantity THEN
        RAISE EXCEPTION 'El puesto no tiene plazas disponibles (capacidad: %, ocupadas: %)',
            v_position.authorized_quantity, v_occ;
    END IF;

    -- La vinculación no modifica la fecha histórica de incorporación.
    v_start := COALESCE(p_start_date, public.cuba_current_date());
    IF v_start < v_worker.hire_date THEN
        v_start := v_worker.hire_date;
    END IF;

    INSERT INTO public.worker_position_assignments (
        worker_id,
        position_id,
        start_date,
        end_date,
        is_current,
        position_work_content_id
    )
    VALUES (p_worker_id, v_position.id, v_start, NULL, true, p_position_work_content_id)
    RETURNING id INTO v_assignment_id;

    RETURN jsonb_build_object(
        'assignment_id', v_assignment_id,
        'position_id', v_position.id,
        'position_name', v_position.name,
        'start_date', v_start
    );
END;
$function$;
REVOKE ALL ON FUNCTION public.link_worker_to_position(uuid, uuid, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_worker_to_position(uuid, uuid, date, uuid) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.reincorporate_worker(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, date);
CREATE OR REPLACE FUNCTION public.reincorporate_worker(p_worker_id uuid, p_new_position_id uuid, p_reincorporation_date date, p_contract_type_id uuid DEFAULT NULL::uuid, p_contract_start_date date DEFAULT NULL::date, p_contract_end_date date DEFAULT NULL::date, p_notes text DEFAULT NULL::text, p_representative_assignment_id uuid DEFAULT NULL::uuid, p_signature_date date DEFAULT NULL::date, p_signature_place text DEFAULT NULL::text, p_payment_method_id uuid DEFAULT NULL::uuid, p_compensation_components jsonb DEFAULT NULL::jsonb, p_payment_schedule_text text DEFAULT NULL::text, p_resolution_date date DEFAULT NULL::date, p_position_work_content_id uuid DEFAULT NULL::uuid)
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

    INSERT INTO public.worker_position_assignments (worker_id, position_id, start_date, end_date, is_current, position_work_content_id)
    VALUES (p_worker_id, p_new_position_id, p_reincorporation_date, NULL, true, p_position_work_content_id)
    RETURNING id INTO v_new_assignment_id;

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

    INSERT INTO public.worker_position_assignments (worker_id, position_id, start_date, end_date, is_current, position_work_content_id)
    VALUES (p_worker_id, p_new_position_id, p_reincorporation_date, NULL, true, p_position_work_content_id)
    RETURNING id INTO v_new_assignment_id;

    INSERT INTO public.worker_employment_movements (
      worker_id, movement_type, previous_assignment_id, new_assignment_id,
      effective_date, reason, notes, created_by
    ) VALUES (
      p_worker_id, 'REINCORPORACION', NULL, v_new_assignment_id,
      p_reincorporation_date, COALESCE(v_job.name, v_position.name, 'Reincorporación de Cuadro'),
      nullif(btrim(coalesce(p_notes, '')), ''), auth.uid()
    );

    PERFORM public.create_payroll_movement(
      p_worker_id,
      'ALTA',
      p_reincorporation_date,
      p_new_position_id,
      NULL,
      v_new_assignment_id,
      v_new_assignment_id,
      NULL,
      NULL,
      NULL,
      NULL,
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

  INSERT INTO public.worker_position_assignments (worker_id, position_id, start_date, end_date, is_current, position_work_content_id)
  VALUES (p_worker_id, p_new_position_id, p_reincorporation_date, NULL, true, p_position_work_content_id)
  RETURNING id INTO v_new_assignment_id;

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
REVOKE ALL ON FUNCTION public.reincorporate_worker(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reincorporate_worker(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, date, uuid) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.create_worker_pluriemploy(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text);
CREATE OR REPLACE FUNCTION public.create_worker_pluriemploy(p_worker_id uuid, p_position_id uuid, p_hire_date date, p_contract_type_id uuid, p_contract_start_date date DEFAULT NULL::date, p_contract_end_date date DEFAULT NULL::date, p_notes text DEFAULT NULL::text, p_representative_assignment_id uuid DEFAULT NULL::uuid, p_signature_date date DEFAULT NULL::date, p_signature_place text DEFAULT NULL::text, p_payment_method_id uuid DEFAULT NULL::uuid, p_compensation_components jsonb DEFAULT NULL::jsonb, p_payment_schedule_text text DEFAULT NULL::text, p_position_work_content_id uuid DEFAULT NULL::uuid)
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
      AND a.is_current = true AND a.start_date <= public.cuba_current_date() AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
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
    AND a.is_current = true AND a.start_date <= public.cuba_current_date() AND (a.end_date IS NULL OR a.end_date >= public.cuba_current_date())
    and w.employment_status = 'active';

  if v_occupied >= v_position.authorized_quantity then
    raise exception 'El puesto seleccionado ya no tiene vacantes disponibles';
  end if;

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

  insert into public.worker_position_assignments (worker_id, position_id, start_date, end_date, is_current, position_work_content_id)
  values (p_worker_id, p_position_id, p_hire_date, null, true, p_position_work_content_id)
  returning id into v_new_assignment_id;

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
REVOKE ALL ON FUNCTION public.create_worker_pluriemploy(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_worker_pluriemploy(uuid, uuid, date, uuid, date, date, text, uuid, date, text, uuid, jsonb, text, uuid) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.create_worker_with_position(uuid, jsonb, uuid, date, uuid, date, date, uuid, text[], date, text, uuid, jsonb, text);
CREATE OR REPLACE FUNCTION public.create_worker_with_position(p_entity_id uuid, p_worker jsonb, p_position_id uuid, p_hire_date date DEFAULT cuba_current_date(), p_contract_type_id uuid DEFAULT NULL::uuid, p_contract_start_date date DEFAULT NULL::date, p_contract_end_date date DEFAULT NULL::date, p_representative_assignment_id uuid DEFAULT NULL::uuid, p_driving_license_category_ids text[] DEFAULT NULL::text[], p_signature_date date DEFAULT NULL::date, p_signature_place text DEFAULT NULL::text, p_payment_method_id uuid DEFAULT NULL::uuid, p_compensation_components jsonb DEFAULT NULL::jsonb, p_payment_schedule_text text DEFAULT NULL::text, p_position_work_content_id uuid DEFAULT NULL::uuid)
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
    INSERT INTO public.worker_position_assignments (worker_id, position_id, start_date, end_date, is_current, position_work_content_id)
    VALUES (v_worker_id, p_position_id, v_hire_date, NULL, true, p_position_work_content_id)
    RETURNING id INTO v_assignment_id;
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
    worker_id,
    movement_type,
    previous_assignment_id,
    new_assignment_id,
    previous_contract_id,
    new_contract_id,
    effective_date,
    reason,
    notes,
    created_by
  ) VALUES (
    v_worker_id,
    'ALTA',
    NULL,
    v_assignment_id,
    NULL,
    v_contract_id,
    v_hire_date,
    COALESCE(v_contract_type.name, v_job.name, v_position.name, 'Incorporación inicial'),
    NULL,
    auth.uid()
  );

  IF v_is_cuadro THEN
    PERFORM public.create_payroll_movement(
      v_worker_id,
      'ALTA',
      v_hire_date,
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
REVOKE ALL ON FUNCTION public.create_worker_with_position(uuid, jsonb, uuid, date, uuid, date, date, uuid, text[], date, text, uuid, jsonb, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_worker_with_position(uuid, jsonb, uuid, date, uuid, date, date, uuid, text[], date, text, uuid, jsonb, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_worker_resolution(p_worker_id uuid, p_assignment_id uuid, p_position_id uuid, p_resolution_date date, p_representative_assignment_id uuid DEFAULT NULL::uuid, p_work_content_override text DEFAULT NULL::text, p_event_type text DEFAULT 'HIRE'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_worker public.workers%ROWTYPE;
  v_pos public.organization_positions%ROWTYPE;
  v_job public.organization_jobs%ROWTYPE;
  v_entity public.organization_entities%ROWTYPE;
  v_parent public.organization_entities%ROWTYPE;
  v_assignment public.organization_representative_assignments%ROWTYPE;
  v_rep_pos public.organization_representative_positions%ROWTYPE;
  v_group_sequence integer;
  v_amount numeric;
  v_currency text;
  v_work_content text;
  v_id uuid;
  v_event text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF p_resolution_date IS NULL THEN
    RAISE EXCEPTION 'La fecha de Resolución es obligatoria';
  END IF;

  SELECT * INTO v_worker FROM public.workers WHERE id = p_worker_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trabajador no encontrado';
  END IF;
  v_event := CASE WHEN upper(btrim(coalesce(p_event_type, ''))) = 'MOVEMENT' THEN 'MOVEMENT' ELSE 'HIRE' END;
  IF NOT (
    public.can_access_entity(v_worker.organization_entity_id, 'workers.manage')
    OR (v_event = 'HIRE' AND public.can_access_entity(v_worker.organization_entity_id, 'hiring.manage'))
  ) THEN
    RAISE EXCEPTION 'No tiene permiso para gestionar trabajadores de esta entidad';
  END IF;

  SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El puesto seleccionado no existe';
  END IF;
  IF v_pos.organization_entity_id <> v_worker.organization_entity_id THEN
    RAISE EXCEPTION 'El puesto seleccionado no pertenece a la entidad del trabajador';
  END IF;
  SELECT * INTO v_job FROM public.organization_jobs WHERE id = v_pos.job_id;
  IF NOT coalesce(v_job.is_principal_specialist, false) THEN
    RAISE EXCEPTION 'El Cargo de destino no es Especialista Principal';
  END IF;

  SELECT * INTO v_entity FROM public.organization_entities WHERE id = v_pos.organization_entity_id;
  IF v_entity.entity_type = 'ueb' AND v_entity.parent_id IS NOT NULL THEN
    SELECT * INTO v_parent FROM public.organization_entities WHERE id = v_entity.parent_id;
  END IF;

  v_work_content := nullif(btrim(coalesce(p_work_content_override, '')), '');
  IF v_work_content IS NULL AND p_assignment_id IS NOT NULL THEN
    SELECT nullif(btrim(coalesce(pwc.work_content, '')), '')
      INTO v_work_content
    FROM public.worker_position_assignments wpa
    JOIN public.position_work_contents pwc ON pwc.id = wpa.position_work_content_id
    WHERE wpa.id = p_assignment_id;
  END IF;
  IF v_work_content IS NULL THEN
    SELECT nullif(btrim(coalesce(pwc.work_content, '')), '')
      INTO v_work_content
    FROM public.position_work_contents pwc
    WHERE pwc.position_id = v_pos.id
      AND pwc.is_active = true
    ORDER BY pwc.created_at ASC, pwc.id ASC
    LIMIT 1;
  END IF;
  IF v_work_content IS NULL THEN
    v_work_content := nullif(btrim(coalesce(v_pos.work_content, '')), '');
  END IF;

  IF v_job.salary_group_id IS NOT NULL THEN
    SELECT sequence_number INTO v_group_sequence FROM public.salary_groups WHERE id = v_job.salary_group_id;
  END IF;
  SELECT ctx.amount, ctx.currency_code INTO v_amount, v_currency
  FROM public.position_salary_context(p_position_id, p_resolution_date) ctx;

  IF p_representative_assignment_id IS NOT NULL THEN
    SELECT * INTO v_assignment FROM public.organization_representative_assignments WHERE id = p_representative_assignment_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'El representante seleccionado no existe';
    END IF;
    SELECT * INTO v_rep_pos FROM public.organization_representative_positions WHERE id = v_assignment.representative_position_id;
    IF v_rep_pos.organization_entity_id IS DISTINCT FROM v_worker.organization_entity_id THEN
      RAISE EXCEPTION 'El representante seleccionado pertenece a otra entidad';
    END IF;
    IF p_resolution_date < v_assignment.effective_from
       OR (v_assignment.effective_to IS NOT NULL AND p_resolution_date > v_assignment.effective_to) THEN
      RAISE EXCEPTION 'El representante seleccionado no estaba vigente en la fecha de la Resolución';
    END IF;
  END IF;

  INSERT INTO public.worker_resolutions (
    company_client_id, organization_entity_id, worker_id, assignment_id, position_id, job_id,
    event_type, resolution_date,
    worker_name_snapshot, worker_identification_snapshot,
    entity_name_snapshot, parent_company_name_snapshot, municipality_snapshot, revolution_year_snapshot,
    job_name_snapshot, salary_group_sequence_snapshot, salary_amount_snapshot, salary_currency_snapshot,
    work_content_snapshot,
    representative_assignment_id, representative_name_snapshot, representative_position_snapshot,
    status, created_by
  ) VALUES (
    v_worker.company_client_id, v_worker.organization_entity_id, v_worker.id, p_assignment_id, v_pos.id, v_job.id,
    v_event, p_resolution_date,
    nullif(btrim(concat_ws(' ', v_worker.first_name, v_worker.first_surname, v_worker.second_surname)), ''),
    nullif(btrim(coalesce(v_worker.identification, '')), ''),
    nullif(btrim(coalesce(v_entity.name, '')), ''),
    CASE WHEN v_parent.id IS NULL THEN NULL ELSE nullif(btrim(coalesce(v_parent.name, '')), '') END,
    nullif(btrim(coalesce(v_entity.municipality, '')), ''),
    nullif(btrim(coalesce(v_entity.revolution_year, '')), ''),
    nullif(btrim(coalesce(v_job.name, '')), ''),
    v_group_sequence, v_amount, v_currency,
    v_work_content,
    p_representative_assignment_id, v_assignment.person_name, v_rep_pos.title,
    'PENDING_TEMPLATE', auth.uid()
  ) RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'resolution_id', v_id,
    'worker_id', v_worker.id,
    'entity_id', v_worker.organization_entity_id,
    'resolution_date', p_resolution_date
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.create_worker_resolution(uuid, uuid, uuid, date, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_worker_resolution(uuid, uuid, uuid, date, uuid, text, text) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.resolution_worker_context(uuid, uuid, date, uuid);
CREATE OR REPLACE FUNCTION public.resolution_worker_context(p_worker_id uuid DEFAULT NULL::uuid, p_position_id uuid DEFAULT NULL::uuid, p_resolution_date date DEFAULT NULL::date, p_representative_assignment_id uuid DEFAULT NULL::uuid, p_position_work_content_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_pos public.organization_positions%ROWTYPE;
  v_job public.organization_jobs%ROWTYPE;
  v_entity public.organization_entities%ROWTYPE;
  v_parent public.organization_entities%ROWTYPE;
  v_worker public.workers%ROWTYPE;
  v_group_sequence integer;
  v_amount numeric;
  v_currency text;
  v_reps jsonb;
  v_rep jsonb;
  v_can_edit boolean;
  v_pos_work_content text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  SELECT * INTO v_pos FROM public.organization_positions WHERE id = p_position_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El puesto seleccionado no existe';
  END IF;

  v_entity := NULL;
  SELECT * INTO v_entity FROM public.organization_entities WHERE id = v_pos.organization_entity_id;

  IF NOT (public.can_access_entity(v_pos.organization_entity_id, 'workers.view')
          OR public.can_access_entity(v_pos.organization_entity_id, 'workers.manage')) THEN
    RAISE EXCEPTION 'No tiene permiso para consultar datos de esta entidad';
  END IF;

  SELECT * INTO v_job FROM public.organization_jobs WHERE id = v_pos.job_id;
  IF v_job.salary_group_id IS NOT NULL THEN
    SELECT sequence_number INTO v_group_sequence FROM public.salary_groups WHERE id = v_job.salary_group_id;
  END IF;

  SELECT ctx.amount, ctx.currency_code INTO v_amount, v_currency
  FROM public.position_salary_context(p_position_id, coalesce(p_resolution_date, public.cuba_current_date())) ctx;

  IF v_entity.entity_type = 'ueb' AND v_entity.parent_id IS NOT NULL THEN
    SELECT * INTO v_parent FROM public.organization_entities WHERE id = v_entity.parent_id;
  END IF;

  IF p_worker_id IS NOT NULL THEN
    SELECT * INTO v_worker FROM public.workers WHERE id = p_worker_id;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'assignment_id', r.assignment_id,
    'person_name', r.person_name,
    'position_title', r.position_title
  ) ORDER BY r.display_order), '[]'::jsonb)
  INTO v_reps
  FROM public.resolve_entity_representatives(v_pos.organization_entity_id, coalesce(p_resolution_date, public.cuba_current_date())) r;

  v_rep := NULL;
  IF p_representative_assignment_id IS NOT NULL THEN
    SELECT jsonb_build_object('assignment_id', r.assignment_id, 'person_name', r.person_name, 'position_title', r.position_title)
    INTO v_rep
    FROM public.resolve_entity_representatives(v_pos.organization_entity_id, coalesce(p_resolution_date, public.cuba_current_date())) r
    WHERE r.assignment_id = p_representative_assignment_id
    LIMIT 1;
  END IF;

  v_can_edit := public.can_access_entity(v_pos.organization_entity_id, 'staffing.manage');
  IF p_position_work_content_id IS NOT NULL THEN
    SELECT nullif(btrim(coalesce(pwc.work_content, '')), '')
      INTO v_pos_work_content
    FROM public.position_work_contents pwc
    WHERE pwc.id = p_position_work_content_id
      AND pwc.position_id = v_pos.id;
  END IF;
  IF v_pos_work_content IS NULL AND p_worker_id IS NOT NULL THEN
    SELECT nullif(btrim(coalesce(pwc.work_content, '')), '')
      INTO v_pos_work_content
    FROM public.worker_position_assignments wpa
    JOIN public.position_work_contents pwc ON pwc.id = wpa.position_work_content_id
    WHERE wpa.worker_id = p_worker_id
      AND wpa.position_id = v_pos.id
      AND wpa.is_current = true
    ORDER BY wpa.start_date DESC
    LIMIT 1;
  END IF;
  IF v_pos_work_content IS NULL THEN
    SELECT nullif(btrim(coalesce(pwc.work_content, '')), '')
      INTO v_pos_work_content
    FROM public.position_work_contents pwc
    WHERE pwc.position_id = v_pos.id
      AND pwc.is_active = true
    ORDER BY pwc.created_at ASC, pwc.id ASC
    LIMIT 1;
  END IF;
  IF v_pos_work_content IS NULL THEN
    v_pos_work_content := nullif(btrim(coalesce(v_pos.work_content, '')), '');
  END IF;

  RETURN jsonb_build_object(
    'worker_id', p_worker_id,
    'position_id', p_position_id,
    'resolution_date', coalesce(p_resolution_date, public.cuba_current_date()),
    'worker', CASE WHEN v_worker.id IS NULL THEN NULL ELSE jsonb_build_object(
      'full_name', nullif(btrim(concat_ws(' ', v_worker.first_name, v_worker.first_surname, v_worker.second_surname)), ''),
      'identification', nullif(btrim(coalesce(v_worker.identification, '')), '')
    ) END,
    'job', jsonb_build_object(
      'id', v_job.id,
      'name', nullif(btrim(coalesce(v_job.name, '')), ''),
      'is_principal_specialist', coalesce(v_job.is_principal_specialist, false),
      'work_content', v_pos_work_content,
      'salary_group_sequence', v_group_sequence,
      'salary_amount', v_amount,
      'currency_code', v_currency
    ),
    'position', jsonb_build_object(
      'id', v_pos.id,
      'name', v_pos.name,
      'work_content', v_pos_work_content
    ),
    'entity', jsonb_build_object(
      'id', v_entity.id,
      'name', nullif(btrim(coalesce(v_entity.name, '')), ''),
      'entity_type', v_entity.entity_type,
      'municipality', nullif(btrim(coalesce(v_entity.municipality, '')), ''),
      'revolution_year', nullif(btrim(coalesce(v_entity.revolution_year, '')), ''),
      'can_edit_contract_data', public.can_access_entity(v_pos.organization_entity_id, 'contract_data.manage')
    ),
    'parent_company', jsonb_build_object(
      'name', CASE WHEN v_parent.id IS NULL THEN NULL ELSE nullif(btrim(coalesce(v_parent.name, '')), '') END
    ),
    'representative', v_rep,
    'representatives', v_reps,
    'can_edit_job', v_can_edit
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.resolution_worker_context(uuid, uuid, date, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolution_worker_context(uuid, uuid, date, uuid, uuid) TO authenticated, service_role;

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
  )
  INTO v_work_content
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
      'daily_hours', v_formalized->'daily_hours',
      'weekly_hours', v_formalized->'weekly_hours',
      'monthly_hours', v_formalized->'monthly_hours',
      'break_minutes', v_formalized->'break_minutes',
      'text', COALESCE(v_formalized->'work_schedule', v_formalized->'jornada')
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
