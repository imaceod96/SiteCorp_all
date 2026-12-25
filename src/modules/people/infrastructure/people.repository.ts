import { supabase } from "@/lib/supabase"
import { todayIsoInCuba } from "@/utils/cuba-date"
import { fetchDrivingLicenseCategories, fetchSkinColors } from "./catalogs.repository"
import {
  fetchCandidatesPoolMeta,
  fetchEntityPoolCandidateOverrides,
  resolveEntityCompanyClientId,
} from "./candidate-pool-meta"
import { columnName, selectColumn, selectQuery } from "@/integrations/supabase/schema-target"
import {
  buildEmploymentIndex,
  deduplicateEntityCandidatesByCi,
  emptyEmploymentIndex,
  filterActiveWorkers,
  filterReentryWorkers,
  filterUnlinkedCandidates,
} from "../domain/rules"
import { EMPLOYMENT_STATUS } from "../domain/entities"
import type {
  CatalogOption,
  CatalogRow,
  EmploymentIndex,
  EntityWorkerOption,
  PersonCandidate,
  PersonDirectoryWorker,
  PersonReentryWorker,
  PersonSeparation,
} from "../domain/entities"

/**
 * Personas — Repositorio de lectura (infraestructura).
 *
 * Único punto del dominio que conoce Supabase para el registro de personas.
 *
 * Política de errores (deliberada y explícita):
 *   · Las lecturas que DETERMINAN LA CLASIFICACIÓN (permiso de la vista, filas de
 *     `candidates`/`workers` e índice de relaciones del cliente) PROPAGAN el error.
 *     Devolver una lista vacía en silencio mostraría personas contratadas como
 *     candidatas, que es exactamente el defecto que se corrigió.
 *   · Las lecturas AUXILIARES (catálogos de filtros, vínculos a plantilla, última baja,
 *     licencias de conducción) conservan la tolerancia que ya tenían: un fallo no debe
 *     vaciar el directorio, y se avisa por consola.
 *
 * Consultas, columnas, ordenación y ámbito (`organization_entity_id` + RLS por
 * `company_client_id`) son EXACTAMENTE los que ya usaban las tres vistas.
 */

// ---------------------------------------------------------------------------
// Candidatos
// ---------------------------------------------------------------------------

export async function fetchEntityCandidates(entityId: string): Promise<PersonCandidate[]> {
  // `*` más el alias de la frontera: la fila llega con la clave de JavaScript que el
  // modelo ya consume (`tenant_id`) aunque el nombre físico sea otro.
  const entityCompanyClientId = await resolveEntityCompanyClientId(entityId)
  const [{ data, error }, overrides] = await Promise.all([
    filterUnlinkedCandidates(
      supabase
        .from("candidates")
        .select(selectQuery(`*, ${selectColumn("clientId")}`))
        .eq("organization_entity_id", entityId)
    ).order("created_at", { ascending: false }),
    fetchEntityPoolCandidateOverrides(entityId, entityCompanyClientId),
  ])

  if (error) throw error
  const baseRows = ((data as PersonCandidate[]) || []).filter(
    (c) => !overrides.excludedCandidateIds.has(c.id)
  )

  const baseIds = new Set(baseRows.map((c) => c.id))
  const extraIds = overrides.assignedCandidateIds.filter((id) => !baseIds.has(id))

  let extraRows: PersonCandidate[] = []
  if (extraIds.length > 0) {
    const { data: extraData } = await filterUnlinkedCandidates(
      supabase
        .from("candidates")
        .select(selectQuery(`*, ${selectColumn("clientId")}`))
        .in("id", extraIds)
    ).order("created_at", { ascending: false })
    const fetchedExtra = (extraData as PersonCandidate[]) || []
    extraRows = entityCompanyClientId
      ? fetchedExtra.filter((c) => !c.tenant_id || c.tenant_id === entityCompanyClientId)
      : fetchedExtra
  }

  const combined = deduplicateEntityCandidatesByCi([...baseRows, ...extraRows], entityId)
  if (combined.length === 0) return []

  const poolMeta = await fetchCandidatesPoolMeta(combined.map((c) => c.id))
  return combined.map((c) => ({
    ...c,
    area_id: poolMeta.areaByCandidateId.get(c.id) ?? c.area_id ?? null,
  }))
}

