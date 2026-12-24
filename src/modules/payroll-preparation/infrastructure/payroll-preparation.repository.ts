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
  RotationExportDayRow,
  RotationExportPositionMeta,
  RotationExportVersionSegment,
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

const pad2 = (n: number) => String(n).padStart(2, "0")

const addDaysUtc = (isoDate: string, delta: number): string => {
  const d = new Date(`${isoDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}

const daysBetweenIso = (fromIso: string, toIso: string): number => {
  const a = new Date(`${fromIso}T00:00:00Z`).getTime()
  const b = new Date(`${toIso}T00:00:00Z`).getTime()
  return Math.round((b - a) / 86_400_000)
}

const parseLocalTimestampMs = (raw: string): number => {
  const normalized = String(raw).replace(" ", "T").slice(0, 16)
  const [datePart, timePart = "00:00"] = normalized.split("T")
  const [y, m, d] = datePart.split("-").map(Number)
  const [hh, mm] = timePart.split(":").map(Number)
  return Date.UTC(y, m - 1, d, hh || 0, mm || 0)
}

const hhmm = (raw: string | null | undefined): string | null => {
  if (!raw) return null
  const match = String(raw).match(/(\d{2}:\d{2})/)
  return match ? match[1] : null
}

export type RawRotationExportPosition = {
  id: string
  name: string
  schedule_mode: string | null
  authorized_quantity: number | null
  shift_start_time: string | null
  shift_end_time: string | null
  job?:
    | { name?: string | null; area?: { name?: string | null } | Array<{ name?: string | null }> | null }
    | Array<{ name?: string | null; area?: { name?: string | null } | Array<{ name?: string | null }> | null }>
    | null
}

export type RawRotationExportVersion = {
  position_id: string
  effective_from: string
  effective_to: string | null
  authorized_quantity: number
  initial_plaza: number
  shift_start_time: string | null
  shift_end_time: string | null
}

export type RawRotationExportShift = {
  position_id: string
  shift_date: string
  start_at: string
  end_at: string
  source: string | null
  worker?:
    | { first_name?: string | null; first_surname?: string | null; second_surname?: string | null }
    | Array<{ first_name?: string | null; first_surname?: string | null; second_surname?: string | null }>
    | null
}

/**
 * Construye metadatos históricos de puestos (horas de turno del mes + tramos de versiones vigentes)
 * y las filas diarias de «Rotación» a partir de datos crudos.
 */
export const buildRotationExportContextFromData = (
  year: number,
  month: number,
  relevantPositions: RawRotationExportPosition[],
  verRows: RawRotationExportVersion[],
  shiftRows: RawRotationExportShift[],
  holidayDates: string[]
): {
  positions: RotationExportPositionMeta[]
  days: RotationExportDayRow[]
} => {
  const monthStartIso = `${year}-${pad2(month)}-01`
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const monthEndIso = `${year}-${pad2(month)}-${pad2(lastDayOfMonth)}`
  const prevLastDayIso = addDaysUtc(monthStartIso, -1)
  const monthStartMs = parseLocalTimestampMs(`${monthStartIso}T00:00`)
  const monthEndExclusiveMs = parseLocalTimestampMs(`${addDaysUtc(monthEndIso, 1)}T00:00`)
  const holidaySet = new Set(holidayDates.map((d) => String(d).slice(0, 10)))

  const versionsByPos = new Map<string, RawRotationExportVersion[]>()
  for (const v of verRows) {
    const list = versionsByPos.get(v.position_id) || []
    list.push(v)
    versionsByPos.set(v.position_id, list)
  }
  for (const list of versionsByPos.values()) {
    list.sort((a, b) => a.effective_from.localeCompare(b.effective_from))
  }

  const shiftsByPosDate = new Map<string, RawRotationExportShift[]>()
  for (const s of shiftRows) {
    const key = `${s.position_id}::${String(s.shift_date).slice(0, 10)}`
    const list = shiftsByPosDate.get(key) || []
    list.push(s)
    shiftsByPosDate.set(key, list)
  }

  const findVersionOn = (posId: string, dateIso: string): RawRotationExportVersion | null => {
    const list = versionsByPos.get(posId) || []
    let match: RawRotationExportVersion | null = null
    for (const v of list) {
      if (v.effective_from <= dateIso && (!v.effective_to || v.effective_to >= dateIso)) {
        match = v
      }
    }
    return match
  }

  const computeTheoreticalPlaza = (ver: RawRotationExportVersion, dateIso: string): number => {
    const q = Math.max(1, Number(ver.authorized_quantity || 1))
    const offset = Number(ver.initial_plaza || 1) - 1 + daysBetweenIso(ver.effective_from, dateIso)
    return (((offset % q) + q) % q) + 1
  }

  const overlapsHoliday = (startMs: number, endMs: number, shiftDateIso: string): boolean => {
    if (holidaySet.has(shiftDateIso)) return true
    for (const h of holidaySet) {
      const hStart = parseLocalTimestampMs(`${h}T00:00`)
      const hEnd = parseLocalTimestampMs(`${addDaysUtc(h, 1)}T00:00`)
      if (Math.min(endMs, hEnd) > Math.max(startMs, hStart)) return true
    }
    return false
  }

  const positions: RotationExportPositionMeta[] = []
  const days: RotationExportDayRow[] = []

  for (const pos of relevantPositions) {
    const job = Array.isArray(pos.job) ? pos.job[0] : pos.job
    const area = job && (Array.isArray(job.area) ? job.area[0] : job.area)

    let monthShiftHours = 0
    const segmentBuilder: Array<{ _ver: RawRotationExportVersion } & RotationExportVersionSegment> = []

    let cursor = prevLastDayIso
    while (cursor <= monthEndIso) {
      const ver = findVersionOn(pos.id, cursor)
      const tp = ver ? computeTheoreticalPlaza(ver, cursor) : null

      // Punto 4: calcular las horas de turno del mes con las versiones y horarios de cada día (haya o no trabajador)
      if (ver) {
        const st = hhmm(ver.shift_start_time)
        const et = hhmm(ver.shift_end_time)
        if (st && et) {
          const crosses = et <= st
          const startMs = parseLocalTimestampMs(`${cursor}T${st}`)
          const endDate = crosses ? addDaysUtc(cursor, 1) : cursor
          let endMs = parseLocalTimestampMs(`${endDate}T${et}`)

          const nextCursor = addDaysUtc(cursor, 1)
          const nextVer = findVersionOn(pos.id, nextCursor)
          if (nextVer && nextVer !== ver && nextVer.shift_start_time) {
            const nextSt = hhmm(nextVer.shift_start_time)
            if (nextSt) {
              const nextStartMs = parseLocalTimestampMs(`${nextCursor}T${nextSt}`)
              const oldNextStartMs = parseLocalTimestampMs(`${nextCursor}T${st}`)
              if (et === st && endMs === oldNextStartMs && nextStartMs > startMs) {
                endMs = nextStartMs
              } else if (endMs > nextStartMs && nextStartMs > startMs) {
                endMs = nextStartMs
              }
            }
          }

          const ovStart = Math.max(startMs, monthStartMs)
          const ovEnd = Math.min(endMs, monthEndExclusiveMs)
          if (ovEnd > ovStart) {
            monthShiftHours += (ovEnd - ovStart) / 3_600_000
          }
        }
      }

      // Punto 5: tramos de versiones vigentes dentro del mes [monthStartIso .. monthEndIso]
      if (cursor >= monthStartIso && ver) {
        const lastSeg = segmentBuilder[segmentBuilder.length - 1]
        if (lastSeg && lastSeg._ver === ver) {
          lastSeg.to_date = cursor
        } else {
          segmentBuilder.push({
            _ver: ver,
            from_date: cursor,
            to_date: cursor,
            shift_start_time: hhmm(ver.shift_start_time),
            shift_end_time: hhmm(ver.shift_end_time),
            authorized_quantity: Number(ver.authorized_quantity || 0),
          })
        }
      }

      const dayShifts = shiftsByPosDate.get(`${pos.id}::${cursor}`) || []
      if (dayShifts.length === 0) {
        if (ver) {
          days.push({
            position_id: pos.id,
            position_name: pos.name,
            shift_date: cursor,
            start_time: hhmm(ver.shift_start_time),
            end_time: hhmm(ver.shift_end_time),
            theoretical_plaza: tp,
            worker_name: null,
            hours_in_month: 0,
            is_manual: false,
            is_holiday: holidaySet.has(cursor),
            is_uncovered: true,
          })
        }
      } else {
        for (const s of dayShifts) {
          const workerObj = Array.isArray(s.worker) ? s.worker[0] : s.worker
          const workerName = workerObj
            ? [workerObj.first_name, workerObj.first_surname, workerObj.second_surname]
                .filter(Boolean)
                .join(" ")
                .trim()
            : null
          const startMs = parseLocalTimestampMs(s.start_at)
          const endMs = parseLocalTimestampMs(s.end_at)
          const ovStart = Math.max(startMs, monthStartMs)
          const ovEnd = Math.min(endMs, monthEndExclusiveMs)
          const hoursInMonth = ovEnd > ovStart ? Math.round(((ovEnd - ovStart) / 3_600_000) * 100) / 100 : 0

          days.push({
            position_id: pos.id,
            position_name: pos.name,
            shift_date: cursor,
            start_time: hhmm(s.start_at),
            end_time: hhmm(s.end_at),
            theoretical_plaza: tp,
            worker_name: workerName || null,
            hours_in_month: hoursInMonth,
            is_manual: s.source === "MANUAL",
            is_holiday: overlapsHoliday(startMs, endMs, cursor),
            is_uncovered: false,
          })
        }
      }

      cursor = addDaysUtc(cursor, 1)
    }

    const versionSegments: RotationExportVersionSegment[] = segmentBuilder.map(
      ({ from_date, to_date, shift_start_time, shift_end_time, authorized_quantity }) => ({
        from_date,
        to_date,
        shift_start_time,
        shift_end_time,
        authorized_quantity,
      })
    )
    const primarySeg = versionSegments[versionSegments.length - 1] ?? null

    positions.push({
      position_id: pos.id,
      position_name: pos.name,
      job_name: job?.name ?? null,
      area_name: area?.name ?? null,
      shift_start_time: primarySeg ? primarySeg.shift_start_time : hhmm(pos.shift_start_time),
      shift_end_time: primarySeg ? primarySeg.shift_end_time : hhmm(pos.shift_end_time),
      authorized_quantity: primarySeg ? primarySeg.authorized_quantity : Number(pos.authorized_quantity || 0),
      covered_count: 0,
      month_shift_hours: Math.round(monthShiftHours * 100) / 100,
      version_segments: versionSegments,
    })
  }

  return { positions, days }
}

/**
 * Carga metadatos de puestos ROTATIVO y el calendario diario («Rotación») desde el último
 * día del mes anterior hasta el último día del mes para exportar el Excel de Fase E.
 * Usa tablas con RLS habilitado para `prenomina.view` / `prenomina.manage`.
 */
export const selectRotationExportContext = async (
  entityId: string,
  year: number,
  month: number,
  positionIds: string[],
  holidayDates: string[]
): Promise<{
  positions: RotationExportPositionMeta[]
  days: RotationExportDayRow[]
}> => {
  const monthStartIso = `${year}-${pad2(month)}-01`
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const monthEndIso = `${year}-${pad2(month)}-${pad2(lastDayOfMonth)}`
  const prevLastDayIso = addDaysUtc(monthStartIso, -1)

  const { data: posRows, error: posErr } = await supabase
    .from("organization_positions")
    .select(
      "id, name, schedule_mode, authorized_quantity, shift_start_time, shift_end_time, job:organization_jobs(name, area:organization_areas(name))"
    )
    .eq("organization_entity_id", entityId)
    .order("name", { ascending: true })

  if (posErr) throw posErr

  const wantedIds = new Set(positionIds.filter(Boolean))
  const relevantPositions = ((posRows || []) as RawRotationExportPosition[]).filter(
    (p) => p.schedule_mode === "ROTATIVO" || wantedIds.has(p.id)
  )

  if (relevantPositions.length === 0) {
    return { positions: [], days: [] }
  }

  const posIds = relevantPositions.map((p) => p.id)

  const [
    { data: verRows, error: verErr },
    { data: shiftRows, error: shiftErr },
  ] = await Promise.all([
    supabase
      .from("position_rotation_versions")
      .select("position_id, effective_from, effective_to, authorized_quantity, initial_plaza, shift_start_time, shift_end_time")
      .in("position_id", posIds)
      .order("effective_from", { ascending: true }),
    supabase
      .from("position_shifts")
      .select("position_id, shift_date, start_at, end_at, source, worker:workers(first_name, first_surname, second_surname)")
      .in("position_id", posIds)
      .gte("shift_date", prevLastDayIso)
      .lte("shift_date", monthEndIso)
      .order("shift_date", { ascending: true })
      .order("start_at", { ascending: true }),
  ])

  if (verErr) throw verErr
  if (shiftErr) throw shiftErr

  return buildRotationExportContextFromData(
    year,
    month,
    relevantPositions,
    (verRows || []) as RawRotationExportVersion[],
    (shiftRows || []) as RawRotationExportShift[],
    holidayDates
  )
}
