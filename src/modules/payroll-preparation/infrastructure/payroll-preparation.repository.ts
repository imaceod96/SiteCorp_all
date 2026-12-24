import { supabase } from "@/lib/supabase"
import {
  normalizeAnnualHoliday,
  normalizeClaConfig,
  normalizeHolidayEntry,
  normalizeNightEntry,
  normalizePrenominaPeriod,
  normalizeRotationSeat,
  normalizeWorkerEntry,
} from "../domain/normalization"
import type {
  EntityAnnualHoliday,
  EntityAnnualHolidayInput,
  PrenominaClaConfig,
  PrenominaHolidayConfigInput,
  PrenominaHolidayEntry,
  PrenominaNightEntry,
  PrenominaPeriod,
  PrenominaPeriodType,
  PrenominaRotationSeat,
  PrenominaWorkerEntry,
} from "../domain/entities"

/**
 * Prenómina — Acceso a datos (Infrastructure).
 */

const PERIOD_COLUMNS =
  "id, organization_entity_id, period_year, period_month, period_type, name, holiday_ids, status, created_at, closed_at"

const HOLIDAY_COLUMNS =
  "id, company_client_id, organization_entity_id, holiday_year, holiday_date, name, notes, created_at, updated_at"

/** Períodos de una entidad, del más reciente al más antiguo (Ordinaria primero por mes). */
export const selectPrenominaPeriods = async (entityId: string): Promise<PrenominaPeriod[]> => {
  const { data, error } = await supabase
    .from("prenomina_periods")
    .select(PERIOD_COLUMNS)
    .eq("organization_entity_id", entityId)
    .order("period_year", { ascending: false })
    .order("period_month", { ascending: false })
    .order("period_type", { ascending: false })
    .order("created_at", { ascending: true })
  if (error) throw error
  return ((data as PrenominaPeriod[]) || []).map(normalizePrenominaPeriod)
}

/** Total por período (para el histórico) sin traer todas las filas. */
export const selectPrenominaPeriodTotals = async (
  entityId: string
): Promise<Record<string, number>> => {
  const { data, error } = await supabase
    .from("prenomina_worker_entries")
    .select("period_id, total_payment")
    .eq("organization_entity_id", entityId)
  if (error) throw error
  const totals: Record<string, number> = {}
  ;((data as { period_id: string; total_payment: number }[]) || []).forEach((row) => {
    totals[row.period_id] = (totals[row.period_id] || 0) + Number(row.total_payment || 0)
  })
  return totals
}

/** Un período concreto, o nulo si no existe. */
export const selectPrenominaPeriod = async (periodId: string): Promise<PrenominaPeriod | null> => {
  const { data, error } = await supabase
    .from("prenomina_periods")
    .select(PERIOD_COLUMNS)
    .eq("id", periodId)
    .maybeSingle()
  if (error) throw error
  return data ? normalizePrenominaPeriod(data as PrenominaPeriod) : null
}

/** Registros de trabajador del período, ordenados por nombre del snapshot. */
export const selectPrenominaEntries = async (periodId: string): Promise<PrenominaWorkerEntry[]> => {
  const { data, error } = await supabase
    .from("prenomina_worker_entries")
    .select("*")
    .eq("period_id", periodId)
    .order("worker_name_snapshot")
  if (error) throw error
  return ((data as PrenominaWorkerEntry[]) || []).map(normalizeWorkerEntry)
}

/** Registros de nocturnidad de varios trabajadores, agrupados por registro del período. */
export const selectPrenominaNights = async (
  entryIds: string[]
): Promise<Record<string, PrenominaNightEntry[]>> => {
  if (entryIds.length === 0) return {}
  const { data, error } = await supabase
    .from("prenomina_night_entries")
    .select("*")
    .in("worker_entry_id", entryIds)
    .order("display_order")
    .order("created_at")
  if (error) throw error
  const grouped: Record<string, PrenominaNightEntry[]> = {}
  ;((data as PrenominaNightEntry[]) || []).map(normalizeNightEntry).forEach((night) => {
    grouped[night.worker_entry_id] = grouped[night.worker_entry_id] || []
    grouped[night.worker_entry_id].push(night)
  })
  return grouped
}