/** Candidatos con al menos una categoría de licencia registrada (criterio booleano). */
export async function fetchCandidatesWithLicense(
  candidateIds: string[]
): Promise<Set<string>> {
  const present = new Set<string>()
  if (candidateIds.length === 0) return present

  const { data, error } = await supabase
    .from("candidate_driving_license_categories")
    .select("candidate_id")
    .in("candidate_id", candidateIds)
  if (error) {
    console.warn("[people] no se pudieron leer las licencias de los candidatos", error)
    return present
  }

  ;((data as { candidate_id: string }[] | null) || []).forEach((row) => present.add(row.candidate_id))
  return present
}

// ---------------------------------------------------------------------------
// Trabajadores
// ---------------------------------------------------------------------------

export async function fetchEntityActiveWorkers(
  entityId: string
): Promise<PersonDirectoryWorker[]> {
  const { data, error } = await filterActiveWorkers(
    supabase
      .from("workers")
      .select(
        `id, code, first_name, first_surname, second_surname, identification,
           gender_id, marital_status_id, skin_color_id, education_level_id,
           phone, email, birth_date, province, municipality, address,
           hire_date, employment_start_date, has_masters_degree, has_doctorate_degree`
      )
      .eq("organization_entity_id", entityId)
  )
    .order("first_surname", { ascending: true })
    .order("first_name", { ascending: true })

  if (error) throw error
  return (data as PersonDirectoryWorker[]) || []
}

/**
 * Trabajadores ACTIVOS de la entidad para los selectores del expediente (nombre e
 * identificación). El error se propaga: sin esta lista el selector no puede funcionar y el
 * usuario debe saberlo.
 */
export async function fetchEntityActiveWorkerOptions(
  entityId: string
): Promise<EntityWorkerOption[]> {
  const { data, error } = await supabase
    .from("workers")
    .select("id, first_name, first_surname, second_surname, identification, hire_date")
    .eq("organization_entity_id", entityId)
    .eq("employment_status", EMPLOYMENT_STATUS.active)
    .order("first_surname", { ascending: true })

  if (error) throw error

  return ((data || []) as {
    id: string
    first_name: string
    first_surname: string
    second_surname: string | null
    identification: string
    hire_date?: string | null
  }[]).map((worker) => ({
    id: worker.id,
    full_name: [worker.first_name, worker.first_surname, worker.second_surname]
      .filter(Boolean)
      .join(" "),
    identification: worker.identification,
    hire_date: worker.hire_date ?? null,
  }))
}

export interface WorkerLinkageInfo {
  /** Tiene asignación vigente hoy (`is_current = true` y fechas cubriendo hoy). */
  linkedToday: boolean
  /** Fecha de inicio más próxima de una asignación futura (`start_date > today`). */
  scheduledStartDate: string | null
  /** Puesto ROTATIVO sin primer turno registrado (ej. importación masiva). */
  missingFirstShift?: boolean
}

/**
 * Estado de vinculación a plantilla de un conjunto de trabajadores:
 *   · `linkedToday`: Assignment vigente hoy.
 *   · `scheduledStartDate`: asignación futura programada (p. ej. trabajador con
 *     incorporación futura contratado en un puesto cuya vigencia empieza después de hoy).
 *   · `missingFirstShift`: sólo se establece en `true` si la asignación vigente es ROTATIVO sin `first_shift_date`.
 */
export async function fetchWorkersLinkageDetails(
  workerIds: string[]
): Promise<Record<string, WorkerLinkageInfo>> {
  const details: Record<string, WorkerLinkageInfo> = {}
  if (workerIds.length === 0) return details

  const today = todayIsoInCuba()
  const { data, error } = await supabase
    .from("worker_position_assignments")
    .select(
      "worker_id, is_current, start_date, end_date, first_shift_date, position:organization_positions(schedule_mode)"
    )
    .in("worker_id", workerIds)
    .order("start_date", { ascending: true })
  if (error) {
    console.warn("[people] no se pudo leer la vinculación a plantilla", error)
    return details
  }

  for (const row of (data as {
    worker_id: string
    is_current: boolean
    start_date?: string | null
    end_date?: string | null
    first_shift_date?: string | null
    position?: { schedule_mode?: string | null } | { schedule_mode?: string | null }[] | null
  }[] | null) || []) {
    const prev = details[row.worker_id] ?? { linkedToday: false, scheduledStartDate: null }
    const start = row.start_date?.slice(0, 10) ?? null
    const end = row.end_date?.slice(0, 10) ?? null

    if (row.is_current && (!start || start <= today) && (!end || end >= today)) {
      prev.linkedToday = true
      const pos = Array.isArray(row.position) ? row.position[0] : row.position
      if (pos?.schedule_mode === "ROTATIVO" && !row.first_shift_date) {
        prev.missingFirstShift = true
      }
    } else if (start && start > today && (!end || end >= start)) {
      if (!prev.scheduledStartDate || start < prev.scheduledStartDate) {
        prev.scheduledStartDate = start
      }
    }
    details[row.worker_id] = prev
  }
  return details
}

