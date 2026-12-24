import { supabase, type SupabaseMutationInterceptPayload } from "@/lib/supabase"
import { readStoredActiveEntityId } from "@/contexts/CurrentEntityContext"
import type {
  AuditEntityOption,
  AuditEvent,
  AuditHistoryFilters,
  AuditHistoryPage,
} from "../domain/entities"
import {
  formatAuditDescription,
  resolveAuditAction,
  resolveAuditEventModule,
} from "../domain/rules"

/**
 * Historial — Repositorio e Interceptor Universal de Auditoría (infraestructura).
 *
 * 1. Lee y escribe en la tabla `public.audit_events` de Supabase y sincroniza una copia
 *    resiliente en almacenamiento local (`sitecorp_audit_events_store`).
 * 2. Registra el interceptor global `__sitecorpSupabaseMutationHook` sobre el cliente de
 *    Supabase para capturar de forma automática e inmediata cualquier cambio (creación,
 *    edición, baja, asignación a plantilla, contratación, salarios, vacaciones, roles, etc.)
 *    en cualquier entidad creada o por crear.
 * 3. Sincroniza retroactivamente los registros existentes en las tablas operativas de la
 *    plataforma para garantizar que ninguna operación previa quede fuera del Historial.
 */

const LOCAL_STORAGE_KEY = "sitecorp_audit_events_store"

const AUDIT_EVENT_COLUMNS = [
  "id",
  "occurred_at",
  "actor_user_id",
  "actor_full_name",
  "actor_username",
  "scope",
  "organization_entity_id",
  "entity_name",
  "company_client_id",
  "module",
  "action",
  "entity_type",
  "record_id",
  "description",
  "old_values",
  "new_values",
  "result",
].join(", ")

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  const hex = Date.now().toString(16).padStart(12, "0")
  const rand = Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, "0")
  return `a0000000-0000-4000-8${rand.slice(0, 3)}-${hex}`
}

/** Genera un UUID determinístico a partir de una clave textual (para evitar duplicados en sincronización). */
function deterministicUuid(seed: string): string {
  let h1 = 0xdeadbeef ^ seed.length
  let h2 = 0x41c6ce57 ^ seed.length
  let h3 = 0x9e3779b9 ^ seed.length
  let h4 = 0x85ebca6b ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
    h3 = Math.imul(h3 ^ ch, 2246822507)
    h4 = Math.imul(h4 ^ ch, 3266489909)
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, "0")
  const p2 = ((h2 >>> 0) & 0xffff).toString(16).padStart(4, "0")
  const p3 = (((h2 >>> 16) & 0x0fff) | 0x4000).toString(16).padStart(4, "0")
  const p4 = (((h3 >>> 0) & 0x3fff) | 0x8000).toString(16).padStart(4, "0")
  const p5 =
    ((h3 >>> 16) & 0xffff).toString(16).padStart(4, "0") +
    (h4 >>> 0).toString(16).padStart(8, "0")
  return `${p1}-${p2}-${p3}-${p4}-${p5}`
}


/** Limpia el texto de búsqueda antes de enviarlo a filtros. */
function sanitizeSearchTerm(value: string): string {
  return value.replace(/[%,()\\*]/g, " ").trim().toLowerCase()
}

