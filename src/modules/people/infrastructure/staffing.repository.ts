import { supabase } from "@/lib/supabase"
import { todayIsoInCuba } from "@/utils/cuba-date"
import { selectColumn, selectQuery } from "@/integrations/supabase/schema-target"
import {
  fetchEntityPoolCandidateOverrides,
  resolveEntityCompanyClientId,
} from "./candidate-pool-meta"
import { EMPLOYMENT_STATUS } from "../domain/entities"
import { deduplicateEntityCandidatesByCi } from "../domain/rules"
import type {
  ContractTypeOption,
  EmploymentLink,
  EntityOccupancy,
  HireablePerson,
  PositionOccupant,
  SeparationReason,
  StaffingPosition,
  StaffingWorkerRow,
  WorkerIdentity,
} from "../domain/entities"

/**
 * Personas — Repositorio de plantilla para los flujos de personal (infraestructura).
 *
 * Lecturas compartidas por la contratación, las transiciones laborales y la Plantilla
 * operativa: puestos con su estructura, trabajadores con su trayectoria de puestos,
 * ocupación vigente de la entidad, personas candidatas con su vínculo laboral, tipos de
 * contrato, identidad del trabajador y motivos de baja.
 *
 * Antes cada diálogo repetía estas consultas (y la normalización de las relaciones
 * embebidas de PostgREST, que llegan como objeto o como arreglo). Aquí viven una sola vez
 * con EXACTAMENTE las mismas columnas, ordenación y ámbito (`organization_entity_id`
 * + RLS por `company_client_id`) que ya usaban las pantallas.
 */

interface RawJobRow {
  id: string
  name: string
  hierarchy_order?: number
  is_active?: boolean
  area_id?: string | null
  is_cuadro?: boolean
  is_principal_specialist?: boolean
  area:
    | { id: string | null; name: string | null; hierarchy_order?: number }[]
    | { id: string | null; name: string | null; hierarchy_order?: number }
    | null
  salary_group:
    | { id: string; salary_scale_id: string; sequence_number: number }[]
    | { id: string; salary_scale_id: string; sequence_number: number }
    | null
  occupational_category: { id: string | null; name: string | null; code: string | null }[] | { id: string | null; name: string | null; code: string | null } | null
}

interface RawPositionRow {
  id: string
  name: string
  code?: string | null
  position_order?: number
  is_active: boolean
  job_id?: string | null
  authorized_quantity?: number
  work_location?: string | null
  daily_hours?: number | null
  weekly_hours?: number | null
  monthly_hours?: number | null
  break_minutes?: number | null
  schedule_notes?: string | null
  schedule_mode?: "REGULAR" | "ROTATIVO" | null
  shift_start_time?: string | null
  shift_end_time?: string | null
  excess_percent?: number | null
  job: RawJobRow | RawJobRow[] | null
}

const firstOrSelf = <T>(value: T[] | T | null): T | null =>
  Array.isArray(value) ? value[0] ?? null : value

/** Normaliza la fila cruda de PostgREST al modelo de lectura del dominio. */
const toStaffingPosition = (row: RawPositionRow): StaffingPosition => {
  const job = firstOrSelf(row.job)
  const area = job ? firstOrSelf(job.area) : null
  const occupationalCategory = job ? firstOrSelf(job.occupational_category) : null
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    is_active: row.is_active,
    authorized_quantity: row.authorized_quantity ?? 0,
    work_location: row.work_location ?? null,
    daily_hours: row.daily_hours ?? null,
    weekly_hours: row.weekly_hours ?? null,
    monthly_hours: row.monthly_hours ?? null,
    break_minutes: row.break_minutes ?? null,
    schedule_notes: row.schedule_notes ?? null,
    schedule_mode: row.schedule_mode ?? "REGULAR",
    shift_start_time: row.shift_start_time ?? null,
    shift_end_time: row.shift_end_time ?? null,
    excess_percent: row.excess_percent ?? null,
    job: job
      ? {
          id: job.id,
          name: job.name,
          is_cuadro: job.is_cuadro,
          is_principal_specialist: job.is_principal_specialist,
          area: area ? { id: area.id ?? "", name: area.name ?? "" } : null,
          salary_group: firstOrSelf(job.salary_group),
          occupational_category: occupationalCategory
            ? { id: occupationalCategory.id ?? "", name: occupationalCategory.name ?? "", code: occupationalCategory.code ?? "" }
            : null,
        }
      : null,
  }
}