/** Feriados anuales configurados en la entidad (opcionalmente filtrados por año). */
export const selectEntityAnnualHolidays = async (
  entityId: string,
  year?: number
): Promise<EntityAnnualHoliday[]> => {
  let query = supabase
    .from("entity_annual_holidays")
    .select(HOLIDAY_COLUMNS)
    .eq("organization_entity_id", entityId)
    .order("holiday_date", { ascending: true })
  if (year !== undefined) {
    query = query.eq("holiday_year", year)
  }
  const { data, error } = await query
  if (error) throw error
  return ((data as EntityAnnualHoliday[]) || []).map(normalizeAnnualHoliday)
}

/** Crea un día feriado en el calendario anual de la entidad. */
export const insertEntityAnnualHoliday = async (
  entityId: string,
  input: EntityAnnualHolidayInput
): Promise<EntityAnnualHoliday> => {
  const { data: entityRow, error: entityError } = await supabase
    .from("organization_entities")
    .select("company_client_id")
    .eq("id", entityId)
    .single()
  if (entityError || !entityRow) {
    throw new Error("No se encontró la entidad organizativa")
  }
  const year = Number(String(input.holiday_date).slice(0, 4))
  const { data, error } = await supabase
    .from("entity_annual_holidays")
    .insert({
      company_client_id: (entityRow as { company_client_id: string }).company_client_id,
      organization_entity_id: entityId,
      holiday_year: year,
      holiday_date: input.holiday_date,
      name: input.name.trim(),
      notes: input.notes?.trim() || null,
    })
    .select(HOLIDAY_COLUMNS)
    .single()
  if (error) {
    if (error.code === "23505") {
      throw new Error("Ya existe un día feriado registrado en esa fecha")
    }
    throw new Error(error.message || "No se pudo guardar el día feriado")
  }
  return normalizeAnnualHoliday(data as EntityAnnualHoliday)
}

/** Actualiza un día feriado del calendario anual de la entidad. */
export const updateEntityAnnualHoliday = async (
  holidayId: string,
  input: EntityAnnualHolidayInput
): Promise<EntityAnnualHoliday> => {
  const year = Number(String(input.holiday_date).slice(0, 4))
  const { data, error } = await supabase
    .from("entity_annual_holidays")
    .update({
      holiday_year: year,
      holiday_date: input.holiday_date,
      name: input.name.trim(),
      notes: input.notes?.trim() || null,
    })
    .eq("id", holidayId)
    .select(HOLIDAY_COLUMNS)
    .single()
  if (error) {
    if (error.code === "23505") {
      throw new Error("Ya existe un día feriado registrado en esa fecha")
    }
    throw new Error(error.message || "No se pudo actualizar el día feriado")
  }
  return normalizeAnnualHoliday(data as EntityAnnualHoliday)
}

/** Elimina un día feriado del calendario anual de la entidad. */
export const deleteEntityAnnualHoliday = async (holidayId: string): Promise<void> => {
  const { error } = await supabase.from("entity_annual_holidays").delete().eq("id", holidayId)
  if (error) throw new Error(error.message || "No se pudo eliminar el día feriado")
}

/** Detalle diario calculado por feriado dentro de una prenómina adicional, agrupado por trabajador. */
export const selectPrenominaHolidayEntries = async (
  periodId: string
): Promise<Record<string, PrenominaHolidayEntry[]>> => {
  const { data, error } = await supabase
    .from("prenomina_holiday_entries")
    .select("*")
    .eq("period_id", periodId)
    .order("holiday_date", { ascending: true })
  if (error) throw error
  const grouped: Record<string, PrenominaHolidayEntry[]> = {}
  ;((data as PrenominaHolidayEntry[]) || []).map(normalizeHolidayEntry).forEach((row) => {
    grouped[row.worker_entry_id] = grouped[row.worker_entry_id] || []
    grouped[row.worker_entry_id].push(row)
  })
  return grouped
}

