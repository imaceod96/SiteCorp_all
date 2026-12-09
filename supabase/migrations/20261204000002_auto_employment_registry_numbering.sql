-- ============================================================================
-- Migración: 20261204000002_auto_employment_registry_numbering.sql
-- Descripción:
--   Numeración automática, consecutiva e independiente por entidad para el
--   Registro de Altas y Bajas (`public.worker_employment_periods`):
--     * Número de alta (`hire_number`): consecutivo 1, 2, 3... por entidad
--       según orden de alta, asignado automáticamente al crear el período.
--     * Número de baja (`separation_number`): consecutivo independiente
--       1, 2, 3... por entidad según orden de baja, asignado automáticamente
--       cuando el período pasa a estado `CLOSED`.
--     * Ambos números son inmutables (no editables) y generados por funciones
--       propias de numeración en base de datos sin dependencias externas.
-- ============================================================================

-- 1. Tabla interna de contadores consecutivos independientes por entidad
CREATE TABLE IF NOT EXISTS public.entity_employment_registry_counters (
  organization_entity_id uuid PRIMARY KEY
    REFERENCES public.organization_entities(id) ON DELETE CASCADE,
  last_hire_number bigint NOT NULL DEFAULT 0 CHECK (last_hire_number >= 0),
  last_separation_number bigint NOT NULL DEFAULT 0 CHECK (last_separation_number >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.entity_employment_registry_counters ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.entity_employment_registry_counters FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.entity_employment_registry_counters TO service_role;

-- 2. Funciones propias de numeración consecutiva independiente por entidad
CREATE OR REPLACE FUNCTION public.next_employment_hire_number(p_entity_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_next bigint;
BEGIN
  IF p_entity_id IS NULL THEN
    RAISE EXCEPTION 'organization_entity_id es obligatorio para generar el número de alta';
  END IF;

  INSERT INTO public.entity_employment_registry_counters (
    organization_entity_id,
    last_hire_number,
    last_separation_number,
    updated_at
  )
  VALUES (p_entity_id, 1, 0, now())
  ON CONFLICT (organization_entity_id)
  DO UPDATE SET
    last_hire_number = public.entity_employment_registry_counters.last_hire_number + 1,
    updated_at = now()
  RETURNING last_hire_number INTO v_next;

  RETURN v_next::text;
END;
$$;

REVOKE ALL ON FUNCTION public.next_employment_hire_number(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_employment_hire_number(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.next_employment_separation_number(p_entity_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_next bigint;
BEGIN
  IF p_entity_id IS NULL THEN
    RAISE EXCEPTION 'organization_entity_id es obligatorio para generar el número de baja';
  END IF;

  INSERT INTO public.entity_employment_registry_counters (
    organization_entity_id,
    last_hire_number,
    last_separation_number,
    updated_at
  )
  VALUES (p_entity_id, 0, 1, now())
  ON CONFLICT (organization_entity_id)
  DO UPDATE SET
    last_separation_number = public.entity_employment_registry_counters.last_separation_number + 1,
    updated_at = now()
  RETURNING last_separation_number INTO v_next;

  RETURN v_next::text;
END;
$$;

REVOKE ALL ON FUNCTION public.next_employment_separation_number(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_employment_separation_number(uuid) TO service_role;

-- 3. Desactivar temporalmente triggers/índices nuevos si se re-ejecuta y normalizar históricos
DROP TRIGGER IF EXISTS trg_wep_auto_assign_registry_numbers ON public.worker_employment_periods;
DROP TRIGGER IF EXISTS trg_wep_sync_separation_number_to_movement ON public.worker_employment_periods;
DROP INDEX IF EXISTS public.uq_wep_entity_hire_number;
DROP INDEX IF EXISTS public.uq_wep_entity_separation_number;

-- 3.1 Reasignación consecutiva de números de alta (1..N por entidad)
WITH numbered_hires AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY organization_entity_id
      ORDER BY hire_date ASC, created_at ASC, id ASC
    )::text AS seq_hire_number
  FROM public.worker_employment_periods
)
UPDATE public.worker_employment_periods wep
SET hire_number = nh.seq_hire_number
FROM numbered_hires nh
WHERE wep.id = nh.id;

-- 3.2 Limpiar número de baja en períodos no cerrados
UPDATE public.worker_employment_periods
SET separation_number = NULL
WHERE status <> 'CLOSED'
  AND separation_number IS NOT NULL;

-- 3.3 Reasignación consecutiva independiente de números de baja (1..M por entidad)
WITH numbered_separations AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY organization_entity_id
      ORDER BY COALESCE(separation_date, hire_date) ASC, updated_at ASC, id ASC
    )::text AS seq_separation_number
  FROM public.worker_employment_periods
  WHERE status = 'CLOSED'
)
UPDATE public.worker_employment_periods wep
SET separation_number = ns.seq_separation_number
FROM numbered_separations ns
WHERE wep.id = ns.id;

-- 3.4 Inicializar contadores por entidad con el máximo actual de altas y bajas
INSERT INTO public.entity_employment_registry_counters (
  organization_entity_id,
  last_hire_number,
  last_separation_number,
  updated_at
)
SELECT
  organization_entity_id,
  COUNT(*)::bigint AS last_hire_number,
  COUNT(*) FILTER (WHERE status = 'CLOSED')::bigint AS last_separation_number,
  now()
FROM public.worker_employment_periods
GROUP BY organization_entity_id
ON CONFLICT (organization_entity_id)
DO UPDATE SET
  last_hire_number = GREATEST(
    public.entity_employment_registry_counters.last_hire_number,
    EXCLUDED.last_hire_number
  ),
  last_separation_number = GREATEST(
    public.entity_employment_registry_counters.last_separation_number,
    EXCLUDED.last_separation_number
  ),
  updated_at = now();

-- 4. Índices de unicidad por entidad (altas y bajas independientes)
CREATE UNIQUE INDEX IF NOT EXISTS uq_wep_entity_hire_number
  ON public.worker_employment_periods (organization_entity_id, hire_number)
  WHERE hire_number IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_wep_entity_separation_number
  ON public.worker_employment_periods (organization_entity_id, separation_number)
  WHERE separation_number IS NOT NULL;

-- 5. Trigger BEFORE INSERT OR UPDATE: asignación automática e inmutabilidad
CREATE OR REPLACE FUNCTION public.trg_fn_wep_auto_assign_registry_numbers()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Siempre asignar consecutivo propio de alta
    NEW.hire_number := public.next_employment_hire_number(NEW.organization_entity_id);

    -- Si se inserta ya cerrado, asignar también consecutivo independiente de baja
    IF NEW.status = 'CLOSED' THEN
      NEW.separation_number := public.next_employment_separation_number(NEW.organization_entity_id);
    ELSE
      NEW.separation_number := NULL;
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  -- El número de alta es inmutable una vez asignado
  IF nullif(btrim(coalesce(OLD.hire_number, '')), '') IS NOT NULL THEN
    NEW.hire_number := OLD.hire_number;
  ELSE
    NEW.hire_number := public.next_employment_hire_number(NEW.organization_entity_id);
  END IF;

  -- El número de baja se asigna automáticamente al cerrarse el período y luego es inmutable
  IF NEW.status = 'CLOSED' THEN
    IF nullif(btrim(coalesce(OLD.separation_number, '')), '') IS NOT NULL THEN
      NEW.separation_number := OLD.separation_number;
    ELSE
      NEW.separation_number := public.next_employment_separation_number(NEW.organization_entity_id);
    END IF;
  ELSE
    NEW.separation_number := NULL;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_wep_auto_assign_registry_numbers
  BEFORE INSERT OR UPDATE ON public.worker_employment_periods
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_wep_auto_assign_registry_numbers();

-- 6. Bloquear edición manual en las RPC heredadas (numeración 100% automática)
CREATE OR REPLACE FUNCTION public.update_worker_employment_period_hire_number(
  p_period_id uuid,
  p_hire_number text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
BEGIN
  RAISE EXCEPTION 'El número de alta se asigna automáticamente de forma consecutiva y no es editable.'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.update_worker_employment_period_hire_number(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_worker_employment_period_hire_number(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_worker_employment_period_separation_number(
  p_period_id uuid,
  p_separation_number text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
BEGIN
  RAISE EXCEPTION 'El número de baja se asigna automáticamente de forma consecutiva y no es editable.'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.update_worker_employment_period_separation_number(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_worker_employment_period_separation_number(uuid, text) TO authenticated, service_role;