const POSITION_COLUMNS = `id, name, position_order, is_active, authorized_quantity,
   work_location, daily_hours, weekly_hours, monthly_hours, break_minutes, schedule_notes,
   schedule_mode, shift_start_time, shift_end_time, excess_percent,
   job:organization_jobs(
     id, name, hierarchy_order, is_active, area_id, is_cuadro, is_principal_specialist,
     area:organization_areas(id, name, hierarchy_order),
     salary_group:salary_groups(id, salary_scale_id, sequence_number),
     occupational_category:occupational_categories(id, name, code)
   )`

/** Puestos de la entidad con su cargo, área y grupo salarial, ordenados por área → cargo → puesto. */
export async function fetchEntityStaffingPositions(
  entityId: string,
  options: { onlyActive?: boolean } = {}
): Promise<StaffingPosition[]> {
  let query = supabase
    .from("organization_positions")
    .select(POSITION_COLUMNS)
    .eq("organization_entity_id", entityId)

  if (options.onlyActive) query = query.eq("is_active", true)

  const { data, error } = await query
    .order("position_order", { ascending: true })
    .order("name", { ascending: true })
  if (error) throw error

  const rawRows = (data as RawPositionRow[] | null) || []
  rawRows.sort((a, b) => {
    const jobA = firstOrSelf(a.job)
    const jobB = firstOrSelf(b.job)
    const areaA = jobA ? firstOrSelf(jobA.area) : null
    const areaB = jobB ? firstOrSelf(jobB.area) : null

    return (
      (areaA?.hierarchy_order ?? Number.MAX_SAFE_INTEGER) -
        (areaB?.hierarchy_order ?? Number.MAX_SAFE_INTEGER) ||
      (areaA?.name || "").localeCompare(areaB?.name || "") ||
      (jobA?.hierarchy_order ?? Number.MAX_SAFE_INTEGER) -
        (jobB?.hierarchy_order ?? Number.MAX_SAFE_INTEGER) ||
      (jobA?.name || "").localeCompare(jobB?.name || "") ||
      (a.position_order ?? 0) - (b.position_order ?? 0) ||
      a.name.localeCompare(b.name)
    )
  })

  return rawRows.map(toStaffingPosition)
}

interface RawStaffingAssignmentRow {
  id: string
  position_id: string
  start_date: string
  end_date: string | null
  is_current: boolean
  plaza_number?: number | null
  first_shift_date?: string | null
  first_shift_time?: string | null
  position: RawPositionRow | RawPositionRow[] | null
}

interface RawStaffingWorkerRow {
  id: string
  code: string
  first_name: string
  first_surname: string
  second_surname: string | null
  identification: string
  hire_date: string
  employment_start_date: string | null
  employment_status: string
  birth_date: string | null
  gender_id: string | null
  marital_status_id: string | null
  education_level_id: string | null
  specialty: string | null
  has_masters_degree: boolean | null
  has_doctorate_degree: boolean | null
  profession_or_trade: string | null
  skin_color_id: string | null
  address: string | null
  province: string | null
  municipality: string | null
  phone: string | null
  email: string | null
  assignments: RawStaffingAssignmentRow[] | RawStaffingAssignmentRow | null
}

/**
 * Columnas de la Plantilla operativa: la fila del trabajador con su trayectoria de puestos
 * (puesto → cargo → área y grupo salarial). Es EXACTAMENTE la consulta que ya usaba la
 * pantalla, con las mismas columnas y la misma ordenación.
 */
const STAFFING_WORKER_COLUMNS = `id, code, first_name, first_surname, second_surname, identification,
   hire_date, employment_start_date, employment_status,
   birth_date, gender_id, marital_status_id, education_level_id, specialty,
   has_masters_degree, has_doctorate_degree, profession_or_trade, skin_color_id,
   address, province, municipality, phone, email,
   assignments:worker_position_assignments(
     id, position_id, start_date, end_date, is_current,
     plaza_number, first_shift_date, first_shift_time,
     position:organization_positions(
       id, name, is_active, job_id, schedule_mode, shift_start_time, shift_end_time, excess_percent,
       job:organization_jobs(
         id, name, is_active, area_id,
         area:organization_areas(id, name),
         salary_group:salary_groups(id, salary_scale_id, sequence_number),
         occupational_category:occupational_categories(id, name, code)
       )
     )
   )`