/** Configuración CLA del Cargo actual del trabajador (Assignment vigente). */
export const rpcPrenominaClaConfig = async (entryId: string): Promise<PrenominaClaConfig> => {
  const { data, error } = await supabase.rpc("prenomina_cla_config", { p_entry_id: entryId })
  if (error) throw error
  return normalizeClaConfig((data || null) as Record<string, unknown> | null)
}

/** Abre (o crea) un período de prenómina (ordinario o de días feriados). Devuelve su identificador. */
export const rpcCreatePrenominaPeriod = async (
  entityId: string,
  year: number,
  month: number,
  options?: {
    periodType?: PrenominaPeriodType
    name?: string
    holidayIds?: string[] | null
  }
): Promise<string> => {
  const { data, error } = await supabase.rpc("prenomina_create_period", {
    p_entity_id: entityId,
    p_year: year,
    p_month: month,
    p_period_type: options?.periodType || "REGULAR",
    p_name: options?.name ?? null,
    p_holiday_ids: options?.holidayIds ?? null,
  })
  if (error) throw new Error(error.message || "No se pudo abrir la prenómina")
  return data as string
}

/** Guarda los ajustes de días feriados de un trabajador dentro de una prenómina de feriados. */
export const rpcSavePrenominaHolidayEntries = async (
  entryId: string,
  items: Array<{
    id: string
    worked: boolean
    pay_if_not_worked: boolean
    payment_multiplier: 1 | 2
    pay_tenure: boolean
    tenure_multiplier: 1 | 2
    daily_hours?: number
  }>
): Promise<void> => {
  const { error } = await supabase.rpc("prenomina_save_holiday_entries", {
    p_entry_id: entryId,
    p_items: items,
  })
  if (error) throw new Error(error.message || "No se pudo guardar el ajuste de días feriados")
}

/** Añade los trabajadores activos que falten y refresca los snapshots. Devuelve cuántos añadió. */
export const rpcRefreshPrenominaWorkers = async (periodId: string): Promise<number> => {
  const { data, error } = await supabase.rpc("prenomina_refresh_workers", {
    p_period_id: periodId,
  })
  if (error) throw new Error(error.message || "No se pudieron actualizar los trabajadores")
  return (data as number) || 0
}

/** Guarda la captura base del trabajador (días trabajados y datos del mes). */
export const rpcSavePrenominaInputs = async (
  entryId: string,
  workedDays: number,
  salaryScaleAmount: number | null,
  workdayHours: number | null
): Promise<void> => {
  const { error } = await supabase.rpc("prenomina_upsert_inputs", {
    p_entry_id: entryId,
    p_worked_days: workedDays,
    p_salary_scale_amount: salaryScaleAmount,
    p_workday_hours: workdayHours,
  })
  if (error) throw new Error(error.message || "No se pudieron guardar los datos de prenómina")
}

/** Guarda la captura CLA del trabajador (minutos por modalidad). */
export const rpcSavePrenominaCla = async (
  entryId: string,
  applied: boolean,
  dayUsed: boolean,
  dayMinutes: number,
  nightUsed: boolean,
  night1Minutes: number,
  night2Minutes: number
): Promise<void> => {
  const { error } = await supabase.rpc("prenomina_save_cla", {
    p_entry_id: entryId,
    p_applied: applied,
    p_day_used: dayUsed,
    p_day_minutes: dayMinutes,
    p_night_used: nightUsed,
    p_night1_minutes: night1Minutes,
    p_night2_minutes: night2Minutes,
  })
  if (error) throw error
}

/** Crea o actualiza un horario nocturno. Devuelve su identificador. */
export const rpcSavePrenominaNight = async (
  entryId: string,
  nightId: string | null,
  start: string,
  end: string,
  nights: number
): Promise<string> => {
  const { data, error } = await supabase.rpc("prenomina_save_night", {
    p_entry_id: entryId,
    p_night_id: nightId,
    p_start: start,
    p_end: end,
    p_nights: nights,
  })
  if (error) throw error
  return data as string
}

/** Elimina un horario nocturno del período. */
export const rpcDeletePrenominaNight = async (nightId: string): Promise<void> => {
  const { error } = await supabase.rpc("prenomina_delete_night", { p_night_id: nightId })
  if (error) throw error
}