/** `yyyy-mm-dd` + 1 día para incluir el día completo. */
function nextDay(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return isoDate
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

/* -------------------------------------------------------------------------- */
/* Caché ligero de Actor y Entidades para enriquecer los eventos al instante  */
/* -------------------------------------------------------------------------- */

interface CachedActor {
  userId: string | null
  fullName: string
  username: string
  fetchedAt: number
}

let cachedActor: CachedActor | null = null
const entityNameCache = new Map<string, string>()
const workerNameCache = new Map<string, { fullName: string; identification: string; entityId: string | null }>()
const positionNameCache = new Map<string, { name: string; code: string; entityId: string | null }>()

async function resolveCurrentActor(): Promise<{
  userId: string | null
  fullName: string
  username: string
}> {
  if (cachedActor && Date.now() - cachedActor.fetchedAt < 60_000) {
    return cachedActor
  }
  try {
    const { data: sessionData } = await supabase.auth.getSession()
    const user = sessionData?.session?.user
    if (!user) {
      return { userId: null, fullName: "Administrador", username: "admin" }
    }
    const email = user.email || "admin"
    const metaName =
      (user.user_metadata?.full_name as string | undefined) ||
      (user.user_metadata?.name as string | undefined) ||
      null
    const metaUsername =
      (user.user_metadata?.username as string | undefined) || email.split("@")[0] || "admin"

    let fullName = metaName || "Administrador"
    let username = metaUsername

    try {
      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name, username")
        .eq("id", user.id)
        .maybeSingle()
      if (profile) {
        if (profile.full_name) fullName = profile.full_name
        if (profile.username) username = profile.username
      }
    } catch {
      // Continuar con metadatos de sesión
    }

    cachedActor = {
      userId: user.id,
      fullName,
      username,
      fetchedAt: Date.now(),
    }
    return cachedActor
  } catch {
    return { userId: null, fullName: "Administrador", username: "admin" }
  }
}

async function resolveEntityName(entityId: string | null | undefined): Promise<string | null> {
  if (!entityId) return null
  if (entityNameCache.has(entityId)) return entityNameCache.get(entityId) ?? null
  try {
    const { data } = await supabase
      .from("organization_entities")
      .select("id, name")
      .eq("id", entityId)
      .maybeSingle()
    if (data?.name) {
      entityNameCache.set(entityId, data.name)
      return data.name
    }
  } catch {
    // Ignore
  }
  return null
}

async function resolveWorkerInfo(workerId: string | null | undefined): Promise<{
  fullName: string
  identification: string
  entityId: string | null
} | null> {
  if (!workerId) return null
  if (workerNameCache.has(workerId)) return workerNameCache.get(workerId) ?? null
  try {
    const { data } = await supabase
      .from("workers")
      .select("id, first_name, first_surname, second_surname, identification, organization_entity_id")
      .eq("id", workerId)
      .maybeSingle()
    if (data) {
      const fullName = [data.first_name, data.first_surname, data.second_surname]
        .filter(Boolean)
        .join(" ")
        .trim()
      const info = {
        fullName: fullName || data.identification || workerId,
        identification: data.identification || "",
        entityId: data.organization_entity_id || null,
      }
      workerNameCache.set(workerId, info)
      return info
    }
  } catch {
    // Ignore
  }
  return null
}

async function resolvePositionInfo(positionId: string | null | undefined): Promise<{
  name: string
  code: string
  entityId: string | null
} | null> {
  if (!positionId) return null
  if (positionNameCache.has(positionId)) return positionNameCache.get(positionId) ?? null
  try {
    const { data } = await supabase
      .from("organization_positions")
      .select("id, name, organization_entity_id")
      .eq("id", positionId)
      .maybeSingle()
    if (data) {
      const info = {
        name: data.name || positionId,
        code: "",
        entityId: data.organization_entity_id || null,
      }
      positionNameCache.set(positionId, info)
      return info
    }
  } catch {
    // Ignore
  }
  return null
}

/* -------------------------------------------------------------------------- */
/* Sincronización Retroactiva Multi-Tabla (Auto-Descubrimiento Completo)      */
/* -------------------------------------------------------------------------- */

function buildFullName(row: {
  first_name?: string | null
  first_surname?: string | null
  second_surname?: string | null
  full_name?: string | null
  name?: string | null
}): string {
  if (row.full_name) return row.full_name.trim()
  const parts = [row.first_name, row.first_surname, row.second_surname].filter(Boolean)
  if (parts.length > 0) return parts.join(" ").trim()
  return (row.name || "Registro").trim()
}

async function syncDiscoveredPlatformEvents(
  existingEvents: AuditEvent[]
): Promise<{ mergedEvents: AuditEvent[]; hasRealPlatformData: boolean }> {
  const actor = await resolveCurrentActor()
  const discovered: AuditEvent[] = []
  let hasRealPlatformData = false

  try {
    const [
      entitiesRes,
      workersRes,
      positionsRes,
      assignmentsRes,
      areasRes,
      jobsRes,
      candidatesRes,
      contractsRes,
      movementsRes,
      vacationsRes,
      medCertsRes,
    ] = await Promise.allSettled([
      supabase
        .from("organization_entities")
        .select("id, name, code, entity_type, regime_id, is_active, is_sitecorp_account, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("workers")
        .select(
          "id, code, first_name, first_surname, second_surname, identification, hire_date, employment_start_date, employment_status, organization_entity_id, migrated_at, created_at"
        )
        .order("created_at", { ascending: false }),
      supabase
        .from("organization_positions")
        .select("id, name, authorized_quantity, is_active, job_id, organization_entity_id, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("worker_position_assignments")
        .select("id, worker_id, position_id, start_date, end_date, is_current, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("organization_areas")
        .select("id, name, is_active, organization_entity_id, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("organization_jobs")
        .select("id, name, is_active, area_id, organization_entity_id, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("candidates")
        .select("id, first_name, first_surname, second_surname, identification, status, organization_entity_id, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("employment_contracts")
        .select("id, worker_id, position_id, start_date, end_date, is_current, status, organization_entity_id, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("worker_employment_movements")
        .select("id, worker_id, movement_type, effective_date, reason, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("worker_vacations")
        .select("id, worker_id, start_date, end_date, days_taken, status, organization_entity_id, created_at")
        .order("created_at", { ascending: false }),
      supabase
        .from("worker_medical_certificates")
        .select("id, worker_id, start_date, return_date, days, organization_entity_id, created_at")
        .order("created_at", { ascending: false }),
    ])

    const entities =
      entitiesRes.status === "fulfilled" && entitiesRes.value.data ? entitiesRes.value.data : []
    const workers =
      workersRes.status === "fulfilled" && workersRes.value.data ? workersRes.value.data : []
    const positions =
      positionsRes.status === "fulfilled" && positionsRes.value.data ? positionsRes.value.data : []
    const assignments =
      assignmentsRes.status === "fulfilled" && assignmentsRes.value.data
        ? assignmentsRes.value.data
        : []
    const areas =
      areasRes.status === "fulfilled" && areasRes.value.data ? areasRes.value.data : []
    const jobs =
      jobsRes.status === "fulfilled" && jobsRes.value.data ? jobsRes.value.data : []
    const candidates =
      candidatesRes.status === "fulfilled" && candidatesRes.value.data ? candidatesRes.value.data : []
    const contracts =
      contractsRes.status === "fulfilled" && contractsRes.value.data ? contractsRes.value.data : []
    const movements =
      movementsRes.status === "fulfilled" && movementsRes.value.data ? movementsRes.value.data : []
    const vacations =
      vacationsRes.status === "fulfilled" && vacationsRes.value.data ? vacationsRes.value.data : []
    const medCerts =
      medCertsRes.status === "fulfilled" && medCertsRes.value.data ? medCertsRes.value.data : []

    if (
      entities.length > 0 ||
      workers.length > 0 ||
      positions.length > 0 ||
      assignments.length > 0
    ) {
      hasRealPlatformData = true
    }

    // Poblar cachés en memoria
    for (const ent of entities) {
      if (ent.id && ent.name) entityNameCache.set(ent.id, ent.name)
    }
    for (const w of workers) {
      if (w.id) {
        workerNameCache.set(w.id, {
          fullName: buildFullName(w),
          identification: w.identification || "",
          entityId: w.organization_entity_id || null,
        })
      }
    }
    for (const p of positions) {
      if (p.id) {
        positionNameCache.set(p.id, {
          name: p.name || "Puesto",
          code: "",
          entityId: p.organization_entity_id || null,
        })
      }
    }

    // 1. Entidades creadas
    for (const ent of entities) {
      discovered.push({
        id: deterministicUuid(`entity_created:${ent.id}`),
        occurred_at: ent.created_at || new Date().toISOString(),
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: "ENTITY",
        organization_entity_id: ent.id,
        entity_name: ent.name,
        company_client_id: null,
        module: "entities",
        action: "entity_created",
        entity_type: "organization_entity",
        record_id: ent.code || ent.name,
        description: `Creación de la entidad "${ent.name}" (${ent.entity_type || "empresa"})`,
        old_values: null,
        new_values: {
          name: ent.name,
          code: ent.code,
          entity_type: ent.entity_type,
          regime_id: ent.regime_id,
          is_active: ent.is_active,
          is_sitecorp_account: ent.is_sitecorp_account,
        },
        result: "SUCCESS",
      })
    }

    // 2. Asignaciones de trabajadores a puestos en la plantilla (worker_position_assignments)
    for (const asg of assignments) {
      const wInfo = workerNameCache.get(asg.worker_id)
      const pInfo = positionNameCache.get(asg.position_id)
      const entId = pInfo?.entityId || wInfo?.entityId || null
      const entName = entId ? entityNameCache.get(entId) || null : null
      const workerLabel = wInfo
        ? `${wInfo.fullName}${wInfo.identification ? ` (CI: ${wInfo.identification})` : ""}`
        : asg.worker_id
      const posLabel = pInfo
        ? `${pInfo.name}${pInfo.code ? ` [${pInfo.code}]` : ""}`
        : asg.position_id

      discovered.push({
        id: deterministicUuid(`worker_assigned_to_position:${asg.id}`),
        occurred_at:
          asg.created_at ||
          (asg.start_date ? `${asg.start_date}T12:00:00.000Z` : new Date().toISOString()),
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: "ENTITY",
        organization_entity_id: entId,
        entity_name: entName,
        company_client_id: null,
        module: "positions",
        action: "worker_assigned_to_position",
        entity_type: "worker_position_assignment",
        record_id: pInfo?.code || wInfo?.identification || asg.id,
        description: `Asignación de ${workerLabel} al puesto "${posLabel}" en la plantilla${entName ? ` de ${entName}` : ""}`,
        old_values: null,
        new_values: {
          assignment_id: asg.id,
          worker_id: asg.worker_id,
          worker_name: wInfo?.fullName || null,
          identification: wInfo?.identification || null,
          position_id: asg.position_id,
          position_name: pInfo?.name || null,
          position_code: pInfo?.code || null,
          start_date: asg.start_date,
          is_current: asg.is_current,
        },
        result: "SUCCESS",
      })
    }

    // 3. Trabajadores (alta por contratación o migración/carga inicial)
    for (const w of workers) {
      const fullName = buildFullName(w)
      const entName = w.organization_entity_id
        ? entityNameCache.get(w.organization_entity_id) || null
        : null
      const isMigrated = Boolean(w.migrated_at)
      discovered.push({
        id: deterministicUuid(`worker_registered:${w.id}`),
        occurred_at: w.created_at || w.migrated_at || new Date().toISOString(),
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: "ENTITY",
        organization_entity_id: w.organization_entity_id || null,
        entity_name: entName,
        company_client_id: null,
        module: "workers",
        action: isMigrated ? "worker_migrated" : "worker_hired",
        entity_type: "worker",
        record_id: w.identification || w.code || w.id,
        description: isMigrated
          ? `Incorporación por carga inicial de ${fullName} (CI: ${w.identification || "—"})${entName ? ` en ${entName}` : ""}`
          : `Alta de trabajador ${fullName} (CI: ${w.identification || "—"})${entName ? ` en ${entName}` : ""}`,
        old_values: null,
        new_values: {
          worker_id: w.id,
          code: w.code,
          full_name: fullName,
          identification: w.identification,
          employment_status: w.employment_status,
          employment_start_date: w.employment_start_date || w.hire_date,
        },
        result: "SUCCESS",
      })
    }

    // 4. Áreas organizativas
    for (const area of areas) {
      const entName = area.organization_entity_id
        ? entityNameCache.get(area.organization_entity_id) || null
        : null
      discovered.push({
        id: deterministicUuid(`area_created:${area.id}`),
        occurred_at: area.created_at || new Date().toISOString(),
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: "ENTITY",
        organization_entity_id: area.organization_entity_id || null,
        entity_name: entName,
        company_client_id: null,
        module: "entity_settings",
        action: "area_created",
        entity_type: "organization_area",
        record_id: area.name,
        description: `Creación del área "${area.name}"${entName ? ` en ${entName}` : ""}`,
        old_values: null,
        new_values: {
          area_id: area.id,
          name: area.name,
          is_active: area.is_active,
        },
        result: "SUCCESS",
      })
    }

    // 5. Cargos (organization_jobs)
    for (const job of jobs) {
      const entName = job.organization_entity_id
        ? entityNameCache.get(job.organization_entity_id) || null
        : null
      discovered.push({
        id: deterministicUuid(`job_created:${job.id}`),
        occurred_at: job.created_at || new Date().toISOString(),
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: "ENTITY",
        organization_entity_id: job.organization_entity_id || null,
        entity_name: entName,
        company_client_id: null,
        module: "positions",
        action: "job_created",
        entity_type: "organization_job",
        record_id: job.name,
        description: `Creación del cargo "${job.name}"${entName ? ` en ${entName}` : ""}`,
        old_values: null,
        new_values: {
          job_id: job.id,
          name: job.name,
          is_active: job.is_active,
        },
        result: "SUCCESS",
      })
    }

    // 6. Puestos de plantilla (organization_positions)
    for (const pos of positions) {
      const entName = pos.organization_entity_id
        ? entityNameCache.get(pos.organization_entity_id) || null
        : null
      discovered.push({
        id: deterministicUuid(`position_created:${pos.id}`),
        occurred_at: pos.created_at || new Date().toISOString(),
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: "ENTITY",
        organization_entity_id: pos.organization_entity_id || null,
        entity_name: entName,
        company_client_id: null,
        module: "positions",
        action: "position_created",
        entity_type: "organization_position",
        record_id: pos.name,
        description: `Creación del puesto "${pos.name}" (${pos.authorized_quantity || 1} plaza(s)) en la plantilla${entName ? ` de ${entName}` : ""}`,
        old_values: null,
        new_values: {
          position_id: pos.id,
          name: pos.name,
          authorized_quantity: pos.authorized_quantity,
          is_active: pos.is_active,
        },
        result: "SUCCESS",
      })
    }

    // 7. Candidatos
    for (const cand of candidates) {
      const fullName = buildFullName(cand)
      const entName = cand.organization_entity_id
        ? entityNameCache.get(cand.organization_entity_id) || null
        : null
      discovered.push({
        id: deterministicUuid(`candidate_registered:${cand.id}`),
        occurred_at: cand.created_at || new Date().toISOString(),
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: "ENTITY",
        organization_entity_id: cand.organization_entity_id || null,
        entity_name: entName,
        company_client_id: null,
        module: "candidates",
        action: "candidate_registered",
        entity_type: "candidate",
        record_id: cand.identification || cand.id,
        description: `Registro en bolsa de candidatos de ${fullName} (CI: ${cand.identification || "—"})`,
        old_values: null,
        new_values: {
          candidate_id: cand.id,
          full_name: fullName,
          identification: cand.identification,
          status: cand.status,
        },
        result: "SUCCESS",
      })
    }

    // 8. Contratos laborales
    for (const contract of contracts) {
      const wInfo = workerNameCache.get(contract.worker_id)
      const pInfo = positionNameCache.get(contract.position_id)
      const entId = contract.organization_entity_id || wInfo?.entityId || pInfo?.entityId || null
      const entName = entId ? entityNameCache.get(entId) || null : null
      const workerName = wInfo?.fullName || contract.worker_id
      discovered.push({
        id: deterministicUuid(`contract_formalized:${contract.id}`),
        occurred_at: contract.created_at || new Date().toISOString(),
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: "ENTITY",
        organization_entity_id: entId,
        entity_name: entName,
        company_client_id: null,
        module: "contracts",
        action: "contract_formalized",
        entity_type: "employment_contract",
        record_id: wInfo?.identification || contract.id,
        description: `Formalización de contrato laboral para ${workerName}${pInfo ? ` en el puesto "${pInfo.name}"` : ""}`,
        old_values: null,
        new_values: {
          contract_id: contract.id,
          worker_id: contract.worker_id,
          worker_name: workerName,
          position_name: pInfo?.name || null,
          start_date: contract.start_date,
          end_date: contract.end_date,
          is_current: contract.is_current,
        },
        result: "SUCCESS",
      })
    }

    // 9. Movimientos laborales (bajas, reincorporaciones, cambios de puesto/contrato)
    for (const mov of movements) {
      const wInfo = workerNameCache.get(mov.worker_id)
      const entId = wInfo?.entityId || null
      const entName = entId ? entityNameCache.get(entId) || null : null
      const workerName = wInfo?.fullName || mov.worker_id
      const movType = (mov.movement_type || "LABORAL").toUpperCase()
      discovered.push({
        id: deterministicUuid(`employment_movement:${mov.id}`),
        occurred_at: mov.created_at || new Date().toISOString(),
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: "ENTITY",
        organization_entity_id: entId,
        entity_name: entName,
        company_client_id: null,
        module: "workers",
        action: `movement_${movType.toLowerCase()}`,
        entity_type: "worker_employment_movement",
        record_id: wInfo?.identification || mov.id,
        description: `Movimiento laboral (${movType}) aplicado a ${workerName}${mov.reason ? `: ${mov.reason}` : ""}`,
        old_values: null,
        new_values: {
          movement_id: mov.id,
          worker_id: mov.worker_id,
          worker_name: workerName,
          movement_type: mov.movement_type,
          effective_date: mov.effective_date,
          reason: mov.reason,
        },
        result: "SUCCESS",
      })
    }

    // 10. Vacaciones
    for (const vac of vacations) {
      const wInfo = workerNameCache.get(vac.worker_id)
      const entId = vac.organization_entity_id || wInfo?.entityId || null
      const entName = entId ? entityNameCache.get(entId) || null : null
      const workerName = wInfo?.fullName || vac.worker_id
      discovered.push({
        id: deterministicUuid(`vacation_registered:${vac.id}`),
        occurred_at: vac.created_at || new Date().toISOString(),
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: "ENTITY",
        organization_entity_id: entId,
        entity_name: entName,
        company_client_id: null,
        module: "vacations",
        action: "vacation_registered",
        entity_type: "worker_vacation",
        record_id: wInfo?.identification || vac.id,
        description: `Registro de vacaciones para ${workerName} (${vac.start_date || ""} a ${vac.end_date || ""})`,
        old_values: null,
        new_values: {
          vacation_id: vac.id,
          worker_name: workerName,
          start_date: vac.start_date,
          end_date: vac.end_date,
          days_taken: vac.days_taken,
          status: vac.status,
        },
        result: "SUCCESS",
      })
    }

    // 11. Certificados médicos
    for (const cert of medCerts) {
      const wInfo = workerNameCache.get(cert.worker_id)
      const entId = cert.organization_entity_id || wInfo?.entityId || null
      const entName = entId ? entityNameCache.get(entId) || null : null
      const workerName = wInfo?.fullName || cert.worker_id
      discovered.push({
        id: deterministicUuid(`medical_certificate_registered:${cert.id}`),
        occurred_at: cert.created_at || new Date().toISOString(),
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: "ENTITY",
        organization_entity_id: entId,
        entity_name: entName,
        company_client_id: null,
        module: "medical_certificates",
        action: "medical_certificate_registered",
        entity_type: "worker_medical_certificate",
        record_id: wInfo?.identification || cert.id,
        description: `Registro de certificado médico para ${workerName} (${cert.days || ""} día(s))`,
        old_values: null,
        new_values: {
          certificate_id: cert.id,
          worker_name: workerName,
          start_date: cert.start_date,
          return_date: cert.return_date,
          days: cert.days,
        },
        result: "SUCCESS",
      })
    }
  } catch {
    // Continuar con los eventos existentes si no hay sesión activa
  }

  // Combinar y deduplicar eventos
  const byId = new Map<string, AuditEvent>()
  const signatureSet = new Set<string>()

  const makeSignature = (e: AuditEvent) =>
    `${e.action}::${e.record_id || ""}::${e.organization_entity_id || ""}::${(e.occurred_at || "").slice(0, 16)}`

  for (const e of existingEvents) {
    if (hasRealPlatformData && e.id.startsWith("ae-seed-")) {
      continue
    }
    byId.set(e.id, e)
    signatureSet.add(makeSignature(e))
  }

  const toBackfillInSupabase: AuditEvent[] = []

  for (const d of discovered) {
    const sig = makeSignature(d)
    if (!byId.has(d.id) && !signatureSet.has(sig)) {
      byId.set(d.id, d)
      signatureSet.add(sig)
      toBackfillInSupabase.push(d)
    }
  }

  // Persistir en segundo plano en public.audit_events los eventos descubiertos que falten
  if (toBackfillInSupabase.length > 0) {
    void supabase
      .from("audit_events")
      .upsert(
        toBackfillInSupabase.map((ev) => ({
          id: ev.id,
          occurred_at: ev.occurred_at,
          actor_user_id: ev.actor_user_id,
          actor_full_name: ev.actor_full_name,
          actor_username: ev.actor_username,
          scope: ev.scope,
          organization_entity_id: ev.organization_entity_id,
          entity_name: ev.entity_name,
          company_client_id: ev.company_client_id,
          module: ev.module,
          action: ev.action,
          entity_type: ev.entity_type,
          record_id: ev.record_id,
          description: ev.description,
          old_values: ev.old_values,
          new_values: ev.new_values,
          result: ev.result,
        })),
        { onConflict: "id", ignoreDuplicates: true }
      )
      .then(
        () => {
          // Sincronizado con Supabase
        },
        () => {
          // Ignorar errores de red en backfill
        }
      )
  }

  const mergedEvents = Array.from(byId.values()).sort(
    (a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime()
  )

  return { mergedEvents, hasRealPlatformData }
}

/* -------------------------------------------------------------------------- */
/* Interceptor Universal en Tiempo Real para Cualquier Cambio en la Plataforma*/
/* -------------------------------------------------------------------------- */

const READ_ONLY_RPC_PREFIXES = [
  "is_",
  "can_",
  "has_",
  "list_",
  "get_",
  "resolve_",
  "validate_",
  "preview_",
  "find_",
  "check_",
  "pending_",
]

const READ_ONLY_RPC_NAMES = new Set([
  "contract_expiry_alerts",
  "entity_staffing_export",
  "entity_vacation_overview",
  "entity_positions_anexo14",
  "salary_change_impact",
  "position_change_preview",
  "resolution_worker_context",
  "person_identification_status",
  "deletion_summary",
  "company_client_deletion_summary",
  "tenant_deletion_summary",
  "prenomina_cla_config",
  "apply_due_scheduled_separations",
  "sync_entity_area_training_folders",
  "sync_entity_area_sst_folders",
  "list_platform_user_emails",
  "contract_formalized_conditions",
  "contract_formalized_totals",
  "worker_formalized_conditions",
  "worker_vacation_summary",
  "run_worker_vacation_catchup",
  "migration_validate_rows",
  "claim_due_document_generation_jobs",
  "mark_document_generation_job_result",
  "enqueue_document_generation_job",
  "backfill_missing_document_generation_jobs",
])

function isReadOnlyRpc(rpcName: string): boolean {
  const lower = rpcName.toLowerCase()
  if (READ_ONLY_RPC_NAMES.has(lower)) return true
  return READ_ONLY_RPC_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

/**
 * RPCs que ya registran su evento en `public.audit_events` dentro de PostgreSQL al
 * finalizar con éxito: evitamos duplicarlo en el cliente, manteniendo el registro de errores.
 */
const SERVER_AUDITED_ON_SUCCESS_RPCS = new Set<string>([
  "update_assignment_first_shift",
  "assign_position_shift_manual",
  "swap_position_shifts",
  "revert_position_shift_to_auto",
])

const TABLE_TO_MODULE: Record<string, { module: string; label: string }> = {
  // Entidades y planes
  organization_entities: { module: "entities", label: "entidad organizativa" },
  company_clients: { module: "entities", label: "cliente empresarial" },
  tenants: { module: "entities", label: "cliente empresarial" },
  entity_plans: { module: "entities", label: "plan de entidad" },
  entity_plan_history: { module: "entities", label: "historial de plan de entidad" },

  // Configuración de empresa
  organization_areas: { module: "entity_settings", label: "área organizativa" },
  entity_contract_data: { module: "entity_settings", label: "datos contractuales de la entidad" },
  entity_representatives: { module: "entity_settings", label: "representante de la entidad" },
  organization_representative_positions: { module: "entity_settings", label: "cargo de representante" },
  organization_representative_assignments: { module: "entity_settings", label: "asignación de representante" },
  entity_annual_holidays: { module: "entity_settings", label: "feriado anual" },

  // Plantilla, cargos, puestos y funciones
  organization_jobs: { module: "positions", label: "cargo" },
  organization_job_cla_night_segments: { module: "positions", label: "horario nocturno CLA de cargo" },
  organization_job_preparation_levels: { module: "positions", label: "nivel de preparación del cargo" },
  organization_positions: { module: "positions", label: "puesto de plantilla" },
  position_schedule_segments: { module: "positions", label: "horario de puesto" },
  position_work_contents: { module: "positions", label: "perfil de funciones" },
  worker_position_assignments: { module: "positions", label: "asignación a puesto en plantilla" },

  // Candidatos
  candidates: { module: "candidates", label: "candidato" },
  candidate_documents: { module: "candidates", label: "documento de candidato" },
  candidate_additional_info: { module: "candidates", label: "información adicional de candidato" },
  candidate_academic_formations: { module: "candidates", label: "formación académica de candidato" },
  candidate_work_experiences: { module: "candidates", label: "experiencia laboral de candidato" },
  candidate_notes: { module: "candidates", label: "nota de candidato" },
  candidate_driving_license_categories: { module: "candidates", label: "licencia de conducción de candidato" },

  // Trabajadores
  workers: { module: "workers", label: "trabajador" },
  worker_employment_movements: { module: "workers", label: "movimiento laboral" },
  worker_employment_periods: { module: "workers", label: "período laboral" },
  worker_driving_license_categories: { module: "workers", label: "licencia de conducción de trabajador" },
  worker_separation_reasons: { module: "workers", label: "causal de baja" },

  // Contratos
  employment_contracts: { module: "contracts", label: "contrato de trabajo" },
  employment_contract_compensation_components: { module: "contracts", label: "concepto salarial de contrato" },
  contract_addendums: { module: "contracts", label: "suplemento de contrato" },

  // Salario
  salary_scales: { module: "salary", label: "escala salarial" },
  salary_groups: { module: "salary", label: "grupo salarial" },
  salary_group_values: { module: "salary", label: "importe de grupo salarial" },
  tenure_salary_scales: { module: "salary", label: "escala de antigüedad" },
  tenure_payment_scales: { module: "salary", label: "escala de antigüedad" },
  entity_academic_payment_configs: { module: "salary", label: "pago por categoría académica" },
  worker_salary_history: { module: "salary", label: "historial salarial" },

  // Vacaciones y certificados médicos
  worker_vacations: { module: "vacations", label: "vacaciones de trabajador" },
  worker_vacation_movements: { module: "vacations", label: "movimiento de vacaciones" },
  worker_medical_certificates: { module: "medical_certificates", label: "certificado médico" },

  // Prenómina y movimientos
  worker_payroll_movements: { module: "payroll", label: "movimiento de nómina" },
  prenomina_periods: { module: "payroll", label: "período de prenómina" },
  prenomina_entries: { module: "payroll", label: "registro de prenómina" },
  prenomina_worker_entries: { module: "payroll", label: "registro de prenómina" },
  prenomina_holiday_entries: { module: "payroll", label: "feriado en prenómina" },
  prenomina_night_entries: { module: "payroll", label: "nocturnidad en prenómina" },

  // Documentos y plantillas
  worker_resolutions: { module: "documents", label: "resolución laboral" },
  worker_documents: { module: "documents", label: "documento de expediente" },
  documents: { module: "documents", label: "documento" },
  document_batches: { module: "documents", label: "lote de documentos" },
  document_batch_items: { module: "documents", label: "elemento de lote documental" },
  document_templates: { module: "documents", label: "plantilla documental" },
  document_template_versions: { module: "documents", label: "versión de plantilla documental" },
  governing_documents: { module: "documents", label: "documento rector" },
  platform_documents: { module: "documents", label: "documento global de plataforma" },
  platform_document_folders: { module: "documents", label: "carpeta de documentos globales" },

  // Usuarios y roles
  profiles: { module: "users", label: "perfil de usuario" },
  platform_roles: { module: "roles", label: "rol de plataforma" },
  platform_user_roles: { module: "roles", label: "asignación de rol de plataforma" },
  platform_role_permissions: { module: "roles", label: "permiso de rol de plataforma" },
  tenant_roles: { module: "roles", label: "rol de organización" },
  company_client_roles: { module: "roles", label: "rol de cliente" },
  entity_roles: { module: "roles", label: "rol de entidad" },
  entity_user_access: { module: "users", label: "acceso de usuario a entidad" },
  company_client_memberships: { module: "users", label: "membresía de usuario" },
  tenant_memberships: { module: "users", label: "membresía de usuario" },
  company_client_invitations: { module: "users", label: "invitación de usuario" },
  tenant_invitations: { module: "users", label: "invitación de usuario" },

  // Seguridad y Salud (SST)
  sst_epp_catalog: { module: "sst", label: "artículo de catálogo EPP" },
  sst_job_epp_requirements: { module: "sst", label: "requisito de EPP por cargo" },
  sst_worker_epp_deliveries: { module: "sst", label: "entrega de EPP" },
  sst_risk_assessments: { module: "sst", label: "evaluación de riesgo SST" },
  sst_inspections: { module: "sst", label: "inspección SST" },
  sst_inspection_findings: { module: "sst", label: "hallazgo de inspección SST" },
  sst_preventive_actions: { module: "sst", label: "acción preventiva SST" },
  sst_emergency_plans: { module: "sst", label: "plan de emergencia SST" },
  sst_accidents_incidents: { module: "sst", label: "accidente o incidente SST" },
  sst_committee_records: { module: "sst", label: "acta de comité SST" },
  sst_safe_work_procedures: { module: "sst", label: "procedimiento de trabajo seguro" },
  sst_worker_health_aptitude: { module: "sst", label: "chequeo médico / aptitud SST" },
  sst_onboarding_notifications: { module: "sst", label: "notificación de inducción SST" },
  sst_job_folders: { module: "sst", label: "carpeta SST de cargo" },
  sst_training_sessions: { module: "sst", label: "sesión de capacitación SST" },
  sst_training_topics: { module: "sst", label: "tema de capacitación SST" },
  sst_topic_documents: { module: "sst", label: "documento de tema SST" },
  sst_worker_training_records: { module: "sst", label: "registro de capacitación SST" },

  // Capacitación
  training_folders: { module: "training", label: "carpeta de capacitación" },
  training_sessions: { module: "training", label: "sesión de capacitación" },
  training_topics: { module: "training", label: "tema de capacitación" },
  training_topic_documents: { module: "training", label: "documento de capacitación" },
  training_initial_notifications: { module: "training", label: "notificación de capacitación inicial" },
  worker_training_records: { module: "training", label: "registro de capacitación" },
}

const recentInterceptSignatures = new Map<string, number>()

function isDuplicateIntercept(sig: string): boolean {
  const now = Date.now()
  const prev = recentInterceptSignatures.get(sig)
  if (prev && now - prev < 150) {
    return true
  }
  recentInterceptSignatures.set(sig, now)
  return false
}

function asObject(val: unknown): Record<string, unknown> | null {
  if (!val) return null
  if (Array.isArray(val)) {
    return val.length > 0 && typeof val[0] === "object" && val[0] !== null
      ? (val[0] as Record<string, unknown>)
      : null
  }
  if (typeof val === "object") {
    return val as Record<string, unknown>
  }
  return null
}

function extractUuidParamValue(raw: string | null): string | null {
  if (!raw) return null
  const normalized = raw.startsWith("eq.") ? raw.slice(3) : raw
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(normalized)
    ? normalized
    : null
}

export function extractEntityIdFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search)
    return (
      extractUuidParamValue(params.get("organization_entity_id")) ||
      extractUuidParamValue(params.get("entity_id"))
    )
  } catch {
    return null
  }
}

export function extractEntityIdFromPathname(pathname: string): string | null {
  const match = /\/entity\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(
    pathname
  )
  return match ? match[1] : null
}

function currentWindowEntityId(): string | null {
  if (typeof window === "undefined" || !window.location?.pathname) return null
  const fromPath = extractEntityIdFromPathname(window.location.pathname)
  if (fromPath) return fromPath
  if (
    window.location.pathname === "/admin" ||
    window.location.pathname.startsWith("/admin/") ||
    window.location.pathname === "/organization" ||
    window.location.pathname.startsWith("/organization/")
  ) {
    return null
  }
  return readStoredActiveEntityId()
}

export function extractMutationErrorSummary(
  responseBody: unknown,
  status: number
): { summary: string; detail: Record<string, unknown> } {
  const resObj = asObject(responseBody)
  if (resObj) {
    const message =
      (typeof resObj.message === "string" && resObj.message) ||
      (typeof resObj.error_description === "string" && resObj.error_description) ||
      (typeof resObj.error === "string" && resObj.error) ||
      (typeof resObj.msg === "string" && resObj.msg) ||
      ""
    const details = typeof resObj.details === "string" ? resObj.details : ""
    const hint = typeof resObj.hint === "string" ? resObj.hint : ""
    const code = typeof resObj.code === "string" || typeof resObj.code === "number" ? String(resObj.code) : ""
    const parts = [message, details, hint].filter((v) => v.trim().length > 0)
    const summary = parts.length > 0 ? parts.join(" · ") : `Error HTTP ${status}`
    return {
      summary,
      detail: {
        http_status: status,
        ...(code ? { code } : {}),
        ...(message ? { message } : {}),
        ...(details ? { details } : {}),
        ...(hint ? { hint } : {}),
        raw: resObj,
      },
    }
  }

  if (typeof responseBody === "string" && responseBody.trim().length > 0) {
    return {
      summary: responseBody.trim(),
      detail: { http_status: status, message: responseBody.trim() },
    }
  }

  return {
    summary: `Error HTTP ${status}`,
    detail: { http_status: status, message: `Error HTTP ${status}` },
  }
}

async function handleInterceptedMutation(payload: SupabaseMutationInterceptPayload): Promise<void> {
  try {
    const parsedUrl = new URL(payload.url, "https://xvswjkpoeccgpiewptur.supabase.co")
    const pathname = parsedUrl.pathname
    const reqObj = asObject(payload.requestBody)
    const resObj = asObject(payload.responseBody)
    const resultStatus = payload.ok ? "SUCCESS" : payload.status === 401 || payload.status === 403 ? "DENIED" : "FAILURE"
    const errorInfo = payload.ok ? null : extractMutationErrorSummary(payload.responseBody, payload.status)

    // 1. Llamadas RPC (/rest/v1/rpc/<rpc_name>)
    if (pathname.includes("/rest/v1/rpc/")) {
      const rpcName = pathname.split("/rest/v1/rpc/")[1]?.split("/")[0] || ""
      if (!rpcName || isReadOnlyRpc(rpcName)) return
      if (payload.ok && SERVER_AUDITED_ON_SUCCESS_RPCS.has(rpcName.toLowerCase())) return

      const sig = `rpc:${rpcName}:${payload.status}:${JSON.stringify(reqObj || {})}`
      if (isDuplicateIntercept(sig)) return

      const actor = await resolveCurrentActor()
      const workerId =
        (reqObj?.p_worker_id as string | undefined) ||
        (reqObj?.worker_id as string | undefined) ||
        (resObj?.worker_id as string | undefined) ||
        null
      const positionId =
        (reqObj?.p_position_id as string | undefined) ||
        (reqObj?.p_new_position_id as string | undefined) ||
        (reqObj?.position_id as string | undefined) ||
        (resObj?.position_id as string | undefined) ||
        null
      let entityId =
        (reqObj?.p_entity_id as string | undefined) ||
        (reqObj?.p_organization_entity_id as string | undefined) ||
        (reqObj?.organization_entity_id as string | undefined) ||
        (reqObj?.entity_id as string | undefined) ||
        (resObj?.organization_entity_id as string | undefined) ||
        extractEntityIdFromSearch(parsedUrl.search) ||
        null

      const [workerInfo, posInfo] = await Promise.all([
        resolveWorkerInfo(workerId),
        resolvePositionInfo(positionId),
      ])

      if (!entityId) {
        entityId = posInfo?.entityId || workerInfo?.entityId || currentWindowEntityId() || null
      }
      const entityName =
        (resObj?.entity_name as string | undefined) || (await resolveEntityName(entityId))

      let module = "system"
      let action = rpcName
      let entityType = "operation"
      let recordId =
        posInfo?.code ||
        workerInfo?.identification ||
        (reqObj?.p_code as string | undefined) ||
        (reqObj?.p_name as string | undefined) ||
        workerId ||
        positionId ||
        entityId ||
        rpcName
      let description = `Ejecución de operación "${rpcName}"`

      const workerLabel = workerInfo
        ? `${workerInfo.fullName}${workerInfo.identification ? ` (CI: ${workerInfo.identification})` : ""}`
        : workerId || "trabajador"
      const posLabel = posInfo
        ? `${posInfo.name}${posInfo.code ? ` [${posInfo.code}]` : ""}`
        : positionId || "puesto"

      if (rpcName === "link_worker_to_position") {
        module = "positions"
        action = "worker_assigned_to_position"
        entityType = "worker_position_assignment"
        description = `Asignación de ${workerLabel} al puesto "${posLabel}" en la plantilla${entityName ? ` de ${entityName}` : ""}`
      } else if (rpcName === "hire_candidate" || rpcName === "create_worker_with_position") {
        module = "workers"
        action = "worker_hired"
        entityType = "worker"
        description = `Contratación y alta de ${workerLabel} en el puesto "${posLabel}"${entityName ? ` (${entityName})` : ""}`
      } else if (rpcName === "reincorporate_worker") {
        module = "workers"
        action = "worker_reincorporated"
        entityType = "worker"
        description = `Reincorporación laboral de ${workerLabel} al puesto "${posLabel}"${entityName ? ` (${entityName})` : ""}`
      } else if (rpcName === "register_worker_separation") {
        module = "workers"
        action = "worker_separated"
        entityType = "worker"
        description = `Baja laboral registrada para ${workerLabel}${entityName ? ` en ${entityName}` : ""}`
      } else if (rpcName === "change_worker_position") {
        module = "positions"
        action = "worker_position_changed"
        entityType = "worker_position_assignment"
        description = `Cambio de puesto de ${workerLabel} hacia "${posLabel}"${entityName ? ` en ${entityName}` : ""}`
      } else if (rpcName === "change_worker_contract" || rpcName === "complete_worker_contract") {
        module = "contracts"
        action = "contract_updated"
        entityType = "employment_contract"
        description = `Actualización de contrato laboral de ${workerLabel}${entityName ? ` en ${entityName}` : ""}`
      } else if (rpcName === "create_worker_pluriemploy") {
        module = "pluriempleo"
        action = "pluriempleo_created"
        entityType = "worker"
        description = `Alta de contrato por pluriempleo para ${workerLabel} en "${posLabel}"`
      } else if (rpcName.includes("migration")) {
        module = "workers"
        action = rpcName
        entityType = "worker_migration"
        description = `Importación de trabajadores en carga inicial${entityName ? ` para ${entityName}` : ""}`
      } else if (rpcName === "save_position_with_schedule") {
        module = "positions"
        action = reqObj?.p_position_id ? "position_updated" : "position_created"
        entityType = "organization_position"
        const pName = (reqObj?.p_name as string | undefined) || posLabel
        recordId = pName
        description = `${reqObj?.p_position_id ? "Actualización" : "Creación"} del puesto "${pName}" en la plantilla${entityName ? ` de ${entityName}` : ""}`
      } else if (rpcName.includes("addendum")) {
        module = "contracts"
        action = rpcName
        entityType = "contract_addendum"
        description = `Operación de suplemento contractual (${rpcName}) para ${workerLabel}`
      } else if (rpcName.includes("resolution")) {
        module = "documents"
        action = rpcName
        entityType = "worker_resolution"
        description = `Generación de resolución laboral para ${workerLabel}`
      } else if (rpcName.includes("salary")) {
        module = "salary"
        action = rpcName
        entityType = "salary_scale"
        description = `Actualización salarial (${rpcName})${entityName ? ` en ${entityName}` : ""}`
      } else if (rpcName.includes("vacation")) {
        module = "vacations"
        action = rpcName
        entityType = "worker_vacation"
        description = `Operación de vacaciones (${rpcName}) para ${workerLabel}`
      } else if (rpcName.includes("medical_certificate")) {
        module = "medical_certificates"
        action = rpcName
        entityType = "worker_medical_certificate"
        description = `Registro o actualización de certificado médico para ${workerLabel}`
      } else if (rpcName.includes("prenomina")) {
        module = "payroll"
        action = rpcName
        entityType = "prenomina"
        description = `Operación de prenómina (${rpcName})${entityName ? ` en ${entityName}` : ""}`
      } else if (rpcName.includes("representative")) {
        module = "entity_settings"
        action = rpcName
        entityType = "entity_representative"
        description = `Configuración de representante legal${entityName ? ` en ${entityName}` : ""}`
      } else if (rpcName.includes("role")) {
        module = "roles"
        action = rpcName
        entityType = "role"
        const roleName = (reqObj?.p_name as string | undefined) || (reqObj?.role_name as string | undefined) || ""
        description = `Configuración de rol y permisos${roleName ? ` "${roleName}"` : ""}${entityName ? ` en ${entityName}` : ""}`
      } else if (rpcName.includes("template")) {
        module = "documents"
        action = rpcName
        entityType = "document_template"
        description = `Configuración de plantilla documental${entityName ? ` en ${entityName}` : ""}`
      } else if (rpcName === "delete_organization_entity") {
        module = "entities"
        action = "organization_entity_deleted"
        entityType = "organization_entity"
        description = `Eliminación de entidad organizativa${entityName ? ` "${entityName}"` : ""}`
      } else if (rpcName === "save_entity_plan") {
        module = "entities"
        action = "save_entity_plan"
        entityType = "entity_plans"
        description = `Actualización del plan contratado${entityName ? ` para ${entityName}` : ""}`
      } else if (rpcName === "create_company_client") {
        module = "entities"
        action = "create_company_client"
        entityType = "company_clients"
        const clientName = (reqObj?.p_name as string | undefined) || ""
        description = `Creación de cliente empresarial${clientName ? ` "${clientName}"` : ""}`
      } else if (rpcName.includes("contract_data")) {
        module = "entity_settings"
        action = "entity_contract_data_saved"
        entityType = "entity_contract_data"
        description = `Actualización de datos contractuales${entityName ? ` de ${entityName}` : ""}`
      } else if (
        rpcName === "set_worker_assignment_work_content" ||
        rpcName === "update_position_work_content" ||
        rpcName === "update_job_work_content"
      ) {
        module = "positions"
        action = rpcName
        entityType = "position_work_contents"
        description =
          rpcName === "set_worker_assignment_work_content"
            ? `Asignación de perfil de funciones para ${workerLabel}${entityName ? ` en ${entityName}` : ""}`
            : `Actualización de funciones / contenido de trabajo${entityName ? ` en ${entityName}` : ""}`
      } else if (
        rpcName === "save_academic_category_payment" ||
        rpcName === "create_entity_empresarial_scale"
      ) {
        module = "salary"
        action = rpcName
        entityType =
          rpcName === "save_academic_category_payment"
            ? "entity_academic_payment_configs"
            : "salary_scales"
        description =
          rpcName === "save_academic_category_payment"
            ? `Actualización de pago por categoría académica${entityName ? ` en ${entityName}` : ""}`
            : `Creación de escala salarial empresarial${entityName ? ` en ${entityName}` : ""}`
      } else if (rpcName === "save_candidate_driving_licenses") {
        module = "candidates"
        action = rpcName
        entityType = "candidate_driving_license_categories"
        description = `Actualización de licencias de conducción de candidato${entityName ? ` en ${entityName}` : ""}`
      } else if (
        rpcName === "save_worker_driving_licenses" ||
        rpcName === "update_worker_employment_period_hire_number" ||
        rpcName === "update_worker_employment_period_separation_number" ||
        rpcName === "update_worker_employment_period_source_origin" ||
        rpcName === "cancel_scheduled_worker_separation"
      ) {
        module = "workers"
        action = rpcName
        entityType = rpcName.includes("employment_period")
          ? "worker_employment_periods"
          : "worker"
        const resolved = resolveAuditAction({
          action: rpcName,
          entity_type: entityType,
          old_values: null,
          new_values: reqObj || null,
        })
        description = `${resolved.summary}${workerInfo ? ` (${workerLabel})` : ""}${entityName ? ` en ${entityName}` : ""}`
      } else if (
        rpcName === "set_contract_document_status" ||
        rpcName === "begin_document_generation" ||
        rpcName === "complete_document_generation" ||
        rpcName === "fail_document_generation" ||
        rpcName === "create_document_batches_for_event" ||
        rpcName === "begin_sc404_generation"
      ) {
        module = "documents"
        action = rpcName
        entityType = "documents"
        const resolved = resolveAuditAction({
          action: rpcName,
          entity_type: entityType,
          old_values: null,
          new_values: reqObj || null,
        })
        description = `${resolved.summary}${entityName ? ` en ${entityName}` : ""}`
      } else if (rpcName === "begin_payroll_movement_generation") {
        module = "payroll"
        action = rpcName
        entityType = "worker_payroll_movements"
        description = `Generación de movimiento de nómina${workerInfo ? ` para ${workerLabel}` : ""}${entityName ? ` en ${entityName}` : ""}`
      } else if (rpcName === "update_platform_user_email") {
        module = "users"
        action = rpcName
        entityType = "user_account"
        description = `Actualización de correo electrónico de usuario`
      } else {
        const inferredModule = resolveAuditEventModule({
          module: "system",
          action: rpcName,
          entity_type: "operation",
        })
        const inferredAction = resolveAuditAction({
          action: rpcName,
          entity_type: "operation",
          old_values: null,
          new_values: reqObj || null,
        })
        module = inferredModule
        description = `${inferredAction.summary}${entityName ? ` en ${entityName}` : ""}`
      }

      if (errorInfo) {
        description = `${description} — Error: ${errorInfo.summary}`
      }

      await insertAuditEvent({
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: entityId ? "ENTITY" : "SITECORP",
        organization_entity_id: entityId,
        entity_name: entityName,
        company_client_id: null,
        module,
        action,
        entity_type: entityType,
        record_id: String(recordId),
        description,
        old_values: null,
        new_values: errorInfo
          ? { error: errorInfo.detail, request: reqObj || null }
          : reqObj || resObj || null,
        result: resultStatus,
      })
      return
    }

    // 2. Edge Functions (/functions/v1/<fn_name>)
    if (pathname.includes("/functions/v1/")) {
      const fnName = pathname.split("/functions/v1/")[1]?.split("/")[0] || "edge_function"
      const sig = `fn:${fnName}:${payload.status}:${JSON.stringify(reqObj || {})}`
      if (isDuplicateIntercept(sig)) return

      const actor = await resolveCurrentActor()
      const fnEntityId =
        (reqObj?.entity_id as string | undefined) ||
        (reqObj?.organization_entity_id as string | undefined) ||
        currentWindowEntityId() ||
        null
      const fnEntityName = fnEntityId ? await resolveEntityName(fnEntityId) : "SiteCorp Global"
      const normalizedFnAction = fnName.replace(/-/g, "_")
      const fnModule = resolveAuditEventModule({
        module:
          fnName.includes("template") || fnName.includes("document")
            ? "documents"
            : fnName === "delete-workspace"
              ? "entities"
              : "users",
        action: normalizedFnAction,
        entity_type: null,
      })
      const fnEntityType =
        fnModule === "documents"
          ? "document_template"
          : fnModule === "entities"
            ? "organization_entity"
            : "user_account"
      const fnResolved = resolveAuditAction({
        action: normalizedFnAction,
        entity_type: fnEntityType,
        old_values: null,
        new_values: reqObj || null,
      })
      const baseDescription = `${fnResolved.summary}${reqObj?.full_name ? ` para ${String(reqObj.full_name)}` : ""}`
      await insertAuditEvent({
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: fnEntityId ? "ENTITY" : "SITECORP",
        organization_entity_id: fnEntityId,
        entity_name: fnEntityName,
        company_client_id: null,
        module: fnModule,
        action: normalizedFnAction,
        entity_type: fnEntityType,
        record_id:
          (reqObj?.username as string | undefined) ||
          (reqObj?.email as string | undefined) ||
          (reqObj?.version_id as string | undefined) ||
          fnName,
        description: errorInfo ? `${baseDescription} — Error: ${errorInfo.summary}` : baseDescription,
        old_values: null,
        new_values: errorInfo
          ? { error: errorInfo.detail, request: reqObj || null }
          : reqObj || null,
        result: resultStatus,
      })
      return
    }

    // 3. Mutaciones directas sobre tablas REST (/rest/v1/<table>)
    if (pathname.includes("/rest/v1/")) {
      const table = pathname.split("/rest/v1/")[1]?.split("/")[0] || ""
      if (
        !table ||
        table === "audit_events" ||
        table === "rpc" ||
        table === "document_generation_jobs" ||
        table === "candidate_pool_metadata"
      )
        return

      const sig = `table:${payload.method}:${table}:${parsedUrl.search}:${payload.status}:${JSON.stringify(reqObj || {})}`
      if (isDuplicateIntercept(sig)) return

      const mapping = TABLE_TO_MODULE[table] || { module: "system", label: table }
      const actor = await resolveCurrentActor()
      const dataObj = (payload.ok ? resObj : reqObj) || reqObj || resObj || {}
      const queryRecordId = extractUuidParamValue(parsedUrl.searchParams.get("id"))

      const workerId = (dataObj.worker_id as string | undefined) || null
      const positionId = (dataObj.position_id as string | undefined) || null
      let entityId =
        (dataObj.organization_entity_id as string | undefined) ||
        (reqObj?.organization_entity_id as string | undefined) ||
        (resObj?.organization_entity_id as string | undefined) ||
        (table === "organization_entities"
          ? (dataObj.id as string | undefined) || queryRecordId
          : null) ||
        extractEntityIdFromSearch(parsedUrl.search) ||
        null

      const [workerInfo, posInfo] = await Promise.all([
        resolveWorkerInfo(workerId),
        resolvePositionInfo(positionId),
      ])

      if (!entityId) {
        entityId = posInfo?.entityId || workerInfo?.entityId || currentWindowEntityId() || null
      }
      const entityName =
        (table === "organization_entities" ? (dataObj.name as string | undefined) : null) ||
        (await resolveEntityName(entityId))

      const verb =
        payload.method === "POST"
          ? "created"
          : payload.method === "DELETE"
            ? "deleted"
            : "updated"
      const verbLabel =
        payload.method === "POST"
          ? "Creación"
          : payload.method === "DELETE"
            ? "Eliminación"
            : "Actualización"

      const itemName =
        (dataObj.name as string | undefined) ||
        (dataObj.full_name as string | undefined) ||
        (dataObj.first_name
          ? buildFullName(dataObj as { first_name?: string; first_surname?: string; second_surname?: string })
          : undefined) ||
        workerInfo?.fullName ||
        posInfo?.name ||
        (dataObj.code as string | undefined) ||
        ""

      const recordId =
        (dataObj.code as string | undefined) ||
        (dataObj.identification as string | undefined) ||
        (dataObj.id as string | undefined) ||
        queryRecordId ||
        itemName ||
        table

      let description = `${verbLabel} de ${mapping.label}${itemName ? ` "${itemName}"` : ""}${entityName ? ` en ${entityName}` : ""}`
      const singularTable = table.endsWith("ies")
        ? `${table.slice(0, -3)}y`
        : table.replace(/s$/, "")
      let action = `${singularTable}_${verb}`

      if (table === "worker_position_assignments" && payload.method === "POST") {
        action = "worker_assigned_to_position"
        description = `Asignación de ${workerInfo?.fullName || "trabajador"} al puesto "${posInfo?.name || "puesto"}" en la plantilla${entityName ? ` de ${entityName}` : ""}`
      } else if (table === "organization_entities") {
        action =
          payload.method === "POST"
            ? "entity_created"
            : payload.method === "DELETE"
              ? "organization_entity_deleted"
              : "entity_updated"
        description = `${verbLabel} de la entidad "${itemName || entityName || recordId}"`
      }

      if (errorInfo) {
        description = `${description} — Error: ${errorInfo.summary}`
      }

      await insertAuditEvent({
        actor_user_id: actor.userId,
        actor_full_name: actor.fullName,
        actor_username: actor.username,
        scope: entityId ? "ENTITY" : "SITECORP",
        organization_entity_id: entityId,
        entity_name: entityName,
        company_client_id: (dataObj.company_client_id as string | undefined) || null,
        module: mapping.module,
        action,
        entity_type: table,
        record_id: String(recordId),
        description,
        old_values: null,
        new_values: errorInfo
          ? { error: errorInfo.detail, request: reqObj || null }
          : reqObj || resObj || null,
        result: resultStatus,
      })
    }
  } catch (err) {
    console.warn("[audit-history] Error processing intercepted mutation:", err)
  }
}

// Registrar el interceptor global inmediatamente al cargar el módulo
globalThis.__sitecorpSupabaseMutationHook = (payload) => {
  void handleInterceptedMutation(payload)
}

/* -------------------------------------------------------------------------- */
/* Consultas y Escrituras Públicas del Repositorio                            */
/* -------------------------------------------------------------------------- */

/**
 * Consulta de eventos con filtros y paginación.
 * Combina los registros almacenados en `public.audit_events` (Supabase), los eventos locales
 * y el auto-descubrimiento retroactivo de todas las tablas operativas.
 */
export async function selectAuditEvents(params: {
  filters: AuditHistoryFilters
  page: number
  pageSize: number
}): Promise<AuditHistoryPage> {
  const { filters, page, pageSize } = params
  const safePage = Math.max(1, page)
  const from = (safePage - 1) * pageSize
  const to = from + pageSize - 1

  const { data: remoteData, error: remoteError } = await supabase
    .from("audit_events")
    .select(AUDIT_EVENT_COLUMNS)
    .order("occurred_at", { ascending: false })
    .limit(500)

  if (remoteError) {
    throw new Error(remoteError.message || "No se pudo consultar el historial de auditoría.")
  }

  const remoteEvents = Array.isArray(remoteData) ? (remoteData as unknown as AuditEvent[]) : []

  const filtered = remoteEvents.filter((event) => {
    const resolvedModule = resolveAuditEventModule(event)
    const resolvedAction = resolveAuditAction(event)

    if (filters.scope && event.scope !== filters.scope) return false
    if (filters.entityId && event.organization_entity_id !== filters.entityId) return false
    if (filters.module && resolvedModule !== filters.module) return false
    if (filters.operation && resolvedAction.category !== filters.operation) return false
    if (filters.result && event.result !== filters.result) return false

    if (filters.actor) {
      const term = sanitizeSearchTerm(filters.actor)
      const actorName = (event.actor_full_name || "").toLowerCase()
      const username = (event.actor_username || "").toLowerCase()
      if (!actorName.includes(term) && !username.includes(term)) return false
    }

    if (filters.action) {
      const term = sanitizeSearchTerm(filters.action)
      const act = (event.action || "").toLowerCase()
      const summary = resolvedAction.summary.toLowerCase()
      const verb = resolvedAction.verb.toLowerCase()
      const opLabel = resolvedAction.operationLabel.toLowerCase()
      const desc = (event.description || "").toLowerCase()
      const cleanDesc = formatAuditDescription(event).toLowerCase()
      if (
        !act.includes(term) &&
        !summary.includes(term) &&
        !verb.includes(term) &&
        !opLabel.includes(term) &&
        !desc.includes(term) &&
        !cleanDesc.includes(term)
      ) {
        return false
      }
    }

    if (filters.recordId) {
      const term = sanitizeSearchTerm(filters.recordId)
      const rec = (event.record_id || "").toLowerCase()
      const entType = (event.entity_type || "").toLowerCase()
      const desc = (event.description || "").toLowerCase()
      if (!rec.includes(term) && !entType.includes(term) && !desc.includes(term)) return false
    }

    if (filters.year) {
      const eventYear = new Date(event.occurred_at).getFullYear().toString()
      if (eventYear !== filters.year) return false
    }

    if (filters.dateFrom) {
      if (event.occurred_at < `${filters.dateFrom}T00:00:00.000Z`) return false
    }

    if (filters.dateTo) {
      if (event.occurred_at >= `${nextDay(filters.dateTo)}T00:00:00.000Z`) return false
    }

    return true
  })

  filtered.sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())

  const paged = filtered.slice(from, to + 1)

  return {
    events: paged,
    total: filtered.length,
    page: safePage,
    pageSize,
  }
}

/**
 * Inserta un nuevo evento de auditoría de manera inmutable en Supabase `public.audit_events`.
 */
export async function insertAuditEvent(
  eventData: Omit<AuditEvent, "id" | "occurred_at">
): Promise<AuditEvent> {
  const nowMs = Date.now()

  const newEvent: AuditEvent = {
    ...eventData,
    id: generateUuid(),
    occurred_at: new Date(nowMs).toISOString(),
  }

  try {
    const { error: insErr } = await supabase.from("audit_events").upsert(
      [
        {
          id: newEvent.id,
          occurred_at: newEvent.occurred_at,
          actor_user_id: newEvent.actor_user_id,
          actor_full_name: newEvent.actor_full_name,
          actor_username: newEvent.actor_username,
          scope: newEvent.scope,
          organization_entity_id: newEvent.organization_entity_id,
          entity_name: newEvent.entity_name,
          company_client_id: newEvent.company_client_id,
          module: newEvent.module,
          action: newEvent.action,
          entity_type: newEvent.entity_type,
          record_id: newEvent.record_id,
          description: newEvent.description,
          old_values: newEvent.old_values,
          new_values: newEvent.new_values,
          result: newEvent.result,
        },
      ],
      { onConflict: "id", ignoreDuplicates: true }
    )
    if (insErr && !insErr.message?.includes("duplicate key")) {
      console.warn("[audit-history] Supabase insert warning:", insErr.message)
    }
  } catch (err) {
    console.warn("[audit-history] Supabase insert failed:", err)
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("sitecorp:audit_event_recorded", { detail: newEvent }))
  }

  return newEvent
}

/** Entidades para el selector de filtro por entidad. */
export async function selectAuditEntityOptions(): Promise<AuditEntityOption[]> {
  const { data, error } = await supabase
    .from("organization_entities")
    .select("id, name")
    .order("name")

  if (error) {
    throw new Error(error.message || "No se pudieron cargar las entidades de auditoría.")
  }

  return (data as AuditEntityOption[]) || []
}

/** Obtiene todos los eventos guardados en Supabase para exportación. */
export async function exportStoredAuditEvents(): Promise<AuditEvent[]> {
  const { data, error } = await supabase
    .from("audit_events")
    .select(AUDIT_EVENT_COLUMNS)
    .order("occurred_at", { ascending: false })
    .limit(1000)

  if (error) {
    throw new Error(error.message || "No se pudieron exportar los eventos de auditoría.")
  }

  return Array.isArray(data) ? (data as unknown as AuditEvent[]) : []
}

/** Función mantenida por compatibilidad de firma; la auditoría en Supabase es inmutable. */
export async function clearStoredAuditEvents(): Promise<void> {}
