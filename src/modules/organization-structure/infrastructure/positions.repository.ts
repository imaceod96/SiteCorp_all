import { supabase } from "@/lib/supabase"
import type { PositionModeTransitionImpact, WorkerFirstShiftInput } from "../domain/entities"

/**
 * Estructura organizativa — Repositorio de puestos (infraestructura).
 *
 * Lecturas del puesto con su jerarquía (Área → Cargo → Puesto) que necesitan las pantallas
 * del expediente para mostrar dónde se ubica una persona sin componer la consulta.
 *
 * La consulta, el `select` embebido y los valores por defecto son EXACTAMENTE los que ya
 * usaba la aplicación.
 */

/** Ubicación de un puesto en la estructura: nombre del área y del cargo. */
export interface PositionHierarchyEntry {
  area: string
  job: string
}

interface PositionHierarchyArea {
  name: string | null
}

interface PositionHierarchyJob {
  name: string | null
  area: PositionHierarchyArea | PositionHierarchyArea[] | null
}

interface PositionHierarchyRow {
  id: string
  job: PositionHierarchyJob | PositionHierarchyJob[] | null
}

/** Jerarquía (área y cargo) de TODOS los puestos de la entidad, por puesto. */
export async function fetchEntityPositionHierarchy(
  entityId: string
): Promise<Record<string, PositionHierarchyEntry>> {
  const { data, error } = await supabase
    .from("organization_positions")
    .select("id,job:organization_jobs(name,area:organization_areas(name))")
    .eq("organization_entity_id", entityId)
  if (error) throw error

  const hierarchy: Record<string, PositionHierarchyEntry> = {}
  for (const item of (data || []) as PositionHierarchyRow[]) {
    const job = Array.isArray(item.job) ? item.job[0] : item.job
    const area = Array.isArray(job?.area) ? job.area[0] : job?.area
    hierarchy[item.id] = { area: area?.name || "—", job: job?.name || "—" }
  }
  return hierarchy
}

/** Forma cruda del puesto devuelta por PostgREST: su cargo viene incrustado. */
export interface ConfigurationPositionRow {
  id: string
  organization_entity_id: string
  job_id: string
  code?: string | null
  name: string
  description: string | null
  work_content: string | null
  position_order: number
  is_active: boolean
  created_at: string
  updated_at: string
  authorized_quantity: number
  work_location: string | null
  daily_hours: number | null
  weekly_hours: number | null
  monthly_hours: number | null
  break_minutes: number | null
  schedule_notes: string | null
  schedule_mode?: "REGULAR" | "ROTATIVO" | null
  shift_start_time?: string | null
  shift_end_time?: string | null
  excess_percent?: number | null
  job: {
    id: string
    name: string
    code?: string | null
    hierarchy_order?: number
    is_active: boolean
    area_id: string
    occupational_category_id: string | null
    area: { id: string; name: string; code?: string | null; hierarchy_order?: number } | null
    salary_group: { id: string; salary_scale_id: string; sequence_number: number } | null
  } | null
}

/** Puestos de la entidad con su cargo, su área y su grupo salarial. */
export async function selectConfigurationPositionRows(
  entityId: string
): Promise<ConfigurationPositionRow[]> {
  const { data, error } = await supabase
    .from("organization_positions")
    .select(`
      *,
      job:organization_jobs(
        id,
        name,
        hierarchy_order,
        is_active,
        area_id,
        occupational_category_id,
        area:organization_areas(id, name, hierarchy_order),
        salary_group:salary_groups(id, salary_scale_id, sequence_number)
      )
    `)
    .eq("organization_entity_id", entityId)
    .order("position_order", { ascending: true })
    .order("name", { ascending: true })

  if (error) throw error
  const rows = (data as ConfigurationPositionRow[]) || []
  return rows.sort(
    (a, b) =>
      (a.job?.area?.hierarchy_order ?? Number.MAX_SAFE_INTEGER) -
        (b.job?.area?.hierarchy_order ?? Number.MAX_SAFE_INTEGER) ||
      (a.job?.area?.name || "").localeCompare(b.job?.area?.name || "") ||
      (a.job?.hierarchy_order ?? Number.MAX_SAFE_INTEGER) -
        (b.job?.hierarchy_order ?? Number.MAX_SAFE_INTEGER) ||
      (a.job?.name || "").localeCompare(b.job?.name || "") ||
      (a.position_order ?? 0) - (b.position_order ?? 0) ||
      a.name.localeCompare(b.name)
  )
}