const toStaffingWorker = (row: RawStaffingWorkerRow): StaffingWorkerRow => ({
  id: row.id,
  code: row.code,
  first_name: row.first_name,
  first_surname: row.first_surname,
  second_surname: row.second_surname ?? null,
  identification: row.identification,
  hire_date: row.hire_date,
  employment_start_date: row.employment_start_date ?? null,
  employment_status: row.employment_status,
  birth_date: row.birth_date ?? null,
  gender_id: row.gender_id ?? null,
  marital_status_id: row.marital_status_id ?? null,
  education_level_id: row.education_level_id ?? null,
  specialty: row.specialty ?? null,
  has_masters_degree: row.has_masters_degree ?? null,
  has_doctorate_degree: row.has_doctorate_degree ?? null,
  profession_or_trade: row.profession_or_trade ?? null,
  skin_color_id: row.skin_color_id ?? null,
  address: row.address ?? null,
  province: row.province ?? null,
  municipality: row.municipality ?? null,
  phone: row.phone ?? null,
  email: row.email ?? null,
  assignments: (Array.isArray(row.assignments) ? row.assignments : []).map((assignment) => {
    const position = firstOrSelf(assignment.position)
    return {
      id: assignment.id,
      position_id: assignment.position_id,
      start_date: assignment.start_date,
      end_date: assignment.end_date,
      is_current: assignment.is_current,
      plaza_number: assignment.plaza_number ?? null,
      first_shift_date: assignment.first_shift_date ?? null,
      first_shift_time: assignment.first_shift_time ?? null,
      position: position ? toStaffingPosition(position) : null,
    }
  }),
})

/** Trabajadores de la entidad con su trayectoria de puestos, para la Plantilla operativa. */
export async function fetchEntityStaffingWorkers(
  entityId: string
): Promise<StaffingWorkerRow[]> {
  const { data, error } = await supabase
    .from("workers")
    .select(STAFFING_WORKER_COLUMNS)
    .eq("organization_entity_id", entityId)
    .order("created_at", { ascending: false })
  if (error) throw error

  return ((data as RawStaffingWorkerRow[] | null) || []).map(toStaffingWorker)
}

interface RawOccupancyWorkerRow {
  id: string
  code: string
  first_name: string
  first_surname: string
  second_surname: string | null
  hire_date?: string | null
  assignments:
    | { position_id: string; is_current: boolean; start_date?: string | null; end_date: string | null }[]
    | null
}

/**
 * Ocupación vigente: trabajadores ACTIVOS con asignación actual vigente hoy.
 */
export async function fetchEntityOccupancy(entityId: string): Promise<EntityOccupancy> {
  const today = todayIsoInCuba()
  const { data, error } = await supabase
    .from("workers")
    .select(
      `id, code, first_name, first_surname, second_surname, hire_date,
       assignments:worker_position_assignments(position_id, is_current, start_date, end_date)`
    )
    .eq("organization_entity_id", entityId)
    .eq("employment_status", EMPLOYMENT_STATUS.active)
  if (error) throw error

  const counts: Record<string, number> = {}
  const occupants: Record<string, PositionOccupant[]> = {}

  ;((data as RawOccupancyWorkerRow[] | null) || []).forEach((worker) => {
    if (worker.hire_date && worker.hire_date > today) return
    const name = [worker.first_name, worker.first_surname, worker.second_surname]
      .filter(Boolean)
      .join(" ")
    ;(worker.assignments || []).forEach((assignment) => {
      if (
        !assignment.is_current ||
        (assignment.start_date && assignment.start_date > today) ||
        (assignment.end_date && assignment.end_date < today)
      ) {
        return
      }
      counts[assignment.position_id] = (counts[assignment.position_id] || 0) + 1
      occupants[assignment.position_id] = [
        ...(occupants[assignment.position_id] || []),
        { workerId: worker.id, name, code: worker.code },
      ]
    })
  })

  return { counts, occupants }
}