/**
 * Trabajadores con Assignment vigente hoy (compatibilidad con el filtro Vinculado).
 */
export async function fetchWorkersLinkedToStaffing(workerIds: string[]): Promise<Set<string>> {
  const details = await fetchWorkersLinkageDetails(workerIds)
  const linked = new Set<string>()
  for (const [workerId, info] of Object.entries(details)) {
    if (info.linkedToday) {
      linked.add(workerId)
    }
  }
  return linked
}

// ---------------------------------------------------------------------------
// Reingresos
// ---------------------------------------------------------------------------

export async function fetchEntityReentryWorkers(entityId: string): Promise<PersonReentryWorker[]> {
  const { data, error } = await filterReentryWorkers(
    supabase
      .from("workers")
      .select(
        `id, code, first_name, first_surname, second_surname, identification,
           gender_id, education_level_id,
           employment_status, hire_date, employment_start_date`
      )
      .eq("organization_entity_id", entityId)
  )
    .order("first_surname", { ascending: true })
    .order("first_name", { ascending: true })

  if (error) throw error
  return (data as PersonReentryWorker[]) || []
}

/** Última baja registrada por trabajador (bitácora de movimientos). */
export async function fetchWorkersLastSeparation(
  workerIds: string[]
): Promise<Record<string, PersonSeparation>> {
  const separations: Record<string, PersonSeparation> = {}
  if (workerIds.length === 0) return separations

  const { data, error } = await supabase
    .from("worker_employment_movements")
    .select(
      `worker_id, effective_date, reason, movement_type,
             separation_reason:worker_separation_reasons(name)`
    )
    .in("worker_id", workerIds)
    .eq("movement_type", "BAJA")
    .order("effective_date", { ascending: false })
  if (error) {
    console.warn("[people] no se pudo leer la bitácora de bajas", error)
    return separations
  }

  ;((data as {
    worker_id: string
    effective_date: string
    reason: string | null
    separation_reason: { name: string | null } | { name: string | null }[] | null
  }[]) || []).forEach((movement) => {
    if (separations[movement.worker_id]) return
    const embedded = movement.separation_reason
    const reason = Array.isArray(embedded) ? embedded[0]?.name : embedded?.name
    separations[movement.worker_id] = {
      effective_date: movement.effective_date,
      reason: reason || movement.reason || null,
    }
  })

  return separations
}

// ---------------------------------------------------------------------------
// Índice de relaciones laborales del cliente (identidad de persona)
// ---------------------------------------------------------------------------

/**
 * Relaciones laborales de un cliente para un conjunto de identificaciones.
 *
 * Se consulta SOLO por las identificaciones necesarias y SIEMPRE dentro del cliente, de
 * modo que nunca se mezclan personas de clientes distintos. El nombre físico de la
 * columna lo resuelve la frontera de nomenclatura.
 */
export async function fetchClientEmploymentIndex(
  companyClientId: string | null | undefined,
  identifications: string[]
): Promise<EmploymentIndex> {
  const wanted = Array.from(
    new Set(identifications.map((ci) => (ci ?? "").trim()).filter(Boolean))
  )
  if (!companyClientId || wanted.length === 0) return emptyEmploymentIndex

  const { data, error } = await supabase
    .from("workers")
    .select("identification, employment_status")
    .eq(columnName("clientId"), companyClientId)
    .in("identification", wanted)

  if (error) throw error

  return buildEmploymentIndex(
    (data as { identification: string; employment_status: string | null }[]) || []
  )
}

export interface ActiveEmploymentSummary {
  entityId: string
  entityName: string
}

/**
 * Consulta segura de contratación activa en cualquier empresa/entidad por carnet de identidad.
 * Devuelve únicamente `(entityId, entityName)` sin exponer datos confidenciales.
 */
