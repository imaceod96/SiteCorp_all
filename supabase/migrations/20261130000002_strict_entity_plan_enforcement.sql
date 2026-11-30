-- =============================================================================
-- Migración: Exigir plan asignado antes de habilitar módulos internos de entidad
--            y endurecer autorización de `save_entity_plan`
-- Fecha: 2026-11-30
-- =============================================================================
-- Garantías:
--   1. Ninguna entidad nueva recibe un plan automáticamente.
--   2. Una Cuenta SiteCorp SIN fila en `public.entity_plans` NO tiene ningún
--      módulo ni permiso interno habilitado (`is_entity_permission_enabled_in_plan`
--      devuelve `false`), obligando a asignar un plan antes de gestionarla.
--   3. Con plan asignado, únicamente quedan habilitados los paquetes activos en
--      `public.entity_plans` (Básico + Prenómina opcional + Capacitación/SST opcional).
--   4. `public.save_entity_plan` exige SuperAdmin o `entity_plans.manage`.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.is_entity_permission_enabled_in_plan(
  target_entity_id uuid,
  permission_code text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_sitecorp boolean := false;
  v_basic boolean;
  v_prenomina boolean;
  v_training_sst boolean;
  v_found boolean := false;
BEGIN
  IF target_entity_id IS NULL OR permission_code IS NULL OR btrim(permission_code) = '' THEN
    RETURN true;
  END IF;

  SELECT COALESCE(e.is_sitecorp_account, false)
    INTO v_is_sitecorp
  FROM public.organization_entities e
  WHERE e.id = target_entity_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Nodos estructurales sin Cuenta SiteCorp: no tienen plan ni módulos operativos;
  -- solo permiten permisos estructurales de organización, usuarios y roles.
  IF NOT v_is_sitecorp THEN
    RETURN permission_code IN (
      'organization.view',
      'organization.manage',
      'users.view',
      'users.manage',
      'users.invite',
      'roles.view',
      'roles.manage'
    );
  END IF;

  SELECT
    COALESCE(ep.package_basic, true),
    COALESCE(ep.package_prenomina, false),
    COALESCE(ep.package_training_sst, false),
    true
    INTO v_basic, v_prenomina, v_training_sst, v_found
  FROM public.entity_plans ep
  WHERE ep.entity_id = target_entity_id
  LIMIT 1;

  -- Regla estricta: una Cuenta SiteCorp sin plan asignado no tiene módulos activos.
  IF NOT COALESCE(v_found, false) THEN
    RETURN false;
  END IF;

  IF permission_code IN ('prenomina.view', 'prenomina.manage') THEN
    RETURN v_prenomina;
  END IF;

  IF permission_code IN ('training.view', 'training.manage', 'sst.view', 'sst.manage') THEN
    RETURN v_training_sst;
  END IF;

  RETURN v_basic;
END;
$function$;

CREATE OR REPLACE FUNCTION public.save_entity_plan(
  p_entity_id uuid,
  p_package_prenomina boolean,
  p_package_training_sst boolean,
  p_reason text DEFAULT NULL::text,
  p_user_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_entity RECORD;
  v_existing_plan RECORD;
  v_new_combination VARCHAR(50);
  v_old_combination VARCHAR(50);
  v_op_type VARCHAR(20);
  v_added TEXT[] := '{}';
  v_removed TEXT[] := '{}';
  v_plan_id UUID;
  v_user_email TEXT := NULL;
  v_acting_user_id UUID;
  v_result JSONB;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (
    public.is_platform_superadmin()
    OR public.has_platform_permission('entity_plans.manage')
  ) THEN
    RAISE EXCEPTION 'No tienes permiso para gestionar los planes de las entidades.'
      USING ERRCODE = '42501';
  END IF;

  v_acting_user_id := COALESCE(auth.uid(), p_user_id);
  IF v_acting_user_id IS NOT NULL THEN
    SELECT email INTO v_user_email FROM auth.users WHERE id = v_acting_user_id;
  END IF;

  SELECT id, company_client_id, is_sitecorp_account, name
  INTO v_entity
  FROM public.organization_entities
  WHERE id = p_entity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Error: la entidad seleccionada no existe. Debes crearla antes de asignarle un plan.';
  END IF;

  IF v_entity.is_sitecorp_account IS NOT TRUE THEN
    RAISE EXCEPTION 'Error: esta entidad no está registrada como cuenta SiteCorp. No es posible asignarle un plan.';
  END IF;

  IF p_package_prenomina = true AND p_package_training_sst = true THEN
    v_new_combination := 'BASIC_FULL';
  ELSIF p_package_prenomina = true AND p_package_training_sst = false THEN
    v_new_combination := 'BASIC_PRENOMINA';
  ELSIF p_package_prenomina = false AND p_package_training_sst = true THEN
    v_new_combination := 'BASIC_TRAINING_SST';
  ELSE
    v_new_combination := 'BASIC';
  END IF;

  SELECT * INTO v_existing_plan
  FROM public.entity_plans
  WHERE entity_id = p_entity_id
  FOR UPDATE;

  IF FOUND THEN
    v_plan_id := v_existing_plan.id;
    v_old_combination := v_existing_plan.plan_combination;

    IF v_existing_plan.package_prenomina = p_package_prenomina AND
       v_existing_plan.package_training_sst = p_package_training_sst THEN
      SELECT to_jsonb(p) INTO v_result FROM public.entity_plans p WHERE p.id = v_plan_id;
      RETURN v_result;
    END IF;

    IF p_reason IS NULL OR btrim(p_reason) = '' THEN
      RAISE EXCEPTION 'El motivo u observación del cambio es obligatorio.';
    END IF;

    IF (NOT v_existing_plan.package_prenomina) AND p_package_prenomina THEN
      v_added := array_append(v_added, 'Prenómina');
    END IF;
    IF v_existing_plan.package_prenomina AND (NOT p_package_prenomina) THEN
      v_removed := array_append(v_removed, 'Prenómina');
    END IF;

    IF (NOT v_existing_plan.package_training_sst) AND p_package_training_sst THEN
      v_added := array_append(v_added, 'Capacitación y SST');
    END IF;
    IF v_existing_plan.package_training_sst AND (NOT p_package_training_sst) THEN
      v_removed := array_append(v_removed, 'Capacitación y SST');
    END IF;

    IF cardinality(v_removed) > 0 AND cardinality(v_added) = 0 THEN
      v_op_type := 'REDUCCION';
    ELSIF cardinality(v_added) > 0 AND cardinality(v_removed) = 0 THEN
      v_op_type := 'AMPLIACION';
    ELSE
      v_op_type := 'AMPLIACION';
    END IF;

    UPDATE public.entity_plans
    SET
      package_basic = true,
      package_prenomina = p_package_prenomina,
      package_training_sst = p_package_training_sst,
      plan_combination = v_new_combination,
      updated_at = now(),
      updated_by = v_acting_user_id
    WHERE id = v_plan_id;

    INSERT INTO public.entity_plan_history (
      plan_id,
      entity_id,
      operation_type,
      previous_combination,
      new_combination,
      previous_packages,
      new_packages,
      added_packages,
      removed_packages,
      reason,
      changed_by,
      changed_by_email,
      created_at
    ) VALUES (
      v_plan_id,
      p_entity_id,
      v_op_type,
      v_old_combination,
      v_new_combination,
      jsonb_build_object(
        'basic', v_existing_plan.package_basic,
        'prenomina', v_existing_plan.package_prenomina,
        'training_sst', v_existing_plan.package_training_sst
      ),
      jsonb_build_object(
        'basic', true,
        'prenomina', p_package_prenomina,
        'training_sst', p_package_training_sst
      ),
      v_added,
      v_removed,
      btrim(p_reason),
      v_acting_user_id,
      v_user_email,
      now()
    );
  ELSE
    v_op_type := 'CREACION';

    IF p_package_prenomina THEN
      v_added := array_append(v_added, 'Prenómina');
    END IF;
    IF p_package_training_sst THEN
      v_added := array_append(v_added, 'Capacitación y SST');
    END IF;

    INSERT INTO public.entity_plans (
      entity_id,
      company_client_id,
      package_basic,
      package_prenomina,
      package_training_sst,
      plan_combination,
      created_at,
      updated_at,
      created_by,
      updated_by
    ) VALUES (
      p_entity_id,
      v_entity.company_client_id,
      true,
      p_package_prenomina,
      p_package_training_sst,
      v_new_combination,
      now(),
      now(),
      v_acting_user_id,
      v_acting_user_id
    )
    RETURNING id INTO v_plan_id;

    INSERT INTO public.entity_plan_history (
      plan_id,
      entity_id,
      operation_type,
      previous_combination,
      new_combination,
      previous_packages,
      new_packages,
      added_packages,
      removed_packages,
      reason,
      changed_by,
      changed_by_email,
      created_at
    ) VALUES (
      v_plan_id,
      p_entity_id,
      'CREACION',
      NULL,
      v_new_combination,
      NULL,
      jsonb_build_object(
        'basic', true,
        'prenomina', p_package_prenomina,
        'training_sst', p_package_training_sst
      ),
      v_added,
      '{}',
      COALESCE(nullif(btrim(p_reason), ''), 'Asignación de plan inicial de la entidad'),
      v_acting_user_id,
      v_user_email,
      now()
    );
  END IF;

  SELECT to_jsonb(p) INTO v_result FROM public.entity_plans p WHERE p.id = v_plan_id;
  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.is_entity_permission_enabled_in_plan(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_entity_permission_enabled_in_plan(uuid, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.save_entity_plan(uuid, boolean, boolean, text, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_entity_plan(uuid, boolean, boolean, text, uuid) TO authenticated, service_role;

COMMIT;
