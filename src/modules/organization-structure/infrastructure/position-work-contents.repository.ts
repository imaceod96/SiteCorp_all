import { supabase } from "@/lib/supabase"

export interface PositionWorkContentItem {
  id: string
  organization_entity_id: string
  position_id: string
  name: string
  work_content: string
  is_active: boolean
  created_at: string
  updated_at: string
  position_name?: string | null
  job_name?: string | null
  area_name?: string | null
  active_assignments_count?: number
}

export interface PositionWorkContentOption {
  id: string
  position_id: string
  name: string
  work_content: string
}

interface RawPositionWorkContentRow {
  id: string
  organization_entity_id: string
  position_id: string
  name: string
  work_content: string
  is_active: boolean
  created_at: string
  updated_at: string
  organization_positions?: {
    id: string
    name: string
    is_active: boolean
    organization_jobs?: {
      id: string
      name: string
      organization_areas?: {
        id: string
        name: string
      } | null
    } | null
  } | null
}

/**
 * Carga todos los perfiles de Funciones / contenido de trabajo configurados en la entidad,
 * junto con su jerarquía (Área · Cargo · Puesto) y el conteo de asignaciones actuales.
 */
export async function fetchEntityPositionWorkContents(
  entityId: string,
  options?: { positionId?: string; activeOnly?: boolean }
): Promise<PositionWorkContentItem[]> {
  let query = supabase
    .from("position_work_contents")
    .select(
      "id, organization_entity_id, position_id, name, work_content, is_active, created_at, updated_at, organization_positions(id, name, is_active, organization_jobs(id, name, organization_areas(id, name)))"
    )
    .eq("organization_entity_id", entityId)
    .order("created_at", { ascending: true })

  if (options?.positionId) {
    query = query.eq("position_id", options.positionId)
  }
  if (options?.activeOnly) {
    query = query.eq("is_active", true)
  }

  const { data, error } = await query
  if (error) throw error

  const rows = (data || []) as unknown as RawPositionWorkContentRow[]
  const ids = rows.map((r) => r.id)

  const countsById = new Map<string, number>()
  if (ids.length > 0) {
    const { data: assignments } = await supabase
      .from("worker_position_assignments")
      .select("position_work_content_id")
      .in("position_work_content_id", ids)
      .eq("is_current", true)

    for (const row of (assignments || []) as Array<{ position_work_content_id: string | null }>) {
      if (!row.position_work_content_id) continue
      countsById.set(
        row.position_work_content_id,
        (countsById.get(row.position_work_content_id) ?? 0) + 1
      )
    }
  }

  return rows.map((row) => ({
    id: row.id,
    organization_entity_id: row.organization_entity_id,
    position_id: row.position_id,
    name: row.name,
    work_content: row.work_content,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
    position_name: row.organization_positions?.name ?? null,
    job_name: row.organization_positions?.organization_jobs?.name ?? null,
    area_name: row.organization_positions?.organization_jobs?.organization_areas?.name ?? null,
    active_assignments_count: countsById.get(row.id) ?? 0,
  }))
}

/**
 * Carga únicamente los perfiles activos de Funciones / contenido de trabajo de un puesto.
 * Se utiliza en Contrataciones, Nuevo trabajador, Vincular a puesto, Cambio de puesto y Reincorporación.
 */
export async function fetchPositionActiveWorkContents(
  positionId: string
): Promise<PositionWorkContentOption[]> {
  if (!positionId) return []

  const { data, error } = await supabase
    .from("position_work_contents")
    .select("id, position_id, name, work_content")
    .eq("position_id", positionId)
    .eq("is_active", true)
    .order("created_at", { ascending: true })

  if (error) throw error
  return (data || []) as PositionWorkContentOption[]
}

export async function createPositionWorkContent(input: {
  organizationEntityId: string
  positionId: string
  name: string
  workContent: string
}): Promise<PositionWorkContentItem> {
  const name = input.name.trim()
  const workContent = input.workContent.trim()
  if (!input.positionId) throw new Error("Debe seleccionar un puesto existente.")
  if (!name) throw new Error("El nombre de las funciones es obligatorio.")
  if (!workContent) throw new Error("Debe especificar las Funciones / contenido de trabajo.")

  const { data: userData } = await supabase.auth.getUser()

  const { data, error } = await supabase
    .from("position_work_contents")
    .insert({
      organization_entity_id: input.organizationEntityId,
      position_id: input.positionId,
      name,
      work_content: workContent,
      is_active: true,
      created_by: userData.user?.id ?? null,
    })
    .select("id, organization_entity_id, position_id, name, work_content, is_active, created_at, updated_at")
    .single()

  if (error) {
    if (error.code === "23505") {
      throw new Error("Ya existe un perfil activo con ese mismo nombre para el puesto seleccionado.")
    }
    throw error
  }
  return data as PositionWorkContentItem
}

export async function updatePositionWorkContent(
  id: string,
  input: {
    positionId?: string
    name: string
    workContent: string
    isActive?: boolean
  }
): Promise<PositionWorkContentItem> {
  const name = input.name.trim()
  const workContent = input.workContent.trim()
  if (!name) throw new Error("El nombre de las funciones es obligatorio.")
  if (!workContent) throw new Error("Debe especificar las Funciones / contenido de trabajo.")

  const patch: Record<string, unknown> = {
    name,
    work_content: workContent,
  }
  if (input.positionId) patch.position_id = input.positionId
  if (typeof input.isActive === "boolean") patch.is_active = input.isActive

  const { data, error } = await supabase
    .from("position_work_contents")
    .update(patch)
    .eq("id", id)
    .select("id, organization_entity_id, position_id, name, work_content, is_active, created_at, updated_at")
    .single()

  if (error) {
    if (error.code === "23505") {
      throw new Error("Ya existe un perfil activo con ese mismo nombre para este puesto.")
    }
    throw error
  }
  return data as PositionWorkContentItem
}

export async function setPositionWorkContentActive(
  id: string,
  isActive: boolean
): Promise<void> {
  const { error } = await supabase
    .from("position_work_contents")
    .update({ is_active: isActive })
    .eq("id", id)

  if (error) {
    if (error.code === "23505") {
      throw new Error("Ya existe otro perfil activo con ese mismo nombre en este puesto.")
    }
    throw error
  }
}

export async function deletePositionWorkContent(id: string): Promise<void> {
  const { error } = await supabase
    .from("position_work_contents")
    .delete()
    .eq("id", id)

  if (error) throw error
}

export async function setWorkerAssignmentWorkContentRpc(input: {
  assignmentId: string
  positionWorkContentId: string | null
}): Promise<void> {
  const { error } = await supabase.rpc("set_worker_assignment_work_content", {
    p_assignment_id: input.assignmentId,
    p_position_work_content_id: input.positionWorkContentId || null,
  })
  if (error) throw error
}