export async function fetchActiveEmploymentSummariesByCi(
  entityId: string,
  identifications: string[]
): Promise<Map<string, ActiveEmploymentSummary[]>> {
  const result = new Map<string, ActiveEmploymentSummary[]>()
  const wanted = Array.from(
    new Set(identifications.map((ci) => (ci ?? "").trim()).filter(Boolean))
  )
  if (!entityId || wanted.length === 0) return result

  const { data, error } = await supabase.rpc(
    "get_active_employment_summaries_by_ci",
    {
      p_entity_id: entityId,
      p_identifications: wanted,
    }
  )

  if (error) {
    console.warn("[people] no se pudo consultar contratación activa por CI", error)
    return result
  }

  for (const row of ((data || []) as {
    identification?: string | null
    organization_entity_id?: string | null
    entity_name?: string | null
  }[])) {
    const ci = (row.identification ?? "").trim()
    const entId = row.organization_entity_id ?? ""
    const entName = (row.entity_name ?? "").trim()
    if (!ci || !entId || !entName) continue

    const list = result.get(ci) || []
    if (!list.some((item) => item.entityId === entId)) {
      list.push({ entityId: entId, entityName: entName })
      result.set(ci, list)
    }
  }

  return result
}

// ---------------------------------------------------------------------------
// Catálogos de persona (cacheados en sesión para evitar consultas repetidas)
// ---------------------------------------------------------------------------

let cachedGenders: CatalogRow[] | null = null
let gendersPromise: Promise<CatalogRow[]> | null = null

let cachedMaritalStatuses: CatalogRow[] | null = null
let maritalStatusesPromise: Promise<CatalogRow[]> | null = null

let cachedEducationLevels: CatalogRow[] | null = null
let educationLevelsPromise: Promise<CatalogRow[]> | null = null

export async function fetchGenders(): Promise<CatalogRow[]> {
  if (cachedGenders) return cachedGenders
  if (gendersPromise) return gendersPromise

  gendersPromise = (async () => {
    const { data, error } = await supabase.from("genders").select("id, name").order("name")
    gendersPromise = null
    if (error) throw error
    cachedGenders = (data as CatalogRow[]) || []
    return cachedGenders
  })()

  return gendersPromise
}

export async function fetchMaritalStatuses(): Promise<CatalogRow[]> {
  if (cachedMaritalStatuses) return cachedMaritalStatuses
  if (maritalStatusesPromise) return maritalStatusesPromise

  maritalStatusesPromise = (async () => {
    const { data, error } = await supabase.from("marital_statuses").select("id, name").order("name")
    maritalStatusesPromise = null
    if (error) throw error
    cachedMaritalStatuses = (data as CatalogRow[]) || []
    return cachedMaritalStatuses
  })()

  return maritalStatusesPromise
}

export async function fetchEducationLevels(): Promise<CatalogRow[]> {
  if (cachedEducationLevels) return cachedEducationLevels
  if (educationLevelsPromise) return educationLevelsPromise

  educationLevelsPromise = (async () => {
    const { data, error } = await supabase.from("education_levels").select("id, name").order("name")
    educationLevelsPromise = null
    if (error) throw error
    cachedEducationLevels = (data as CatalogRow[]) || []
    return cachedEducationLevels
  })()

  return educationLevelsPromise
}

/** Color de piel (catálogo global, compartido por candidato y trabajador). */
export async function fetchSkinColorsCatalog(): Promise<CatalogOption[]> {
  return fetchSkinColors()
}

/** Categorías de licencia de conducción (A, B, C, D, E), en el orden del catálogo. */
export async function fetchLicenseCategories(): Promise<CatalogOption[]> {
  return fetchDrivingLicenseCategories()
}

/** Áreas globales de la plataforma, deduplicadas por nombre normalizado (sin repetidos). */
export async function fetchDeduplicatedGlobalAreas(): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase
    .from("organization_areas")
    .select("id, name")
    .eq("is_active", true)
    .order("name")

  if (error) {
    console.warn("[people] could not fetch global areas", error)
    return []
  }

  const seen = new Set<string>()
  const unique: { id: string; name: string }[] = []
  for (const area of (data || [])) {
    const norm = (area.name || "").trim().toLowerCase()
    if (norm && !seen.has(norm)) {
      seen.add(norm)
      unique.push({ id: area.id, name: area.name.trim() })
    }
  }

  unique.sort((a, b) => a.name.localeCompare(b.name))
  return unique
}

export async function fetchEntityActiveAreas(entityId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase
    .from("organization_areas")
    .select("id, name")
    .eq("organization_entity_id", entityId)
    .eq("is_active", true)
    .order("name")

  if (error) throw error
  return (data as { id: string; name: string }[]) || []
}