/** Versión ligera de puestos sin re-anidar cargo/área/grupo (el caso de uso los hidrata en memoria). */
export async function selectConfigurationPositionBaseRows(
  entityId: string
): Promise<Omit<ConfigurationPositionRow, "job">[]> {
  const { data, error } = await supabase
    .from("organization_positions")
    .select(
      "id, organization_entity_id, job_id, name, description, work_content, position_order, is_active, created_at, updated_at, authorized_quantity, work_location, daily_hours, weekly_hours, monthly_hours, break_minutes, schedule_notes, schedule_mode, shift_start_time, shift_end_time, excess_percent"
    )
    .eq("organization_entity_id", entityId)
    .order("position_order", { ascending: true })
    .order("name", { ascending: true })

  if (error) throw error
  return (data as Omit<ConfigurationPositionRow, "job">[]) || []
}

function toPositionRepositoryError(error: unknown, fallback: string): Error {
  if (error instanceof Error) return error
  if (error && typeof error === "object") {
    const record = error as { message?: unknown; details?: unknown; hint?: unknown }
    const parts = [record.message, record.details, record.hint]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    if (parts.length > 0) {
      return new Error(parts.join(" — "))
    }
  }
  return new Error(fallback)
}

/**
 * Alta o edición de un puesto con su horario habitual en UNA sola operación atómica:
 * la RPC `save_position_with_schedule` escribe el puesto y reemplaza sus segmentos de
 * horario. Exige el cargo completo (readiness contractual) y `staffing.manage`.
 */
export async function savePositionWithSchedule(input: {
  entityId: string
  positionId: string | null
  jobId: string
  name: string
  description: string | null
  workContent?: string | null
  authorizedQuantity: number
  workLocation: string | null
  dailyHours: number | null
  weeklyHours: number | null
  monthlyHours: number | null
  breakMinutes: number | null
  scheduleNotes: string | null
  segments: { day_of_week: number; start_time: string; end_time: string; display_order: number }[]
  scheduleMode?: "REGULAR" | "ROTATIVO"
  shiftStartTime?: string | null
  shiftEndTime?: string | null
  excessPercent?: number | null
  modeTransitionConfirmed?: boolean
  workerFirstShifts?: WorkerFirstShiftInput[] | null
  rotationEffectiveFrom?: string | null
}): Promise<void> {
  const { error } = await supabase.rpc("save_position_with_schedule", {
    p_entity_id: input.entityId,
    p_position_id: input.positionId,
    p_job_id: input.jobId,
    p_name: input.name,
    p_description: input.description,
    p_authorized_quantity: input.authorizedQuantity,
    p_work_location: input.workLocation,
    p_daily_hours: input.dailyHours,
    p_weekly_hours: input.weeklyHours,
    p_monthly_hours: input.monthlyHours,
    p_break_minutes: input.breakMinutes,
    p_schedule_notes: input.scheduleNotes,
    p_segments: input.segments,
    p_work_content: input.workContent ?? null,
    p_schedule_mode: input.scheduleMode ?? "REGULAR",
    p_shift_start_time: input.shiftStartTime ?? null,
    p_shift_end_time: input.shiftEndTime ?? null,
    p_excess_percent: input.excessPercent ?? 25,
    p_mode_transition_confirmed: input.modeTransitionConfirmed ?? false,
    p_worker_first_shifts: input.workerFirstShifts ?? null,
    p_rotation_effective_from: input.rotationEffectiveFrom ?? null,
  })

  if (error) throw toPositionRepositoryError(error, "Error al guardar el puesto")
}

/** Versiones históricas de rotación de un puesto (`position_rotation_versions`). */
export async function fetchPositionRotationVersions(
  positionId: string
): Promise<
  {
    id: string
    effective_from: string
    effective_to: string | null
    authorized_quantity: number
    shift_start_time: string
    shift_end_time: string
    initial_plaza: number
  }[]
