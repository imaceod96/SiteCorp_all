-- ============================================================================
-- Migración: Permitir origen TRANSFERRED_FROM_CANDIDATE en worker_documents
--            y lectura de archivos transferidos desde el expediente del trabajador
-- ============================================================================
-- Contexto:
--   `public.hire_candidate` transfiere automáticamente al expediente del
--   trabajador los documentos `PRE_EMPLOYMENT_CHECK` y `CRIMINAL_RECORD`
--   subidos al candidato con `source = 'TRANSFERRED_FROM_CANDIDATE'`.
--   La restricción `worker_documents_source_check` solo permitía
--   `('MANUAL', 'GENERATED')`, provocando un error 400 (check_violation 23514)
--   al contratar a cualquier candidato que tuviera dichos documentos cargados.
--
--   Además, los archivos transferidos conservan su `storage_path` original bajo
--   `candidates/<candidate_id>/...` en el bucket `documents`. Se habilita una
--   política de solo lectura en `storage.objects` para que los usuarios con
--   acceso documental al trabajador puedan consultar/descargar esos archivos
--   sin requerir permisos sobre la bolsa de candidatos.
-- ============================================================================

-- 1. Ampliar la restricción de origen en `public.worker_documents`
ALTER TABLE public.worker_documents
  DROP CONSTRAINT IF EXISTS worker_documents_source_check;

ALTER TABLE public.worker_documents
  ADD CONSTRAINT worker_documents_source_check
  CHECK (
    source = ANY (
      ARRAY[
        'MANUAL'::text,
        'GENERATED'::text,
        'TRANSFERRED_FROM_CANDIDATE'::text
      ]
    )
  );

-- 2. Resolver la entidad del trabajador cuando un archivo en `candidates/...`
--    está vinculado a `public.worker_documents` por transferencia.
CREATE OR REPLACE FUNCTION public.transferred_worker_storage_object_entity(object_name text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
  SELECT w.organization_entity_id
  FROM public.worker_documents wd
  JOIN public.workers w ON w.id = wd.worker_id
  WHERE wd.storage_path = object_name
    AND wd.source = 'TRANSFERRED_FROM_CANDIDATE'
  ORDER BY wd.created_at DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.transferred_worker_storage_object_entity(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transferred_worker_storage_object_entity(text) TO authenticated;

-- 3. Política de solo lectura en Storage para archivos transferidos al expediente laboral
DROP POLICY IF EXISTS worker_transferred_docs_objects_select ON storage.objects;

CREATE POLICY worker_transferred_docs_objects_select
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'documents'::text
  AND public.transferred_worker_storage_object_entity(name) IS NOT NULL
  AND (
    public.can_access_entity(public.transferred_worker_storage_object_entity(name), 'worker_documents.view'::text)
    OR public.can_access_entity(public.transferred_worker_storage_object_entity(name), 'worker_documents.manage'::text)
    OR public.can_access_entity(public.transferred_worker_storage_object_entity(name), 'workers.view'::text)
    OR public.can_access_entity(public.transferred_worker_storage_object_entity(name), 'workers.manage'::text)
  )
);