interface RawHireablePersonRow {
  id: string
  first_name: string
  first_surname: string
  second_surname: string | null
  identification: string
  email: string | null
  phone: string | null
  organization_entity_id?: string | null
  tenant_id?: string | null
  created_at?: string | null
  updated_at?: string | null
  worker: EmploymentLink[] | EmploymentLink | null
}

/**
 * Personas candidatas de la entidad con su vínculo laboral. Una persona con vínculo
 * inactivo se reincorpora (no se crea otro expediente); con vínculo activo ya es
 * trabajadora y no se ofrece para contratar. La identidad de persona no se duplica.
 */
export async function fetchEntityHireablePeople(entityId: string): Promise<HireablePerson[]> {
  const entityCompanyClientId = await resolveEntityCompanyClientId(entityId)
  const selectFields = selectQuery(
    `id, first_name, first_surname, second_surname, identification, email, phone,
     organization_entity_id, created_at, updated_at, ${selectColumn("clientId")},
     worker:workers(id, code, employment_status)`
  )

  const [{ data, error }, overrides, { data: entityWorkersData }] = await Promise.all([
    supabase
      .from("candidates")
      .select(selectFields)
      .eq("organization_entity_id", entityId)
      .order("first_surname", { ascending: true })
      .order("first_name", { ascending: true }),
    fetchEntityPoolCandidateOverrides(entityId, entityCompanyClientId),
    supabase
      .from("workers")
      .select("id, code, employment_status, identification")
      .eq("organization_entity_id", entityId),
  ])
  if (error) throw error

  const workerByCi = new Map<string, EmploymentLink>()
  for (const w of (entityWorkersData as (EmploymentLink & { identification?: string | null })[] | null) ||
    []) {
    const ci = (w.identification ?? "").trim()
    if (!ci) continue
    const prev = workerByCi.get(ci)
    if (!prev || w.employment_status === EMPLOYMENT_STATUS.active) {
      workerByCi.set(ci, {
        id: w.id,
        code: w.code,
        employment_status: w.employment_status,
      })
    }
  }

  const baseRows = ((data as unknown as RawHireablePersonRow[] | null) || []).filter(
    (row) => !overrides.excludedCandidateIds.has(row.id)
  )
  const baseIds = new Set(baseRows.map((r) => r.id))
  const extraIds = overrides.assignedCandidateIds.filter((id) => !baseIds.has(id))

  let extraRows: RawHireablePersonRow[] = []
  if (extraIds.length > 0) {
    const { data: extraData } = await supabase
      .from("candidates")
      .select(selectFields)
      .in("id", extraIds)
      .order("first_surname", { ascending: true })
      .order("first_name", { ascending: true })
    const fetchedExtra = (extraData as unknown as RawHireablePersonRow[] | null) || []
    extraRows = entityCompanyClientId
      ? fetchedExtra.filter((row) => !row.tenant_id || row.tenant_id === entityCompanyClientId)
      : fetchedExtra
  }

  const normalized = [...baseRows, ...extraRows].map((row) => {
    const ci = (row.identification ?? "").trim()
    const resolvedWorker = firstOrSelf(row.worker) ?? (ci ? workerByCi.get(ci) ?? null : null)
    return {
      ...row,
      worker: resolvedWorker,
    }
  })

  return deduplicateEntityCandidatesByCi(normalized, entityId).map((row) => ({
    id: row.id,
    first_name: row.first_name,
    first_surname: row.first_surname,
    second_surname: row.second_surname,
    identification: row.identification,
    email: row.email,
    phone: row.phone,
    worker: row.worker,
  }))
}

/** Tipos de contrato activos, en el orden del catálogo. */
export async function fetchActiveContractTypes(): Promise<ContractTypeOption[]> {
  const { data, error } = await supabase
    .from("employment_contract_types")
    .select("id, name, code")
    .eq("is_active", true)
    .order("name", { ascending: true })
  if (error) throw error
  return (data as ContractTypeOption[] | null) || []
}