> {
  const { data, error } = await supabase
    .from("position_rotation_versions")
    .select("id, effective_from, effective_to, authorized_quantity, shift_start_time, shift_end_time, initial_plaza")
    .eq("position_id", positionId)
    .order("effective_from", { ascending: true })
  if (error) throw toPositionRepositoryError(error, "No se pudo consultar el historial de rotación")
  return (data || []) as {
    id: string
    effective_from: string
    effective_to: string | null
    authorized_quantity: number
    shift_start_time: string
    shift_end_time: string
    initial_plaza: number
  }[]
}

export interface PositionRotationOccupiedWorker {
  assignmentId: string
  plazaNumber: number
  workerName: string
}

export interface PositionRotationGuardData {
  hasVersions: boolean
  latestEffectiveFrom: string | null
  versions: {
    id: string
    effective_from: string
    effective_to: string | null
    authorized_quantity: number
    shift_start_time: string
    shift_end_time: string
    initial_plaza: number
  }[]
  occupiedWorkers: PositionRotationOccupiedWorker[]
}

/** Carga versiones de rotación y plazas ocupadas por trabajadores activos de un puesto ROTATIVO. */
export async function fetchPositionRotationGuardData(
  positionId: string
): Promise<PositionRotationGuardData> {
  const [versions, assignRes] = await Promise.all([
    fetchPositionRotationVersions(positionId),
    supabase
      .from("worker_position_assignments")
      .select("id, plaza_number, worker:workers(first_name, first_surname, second_surname, employment_status)")
      .eq("position_id", positionId)
      .eq("is_current", true)
      .is("end_date", null),
  ])
  if (assignRes.error) {
    throw toPositionRepositoryError(
      assignRes.error,
      "No se pudieron consultar las plazas ocupadas del puesto"
    )
  }

  type Row = {
    id: string
    plaza_number: number | null
    worker:
      | {
          first_name: string | null
          first_surname: string | null
          second_surname: string | null
          employment_status?: string | null
        }
      | {
          first_name: string | null
          first_surname: string | null
          second_surname: string | null
          employment_status?: string | null
        }[]
      | null
  }

  const occupiedWorkers: PositionRotationOccupiedWorker[] = []
  for (const row of ((assignRes.data as unknown as Row[] | null) || [])) {
    const w = Array.isArray(row.worker) ? row.worker[0] : row.worker
    if (w?.employment_status && w.employment_status !== "active") continue
    if (typeof row.plaza_number === "number" && row.plaza_number > 0) {
      const workerName =
        [w?.first_name, w?.first_surname, w?.second_surname].filter(Boolean).join(" ") ||
        "Trabajador"
      occupiedWorkers.push({
        assignmentId: row.id,
        plazaNumber: row.plaza_number,
        workerName,
      })
    }
  }
  occupiedWorkers.sort((a, b) => a.plazaNumber - b.plazaNumber || a.workerName.localeCompare(b.workerName))

  const latestEffectiveFrom =
    versions.length > 0
      ? versions.reduce(
          (max, v) => (v.effective_from.slice(0, 10) > max ? v.effective_from.slice(0, 10) : max),
          versions[0].effective_from.slice(0, 10)
        )
      : null

  return {
    hasVersions: versions.some((v) => !v.effective_to),
    latestEffectiveFrom,
    versions,
    occupiedWorkers,
  }
}

/** Obtiene el impacto de cambiar la modalidad REGULAR <-> ROTATIVO de un puesto (A8). */
export async function fetchPositionModeTransitionImpact(
  positionId: string
): Promise<PositionModeTransitionImpact> {
  const { data, error } = await supabase.rpc("get_position_mode_transition_impact", {
    p_position_id: positionId,
  })
  if (error) {
    throw toPositionRepositoryError(error, "No se pudo consultar el impacto del cambio de modalidad")
  }
  return data as PositionModeTransitionImpact
}

/** Activa o desactiva un puesto: los puestos nunca se eliminan. */
export async function setOrganizationPositionActive(
  positionId: string,
  isActive: boolean
): Promise<void> {
  const { error } = await supabase
    .from("organization_positions")
    .update({ is_active: isActive })
    .eq("id", positionId)

  if (error) throw toPositionRepositoryError(error, "Error al actualizar el estado del puesto")
}
