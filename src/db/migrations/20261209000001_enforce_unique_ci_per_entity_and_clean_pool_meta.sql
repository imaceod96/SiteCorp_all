-- =============================================================================
-- Migración: Unicidad de Carnet de Identidad por entidad y saneamiento de
--            `public.candidate_pool_metadata`
--
-- Problema raíz corregido:
--   1. Al asignar un candidato desde la Bolsa Global de SiteCorp a una entidad
--      perteneciente a otro cliente (`company_client_id`), se creaba la fila del
--      candidato en el cliente destino pero se guardaban TODOS los `entity_ids`
--      (de ambos clientes) en `candidate_pool_metadata` de ambas filas.
--   2. Al abrir la entidad destino, la consulta de Candidatos / Contrataciones
--      unía la fila nativa (`organization_entity_id = entityId`) con la fila
--      extra referenciada en `candidate_pool_metadata.entity_ids` (del otro
--      cliente), mostrando a la misma persona duplicada.
--   3. Tampoco existía un índice único por `(organization_entity_id, CI)` en
--      `public.candidates` ni en `public.workers`.
--
-- Esta migración:
--   A. Limpia `public.candidate_pool_metadata`: sincroniza `company_client_id`
--      con `candidates.company_client_id` y elimina de `entity_ids` cualquier
--      entidad perteneciente a otro cliente (sin duplicados en el arreglo).
--   B. Instala un trigger `BEFORE INSERT OR UPDATE` en
--      `public.candidate_pool_metadata` que impide guardar entidades de otro
--      cliente en `entity_ids` o desalinear `company_client_id`.
--   C. Crea índices únicos parciales por `(organization_entity_id, btrim(identification))`
--      en `public.candidates` y `public.workers` para garantizar a nivel de
--      base de datos que nunca puedan coexistir dos personas con el mismo
--      Carnet de Identidad dentro de una misma entidad.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- A. Saneamiento de filas existentes en `public.candidate_pool_metadata`
-- -----------------------------------------------------------------------------
UPDATE public.candidate_pool_metadata AS cpm
SET
  company_client_id = c.company_client_id,
  organization_entity_id = COALESCE(
    (
      SELECT oe.id
      FROM public.organization_entities oe
      WHERE oe.id = cpm.organization_entity_id
        AND oe.company_client_id = c.company_client_id
    ),
    c.organization_entity_id
  ),
  entity_ids = COALESCE(
    (
      SELECT array_agg(ent_id ORDER BY first_pos)
      FROM (
        SELECT u.ent_id, MIN(u.ord) AS first_pos
        FROM unnest(cpm.entity_ids) WITH ORDINALITY AS u(ent_id, ord)
        JOIN public.organization_entities oe
          ON oe.id = u.ent_id
         AND oe.company_client_id = c.company_client_id
        GROUP BY u.ent_id
      ) dedup
    ),
    '{}'::uuid[]
  ),
  updated_at = now()
FROM public.candidates c
WHERE c.id = cpm.candidate_id;

-- -----------------------------------------------------------------------------
-- B. Trigger permanente de aislamiento por cliente en `candidate_pool_metadata`
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sanitize_candidate_pool_metadata()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_client_id uuid;
  v_candidate_entity_id uuid;
BEGIN
  SELECT c.company_client_id, c.organization_entity_id
  INTO v_client_id, v_candidate_entity_id
  FROM public.candidates c
  WHERE c.id = NEW.candidate_id;

  IF v_client_id IS NOT NULL THEN
    NEW.company_client_id := v_client_id;

    IF NEW.organization_entity_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.organization_entities oe
        WHERE oe.id = NEW.organization_entity_id
          AND oe.company_client_id = v_client_id
      ) THEN
        NEW.organization_entity_id := v_candidate_entity_id;
      END IF;
    ELSE
      NEW.organization_entity_id := v_candidate_entity_id;
    END IF;

    NEW.entity_ids := COALESCE(
      (
        SELECT array_agg(ent_id ORDER BY first_pos)
        FROM (
          SELECT u.ent_id, MIN(u.ord) AS first_pos
          FROM unnest(COALESCE(NEW.entity_ids, '{}'::uuid[])) WITH ORDINALITY AS u(ent_id, ord)
          JOIN public.organization_entities oe
            ON oe.id = u.ent_id
           AND oe.company_client_id = v_client_id
          GROUP BY u.ent_id
        ) dedup
      ),
      '{}'::uuid[]
    );
  ELSE
    NEW.entity_ids := COALESCE(NEW.entity_ids, '{}'::uuid[]);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sanitize_candidate_pool_metadata ON public.candidate_pool_metadata;
CREATE TRIGGER trg_sanitize_candidate_pool_metadata
  BEFORE INSERT OR UPDATE ON public.candidate_pool_metadata
  FOR EACH ROW
  EXECUTE FUNCTION public.sanitize_candidate_pool_metadata();

-- -----------------------------------------------------------------------------
-- C. Unicidad estricta de Carnet de Identidad por entidad en `candidates` y `workers`
-- -----------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS candidates_entity_ci_unique
  ON public.candidates (organization_entity_id, btrim(identification))
  WHERE organization_entity_id IS NOT NULL
    AND identification IS NOT NULL
    AND btrim(identification) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS workers_entity_ci_unique
  ON public.workers (organization_entity_id, btrim(identification))
  WHERE organization_entity_id IS NOT NULL
    AND identification IS NOT NULL
    AND btrim(identification) <> '';