/** Cierra el período (pasa a CERRADA y congela la captura). */
export const rpcClosePrenominaPeriod = async (periodId: string): Promise<void> => {
  const { error } = await supabase.rpc("prenomina_close_period", { p_period_id: periodId })
  if (error) throw error
}

/** Reabre el período (vuelve a BORRADOR). */
export const rpcReopenPrenominaPeriod = async (periodId: string): Promise<void> => {
  const { error } = await supabase.rpc("prenomina_reopen_period", { p_period_id: periodId })
  if (error) throw error
}

/** Elimina el período completo de prenómina (solo superadministrador). */
export const rpcDeletePrenominaPeriod = async (periodId: string): Promise<void> => {
  const { error } = await supabase.rpc("prenomina_delete_period", { p_period_id: periodId })
  if (error) throw new Error(error.message || "No se pudo eliminar el período de prenómina")
}

/** Resumen por plaza (incluye vacantes) de una prenómina de turnos rotativos. */
export const selectPrenominaRotationSeats = async (
  periodId: string
): Promise<PrenominaRotationSeat[]> => {
  const { data, error } = await supabase
    .from("prenomina_rotation_seats")
    .select("*")
    .eq("period_id", periodId)
    .order("position_name_snapshot", { ascending: true })
    .order("plaza_number", { ascending: true })
  if (error) throw error
  return ((data as PrenominaRotationSeat[]) || []).map(normalizeRotationSeat)
}

/** Comprueba si la entidad tiene al menos un puesto activo/existente en modo ROTATIVO. */
export const selectEntityHasRotativoPositions = async (entityId: string): Promise<boolean> => {
  const { data, error } = await supabase
    .from("organization_positions")
    .select("id")
    .eq("organization_entity_id", entityId)
    .eq("schedule_mode", "ROTATIVO")
    .limit(1)
  if (error) return false
  return Array.isArray(data) && data.length > 0
}

/** Guarda ajustes manuales (% exceso y/o horas reales netas) de una fila ROTATION. */
export const rpcSavePrenominaRotationOverrides = async (
  entryId: string,
  excessPercentOverride: number | null,
  realNetHoursOverride: number | null
): Promise<void> => {
  const { error } = await supabase.rpc("prenomina_save_rotation_overrides", {
    p_entry_id: entryId,
    p_excess_percent_override: excessPercentOverride,
    p_real_net_hours_override: realNetHoursOverride,
  })
  if (error) throw new Error(error.message || "No se pudieron guardar los ajustes de turnos rotativos")
}

/** Restaura la nocturnidad automática calculada desde los turnos reales del mes (ROTATION). */
export const rpcResetPrenominaRotationNights = async (entryId: string): Promise<void> => {
  const { error } = await supabase.rpc("prenomina_reset_rotation_nights", {
    p_entry_id: entryId,
  })
  if (error) throw new Error(error.message || "No se pudo restaurar la nocturnidad de los turnos")
}

/** Obtiene la modalidad (REGULAR/ROTATIVO) del puesto asociado a cada asignación. */
export const selectAssignmentScheduleModes = async (
  assignmentIds: string[]
): Promise<Record<string, "REGULAR" | "ROTATIVO">> => {
  const uniqueIds = Array.from(new Set(assignmentIds.filter(Boolean)))
  if (uniqueIds.length === 0) return {}
  const { data, error } = await supabase
    .from("worker_position_assignments")
    .select("id, position:organization_positions(schedule_mode)")
    .in("id", uniqueIds)
  if (error) return {}
  const out: Record<string, "REGULAR" | "ROTATIVO"> = {}
  for (const row of (data || []) as Array<{
    id: string
    position?: { schedule_mode?: string | null } | Array<{ schedule_mode?: string | null }> | null
  }>) {
    const pos = Array.isArray(row.position) ? row.position[0] : row.position
    out[row.id] = pos?.schedule_mode === "ROTATIVO" ? "ROTATIVO" : "REGULAR"
  }
  return out
}
