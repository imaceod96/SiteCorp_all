-- Migración: RPC transaccional para eliminar entidades organizativas
-- (`organization_entities`) dentro de un cliente.
--
-- Motivo del fallo anterior:
--   El borrado directo (`DELETE FROM public.organization_entities`) desde PostgREST
--   fallaba sistemáticamente para cualquier entidad Cuenta SiteCorp (o con hijas
--   Cuenta SiteCorp) porque:
--     1. `company_client_roles_protect_system` y
--        `company_client_role_permissions_protect_system` bloqueaban el borrado en
--        cascada del rol de sistema "Administrador" creado automáticamente para la
--        entidad, salvo cuando `app.workspace_deletion` estaba activo para todo el
--        cliente.
--     2. Restricciones `RESTRICT` / `NO ACTION` en `entity_user_access`,
--        `company_client_invitations`, `organization_jobs` (`salary_group_id`) y
--        `organization_areas` (`parent_area_id`) impedían la cascada directa.
--
-- Esta migración habilita una marca de transacción acotada al subárbol de entidades
-- eliminadas (`app.organization_entity_deletion_ids`) y expone la RPC
-- `public.delete_organization_entity(p_entity_id uuid)` con la misma autorización que
-- la política RLS `organization_entities_delete_access`.

CREATE OR REPLACE FUNCTION public.is_deleting_organization_entity(target_entity_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $function$
  SELECT target_entity_id IS NOT NULL
    AND coalesce(current_setting('app.organization_entity_deletion_ids', true), '') <> ''
    AND target_entity_id = ANY (
      ARRAY(
        SELECT elem::uuid
        FROM unnest(
          string_to_array(current_setting('app.organization_entity_deletion_ids', true), ',')
        ) AS elem
        WHERE elem ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.protect_system_company_client_role()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(OLD.is_system_role, false) = false THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  -- Eliminación definitiva del workspace propietario o de la entidad propietaria
  IF TG_OP = 'DELETE' THEN
    IF (
      public.company_client_deletion_target() IS NOT NULL
      AND public.company_client_deletion_target() = OLD.company_client_id
    ) OR public.is_deleting_organization_entity(OLD.organization_entity_id) THEN
      RETURN OLD;
    END IF;

    RAISE EXCEPTION 'System organization roles cannot be deleted';
  END IF;

  IF NEW.name IS DISTINCT FROM OLD.name THEN
    RAISE EXCEPTION 'System organization role names cannot be changed';
  END IF;

  IF NEW.is_system_role IS DISTINCT FROM OLD.is_system_role THEN
    RAISE EXCEPTION 'System organization roles cannot lose system protection';
  END IF;

  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    RAISE EXCEPTION 'System organization roles cannot be deactivated';
  END IF;

  IF NEW.organization_entity_id IS DISTINCT FROM OLD.organization_entity_id THEN
    RAISE EXCEPTION 'System organization roles cannot change their entity ownership';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.protect_system_company_client_role_permissions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_system boolean;
  v_role_tenant uuid;
  v_role_entity uuid;
BEGIN
  SELECT COALESCE(tr.is_system_role, false), tr.company_client_id, tr.organization_entity_id
    INTO v_is_system, v_role_tenant, v_role_entity
  FROM public.company_client_roles tr
  WHERE tr.id = COALESCE(NEW.company_client_role_id, OLD.company_client_role_id);

  IF COALESCE(v_is_system, false) THEN
    IF TG_OP = 'DELETE' AND (
      (
        public.company_client_deletion_target() IS NOT NULL
        AND public.company_client_deletion_target() = v_role_tenant
      ) OR public.is_deleting_organization_entity(v_role_entity)
    ) THEN
      RETURN OLD;
    END IF;

    RAISE EXCEPTION 'System organization role permissions cannot be reduced or changed';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.delete_organization_entity(p_entity_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entity public.organization_entities%ROWTYPE;
  v_entity_ids uuid[] := ARRAY[]::uuid[];
  v_role_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.is_platform_superadmin()
    OR public.has_platform_permission('organizations.delete')
  ) THEN
    RAISE EXCEPTION 'No tienes permiso para eliminar entidades organizativas'
      USING ERRCODE = '42501';
  END IF;

  IF p_entity_id IS NULL THEN
    RAISE EXCEPTION 'La entidad organizativa es obligatoria' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_entity
  FROM public.organization_entities
  WHERE id = p_entity_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La entidad organizativa no existe o ya fue eliminada'
      USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('delete_organization_entity:' || v_entity.id::text, 0)
  );

  WITH RECURSIVE subtree AS (
    SELECT id
    FROM public.organization_entities
    WHERE id = p_entity_id
    UNION ALL
    SELECT oe.id
    FROM public.organization_entities oe
    JOIN subtree s ON oe.parent_id = s.id
  )
  SELECT coalesce(array_agg(id), ARRAY[]::uuid[])
    INTO v_entity_ids
  FROM subtree;

  PERFORM 1
  FROM public.organization_entities
  WHERE id = ANY(v_entity_ids)
  FOR UPDATE;

  SELECT coalesce(array_agg(id), ARRAY[]::uuid[])
    INTO v_role_ids
  FROM public.company_client_roles
  WHERE organization_entity_id = ANY(v_entity_ids);

  DELETE FROM public.entity_user_access
  WHERE organization_entity_id = ANY(v_entity_ids)
     OR company_client_role_id = ANY(v_role_ids);

  DELETE FROM public.company_client_invitations
  WHERE organization_entity_id = ANY(v_entity_ids)
     OR company_client_role_id = ANY(v_role_ids);

  PERFORM set_config(
    'app.organization_entity_deletion_ids',
    array_to_string(v_entity_ids, ','),
    true
  );

  DELETE FROM public.company_client_role_permissions
  WHERE company_client_role_id = ANY(v_role_ids);

  DELETE FROM public.company_client_roles
  WHERE id = ANY(v_role_ids);

  UPDATE public.organization_areas
  SET parent_area_id = NULL
  WHERE organization_entity_id = ANY(v_entity_ids)
    AND parent_area_id IS NOT NULL;

  DELETE FROM public.organization_jobs
  WHERE organization_entity_id = ANY(v_entity_ids);

  DELETE FROM public.candidates
  WHERE organization_entity_id = ANY(v_entity_ids);

  DELETE FROM public.organization_entities
  WHERE id = p_entity_id;

  RETURN jsonb_build_object(
    'status', 'DELETED',
    'entity_id', v_entity.id,
    'entity_name', v_entity.name,
    'company_client_id', v_entity.company_client_id,
    'deleted_entity_ids', to_jsonb(v_entity_ids)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_organization_entity(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_organization_entity(uuid) TO authenticated, service_role;
