import { supabase } from "@/lib/supabase"
import { todayIsoInCuba } from "@/utils/cuba-date"
import {
  fetchGeneratedDocuments,
  generateResolutionDocument,
  type DocumentGenerationResult,
} from "@/modules/document-generation"
import {
  fetchDocumentTemplateVersion,
  requiredVariableKeys,
  resolveDocumentTemplateVersion,
} from "@/modules/document-templates"
import {
  RESOLUTION_DOCUMENT_TYPE,
  type ResolutionContext,
  type CreateResolutionInput,
  type CreatedResolution,
  type ResolutionTemplateStatus,
  type ResolutionTemplateAvailability,
  type WorkerResolutionRow,
} from "../domain/entities"

/** Contexto resuelto automáticamente para el formulario de Resolución (§13/§16). */
export const fetchResolutionContext = async (input: {
  workerId?: string | null
  positionId: string
  resolutionDate?: string | null
  representativeAssignmentId?: string | null
  positionWorkContentId?: string | null
}): Promise<ResolutionContext> => {
  const params: Record<string, unknown> = {
    p_worker_id: input.workerId ?? null,
    p_position_id: input.positionId,
    p_resolution_date: input.resolutionDate ?? null,
    p_representative_assignment_id: input.representativeAssignmentId ?? null,
  }
  if (input.positionWorkContentId?.trim()) {
    params.p_position_work_content_id = input.positionWorkContentId.trim()
  }
  const { data, error } = await supabase.rpc("resolution_worker_context", params)
  if (error) throw error
  return data as ResolutionContext
}

/** Crea el registro histórico de la Resolución (snapshot) del evento laboral. */
export const createWorkerResolution = async (
  input: CreateResolutionInput
): Promise<CreatedResolution> => {
  const { data, error } = await supabase.rpc("create_worker_resolution", {
    p_worker_id: input.workerId,
    p_assignment_id: input.assignmentId,
    p_position_id: input.positionId,
    p_resolution_date: input.resolutionDate,
    p_representative_assignment_id: input.representativeAssignmentId ?? null,
    p_work_content_override: input.workContentOverride?.trim() || null,
    p_event_type: input.eventType ?? "HIRE",
  })
  if (error) throw error
  return data as CreatedResolution
}

/** Persiste las Funciones / contenido de trabajo en el Puesto (fuente de verdad). */
export const updatePositionWorkContent = async (
  positionId: string,
  workContent: string
): Promise<void> => {
  const { error } = await supabase.rpc("update_position_work_content", {
    p_position_id: positionId,
    p_work_content: workContent,
  })
  if (error) throw error
}

/** @deprecated Usar updatePositionWorkContent. Mantenido por compatibilidad. */
export const updateJobWorkContent = async (jobId: string, workContent: string): Promise<void> => {
  const { error } = await supabase.rpc("update_job_work_content", {
    p_job_id: jobId,
    p_work_content: workContent,
  })
  if (error) throw error
}

/** ¿Existe una plantilla RESOLUTION activa aplicable a la fecha? (nunca Contract). */
export const resolveResolutionTemplateAvailability = async (
  entityId: string,
  referenceDate: string | null
): Promise<ResolutionTemplateAvailability> => {
  if (!entityId) {
    return { status: "UNKNOWN", versionId: null, versionNumber: null, templateName: null }
  }
  // La vigencia la resuelve el dominio de plantillas: aquí no se compone ninguna consulta.
  const resolved = await resolveDocumentTemplateVersion(
    entityId,
    RESOLUTION_DOCUMENT_TYPE,
    referenceDate || todayIsoInCuba()
  )

  const status: ResolutionTemplateStatus =
    resolved.status === "RESOLVED" || resolved.status === "NONE" || resolved.status === "AMBIGUOUS"
      ? resolved.status
      : "UNKNOWN"

  return {
    status,
    versionId: resolved.version_id,
    versionNumber: resolved.version_number,
    templateName: resolved.template_name,
  }
}

/**
 * Variables realmente exigidas por la plantilla RESOLUTION aplicable (§42).
 * Se leen del análisis YA registrado de la versión, a través del dominio de plantillas: el
 * documento nunca se vuelve a analizar aquí.
 */
export const fetchResolutionRequiredVariables = async (
  versionId: string
): Promise<string[]> => {
  const version = await fetchDocumentTemplateVersion(versionId)
  return requiredVariableKeys(version?.analysis ?? null)
}

export interface ResolutionAutomationResult {
  generated: boolean
  skipped: boolean
  result: DocumentGenerationResult | null
}

/** Evita duplicados: no genera si ya existe un documento completado para la Resolución. */
export const ensureResolutionDocumentGenerated = async (
  resolutionId: string
): Promise<ResolutionAutomationResult> => {
  const existing = await fetchGeneratedDocuments({ resolutionId })
  if (existing.length > 0) return { generated: false, skipped: true, result: null }
  const result = await generateResolutionDocument(resolutionId)
  return { generated: result.success, skipped: false, result }
}

/** Resoluciones históricas del trabajador (todas permanecen, nunca se sobrescriben). */
export const fetchWorkerResolutions = async (workerId: string): Promise<WorkerResolutionRow[]> => {
  const { data, error } = await supabase
    .from("worker_resolutions")
    .select(
      "id, worker_id, position_id, resolution_date, job_name_snapshot, work_content_snapshot, status, worker_document_id, generated_at, created_at"
    )
    .eq("worker_id", workerId)
    .order("resolution_date", { ascending: false })
  if (error) throw error
  return (data as WorkerResolutionRow[]) || []
}