/** Identidad de la persona para los resúmenes contractuales de la reincorporación. */
export async function fetchWorkerIdentity(workerId: string): Promise<WorkerIdentity | null> {
  const { data, error } = await supabase
    .from("workers")
    .select("id, first_name, first_surname, second_surname, identification")
    .eq("id", workerId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null

  const row = data as {
    id: string
    first_name: string
    first_surname: string
    second_surname: string | null
    identification: string
  }
  return {
    workerId: row.id,
    fullName: [row.first_name, row.first_surname, row.second_surname].filter(Boolean).join(" "),
    identification: row.identification,
  }
}

/** Motivos de baja activos configurados por el cliente. */
export async function fetchSeparationReasons(): Promise<SeparationReason[]> {
  const { data, error } = await supabase
    .from("worker_separation_reasons")
    .select("id, name")
    .eq("is_active", true)
    .order("sort_order")
  if (error) throw error
  return (data as SeparationReason[] | null) || []
}

export interface PositionRotationOccupiedWorker {
  assignmentId: string
  plazaNumber: number
  workerName: string
}

export interface PositionRotationOccupancy {
  occupiedPlazas: number[]
  takenFirstShiftDates: string[]
  occupiedWorkers: PositionRotationOccupiedWorker[]
  versions: {
    effective_from: string
    effective_to: string | null
    authorized_quantity: number
    shift_start_time: string
    shift_end_time: string
    initial_plaza: number
  }[]
}

/**
 * Plazas, trabajadores ocupantes, fechas de primer turno y versiones de rotación de un puesto ROTATIVO.
 * Sirve para proponer la plaza según la fecha del primer turno y advertir conflictos (A6 / A7 / A9).
 */
export async function fetchPositionRotationOccupancy(
  positionId: string,
  excludeAssignmentId?: string | null
): Promise<PositionRotationOccupancy> {
  const [assignRes, verRes] = await Promise.all([
    supabase
      .from("worker_position_assignments")
      .select("id, plaza_number, first_shift_date, worker:workers(first_name, first_surname, second_surname, employment_status)")
      .eq("position_id", positionId)
      .eq("is_current", true)
      .is("end_date", null),
    supabase
      .from("position_rotation_versions")
      .select("effective_from, effective_to, authorized_quantity, shift_start_time, shift_end_time, initial_plaza")
      .eq("position_id", positionId)
      .order("effective_from", { ascending: true }),
  ])
  if (assignRes.error) throw assignRes.error
  if (verRes.error) throw verRes.error

  type Row = {
    id: string
    plaza_number: number | null
    first_shift_date: string | null
    worker:
      | { first_name: string | null; first_surname: string | null; second_surname: string | null; employment_status?: string | null }
      | { first_name: string | null; first_surname: string | null; second_surname: string | null; employment_status?: string | null }[]
      | null
  }
  const rows = (assignRes.data as unknown as Row[] | null) || []
  const occupiedPlazas: number[] = []
  const takenFirstShiftDates: string[] = []
  const occupiedWorkers: PositionRotationOccupiedWorker[] = []

  for (const row of rows) {
    if (excludeAssignmentId && row.id === excludeAssignmentId) continue
    const w = Array.isArray(row.worker) ? row.worker[0] : row.worker
    if (w?.employment_status && w.employment_status !== "active") continue
    const workerName = [w?.first_name, w?.first_surname, w?.second_surname].filter(Boolean).join(" ") || "Trabajador"

    if (typeof row.plaza_number === "number" && row.plaza_number > 0) {
      occupiedPlazas.push(row.plaza_number)
      occupiedWorkers.push({
        assignmentId: row.id,
        plazaNumber: row.plaza_number,
        workerName,
      })
    }
    if (typeof row.first_shift_date === "string" && row.first_shift_date) {
      takenFirstShiftDates.push(row.first_shift_date.slice(0, 10))
    }
  }

  return {
    occupiedPlazas,
    takenFirstShiftDates,
    occupiedWorkers,
    versions: (verRes.data || []) as PositionRotationOccupancy["versions"],
  }
}

/** Corrige o completa la plaza y primer turno de una asignación en un puesto ROTATIVO (A9). */
export async function updateAssignmentFirstShift(input: {
  assignmentId: string
  plazaNumber: number
  firstShiftDate: string
  firstShiftTime: string
}): Promise<void> {
  const { error } = await supabase.rpc("update_assignment_first_shift", {
    p_assignment_id: input.assignmentId,
    p_plaza_number: input.plazaNumber,
    p_first_shift_date: input.firstShiftDate,
    p_first_shift_time: input.firstShiftTime,
  })
  if (error) throw error
}

