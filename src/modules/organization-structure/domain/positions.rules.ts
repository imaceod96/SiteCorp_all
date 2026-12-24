import type { PositionScheduleMode, PositionScheduleSegment } from "./entities"
import { DEFAULT_EXCESS_PERCENT, ROTATIVO_SCHEDULE_ENABLED } from "./rules"

/**
 * Puestos — reglas puras del formulario.
 *
 * El Puesto es un único registro con N plazas autorizadas (`authorized_quantity`): las
 * ocupadas y las vacantes se derivan de las asignaciones activas y NUNCA se guardan aquí.
 * La jornada (horas diarias, semanales y mensuales por separado), el lugar de trabajo y el
 * horario habitual son datos del puesto e indispensables para formalizar el contrato.
 *
 * Este archivo no duplica el reparto de plazas (`staffing.rules.ts`) ni el texto del horario
 * (`formatters.ts`): sólo valida y normaliza lo que envía el formulario.
 */

/** Tope de plazas autorizadas por puesto. */
export const MAX_AUTHORIZED_QUANTITY = 9999

/** "08:00:00" | "08:00" → "08:00" (la base de datos guarda `time`). */
export function normalizeScheduleTime(time: string): string {
  const [hours, minutes] = time.split(":")
  return `${(hours || "00").padStart(2, "0")}:${(minutes || "00").padStart(2, "0")}`
}

/**
 * Número opcional del formulario: null si está vacío, NaN si no es un número.
 * El NaN se conserva a propósito para poder distinguir «vacío» de «inválido».
 */
export function parseNullableNumber(raw: string): number | null {
  const trimmed = raw.trim().replace(",", ".")
  if (!trimmed) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : NaN
}

/** Segmentos del horario ordenados por día y hora de inicio. */
export function sortScheduleSegments(
  segments: PositionScheduleSegment[]
): PositionScheduleSegment[] {
  return [...segments].sort(
    (a, b) => a.day_of_week - b.day_of_week || a.start_time.localeCompare(b.start_time)
  )
}

/** Quita del borrador el segmento indicado (mismo día y mismo rango horario). */
export function removeScheduleSegment(
  segments: PositionScheduleSegment[],
  segment: PositionScheduleSegment
): PositionScheduleSegment[] {
  return segments.filter(
    (item) =>
      !(
        item.day_of_week === segment.day_of_week &&
        item.start_time === segment.start_time &&
        item.end_time === segment.end_time
      )
  )
}

/**
 * Añade a cada día seleccionado el rango horario del borrador, sin duplicar segmentos
 * idénticos. Devuelve los segmentos resultantes y el mensaje de error, si lo hubo.
 */
export function addDraftScheduleSegments(
  segments: PositionScheduleSegment[],
  draft: { days: number[]; start: string; end: string }
): { segments: PositionScheduleSegment[]; error: string | null } {
  if (draft.days.length === 0) {
    return { segments, error: "Selecciona al menos un día para el horario" }
  }
  if (!draft.start || !draft.end) {
    return { segments, error: "Indica la hora desde y hasta del horario" }
  }

  const start = normalizeScheduleTime(draft.start)
  const end = normalizeScheduleTime(draft.end)
  if (start === end) {
    return { segments, error: "La hora desde y hasta no pueden ser iguales" }
  }

  const next = [...segments]
  draft.days.forEach((day) => {
    const duplicated = next.some(
      (segment) =>
        segment.day_of_week === day &&
        normalizeScheduleTime(segment.start_time) === start &&
        normalizeScheduleTime(segment.end_time) === end
    )
    if (!duplicated) {
      next.push({ day_of_week: day, start_time: start, end_time: end })
    }
  })

  return { segments: next, error: null }
}

/** Segmentos tal como los espera la RPC atómica del puesto (`display_order` correlativo). */
export function positionSchedulePayload(segments: PositionScheduleSegment[]): {
  day_of_week: number
  start_time: string
  end_time: string
  display_order: number
}[] {
  return sortScheduleSegments(segments).map((segment, index) => ({
    day_of_week: segment.day_of_week,
    start_time: segment.start_time,
    end_time: segment.end_time,
    display_order: index + 1,
  }))
}

/**
 * Calcula las horas del turno entre hora de inicio y fin. Si end <= start
 * (p. ej. 19:00 → 19:00 o 20:00 → 08:00), suma 24h del día siguiente.
 */
export function computeShiftDurationHours(startTime: string, endTime: string): number | null {
  const start = timeToMinutes(startTime)
  const end = timeToMinutes(endTime)
  if (start === null || end === null) return null
  const minutes = end > start ? end - start : 24 * 60 - start + end
  return roundHours(minutes / 60)
}

/**
 * Valida si una hora (`HH:MM` o `HH:MM:SS`) está dentro de la ventana del turno
 * `[shiftStart, shiftEnd]`. Espejo de `public.is_time_within_shift_window`.
 */
export function isTimeWithinShiftWindow(
  time: string | null | undefined,
  shiftStart: string | null | undefined,
  shiftEnd: string | null | undefined
): boolean {
  if (!time || !shiftStart || !shiftEnd) return false
  const t = timeToMinutes(time)
  const s = timeToMinutes(shiftStart)
  const e = timeToMinutes(shiftEnd)
  if (t === null || s === null || e === null) return false
  if (s === e) return true
  if (s < e) return t >= s && t < e
  return t >= s || t < e
}

/** Suma `days` días calendario a una fecha ISO `YYYY-MM-DD`. */
export function addIsoDays(isoDate: string, days: number): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim())
  if (!match) return null
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (Number.isNaN(dt.getTime())) return null
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

/**
 * Propone la primera plaza libre entre `1..authorizedQuantity`.
 * Si todas están ocupadas, devuelve `null`.
 */
export function proposeFirstFreePlaza(
  authorizedQuantity: number,
  occupiedPlazas: Iterable<number | null | undefined>
): number | null {
  const used = new Set<number>()
  for (const plaza of occupiedPlazas) {
    if (typeof plaza === "number" && Number.isInteger(plaza) && plaza >= 1) {
      used.add(plaza)
    }
  }
  const max = Math.max(0, Math.floor(authorizedQuantity))
  for (let p = 1; p <= max; p += 1) {
    if (!used.has(p)) return p
  }
  return null
}

/**
 * Calcula las próximas `count` fechas teóricas de turno a partir del primer turno
 * y el número de plazas autorizadas (paso = `authorizedQuantity` días).
 */
export function computeNextShiftDates(
  firstShiftDate: string | null | undefined,
  authorizedQuantity: number,
  count = 5
): string[] {
  if (!firstShiftDate || !Number.isFinite(authorizedQuantity) || authorizedQuantity < 1) {
    return []
  }
  const step = Math.floor(authorizedQuantity)
  const dates: string[] = []
  for (let i = 0; i < count; i += 1) {
    const next = addIsoDays(firstShiftDate, i * step)
    if (!next) return []
    dates.push(next)
  }
  return dates
}

/** Versión histórica de rotación de un puesto (`position_rotation_versions`). */
export interface RotationVersionEntry {
  effective_from: string
  effective_to?: string | null
  authorized_quantity: number
  shift_start_time: string
  shift_end_time: string
  initial_plaza: number
}

function diffIsoDays(targetIso: string, baseIso: string): number {
  const targetMs = Date.UTC(
    Number(targetIso.slice(0, 4)),
    Number(targetIso.slice(5, 7)) - 1,
    Number(targetIso.slice(8, 10))
  )
  const baseMs = Date.UTC(
    Number(baseIso.slice(0, 4)),
    Number(baseIso.slice(5, 7)) - 1,
    Number(baseIso.slice(8, 10))
  )
  return Math.round((targetMs - baseMs) / 86_400_000)
}

/**
 * Calcula la plaza teórica (1..N) que corresponde a `targetDate` según las versiones
 * de rotación. Espejo de `public.compute_theoretical_plaza`:
 * - Si `targetDate` cae dentro de una versión (`effective_from <= d <= effective_to|∞`), usa esa versión.
 * - Si es anterior a la primera versión, extiende el ciclo hacia atrás con módulo positivo.
 * - Si cae en un hueco tras una versión cerrada, devuelve `null`.
 */
export function computeTheoreticalPlazaForDate(
  versions: RotationVersionEntry[],
  targetDate: string | null | undefined
): number | null {
  if (!targetDate || versions.length === 0) return null
  const dateStr = targetDate.trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null

  const sortedAsc = [...versions].sort((a, b) =>
    a.effective_from.slice(0, 10).localeCompare(b.effective_from.slice(0, 10))
  )

  const covering = [...sortedAsc]
    .reverse()
    .find((v) => {
      const from = v.effective_from.slice(0, 10)
      const to = v.effective_to ? v.effective_to.slice(0, 10) : null
      return from <= dateStr && (to === null || to >= dateStr)
    })

  const chosen =
    covering ??
    (dateStr < sortedAsc[0].effective_from.slice(0, 10) ? sortedAsc[0] : null)

  if (!chosen) return null

  const qty = Math.floor(chosen.authorized_quantity)
  if (qty < 1) return null

  const diffDays = diffIsoDays(dateStr, chosen.effective_from.slice(0, 10))
  return ((((chosen.initial_plaza - 1 + diffDays) % qty) + qty) % qty) + 1
}

/**
 * Propone la plaza para el día de primer turno indicado:
 * - Si no hay versión vigente para esa fecha: plaza 1 (o la libre más baja si la 1 está ocupada).
 * - Si hay versión vigente: la plaza teórica de ese día; si está ocupada, la libre más baja con aviso.
 */
export function proposePlazaForFirstShiftDate(input: {
  authorizedQuantity: number
  versions: RotationVersionEntry[]
  firstShiftDate: string | null | undefined
  occupiedPlazas: Iterable<number | null | undefined>
}): { plaza: number | null; theoreticalPlaza: number | null; fallbackWarning: string | null } {
  const used = new Set<number>()
  for (const plaza of input.occupiedPlazas) {
    if (typeof plaza === "number" && Number.isInteger(plaza) && plaza >= 1) {
      used.add(plaza)
    }
  }

  const theoretical = computeTheoreticalPlazaForDate(input.versions, input.firstShiftDate)
  if (theoretical === null) {
    if (!used.has(1) && input.authorizedQuantity >= 1) {
      return { plaza: 1, theoreticalPlaza: null, fallbackWarning: null }
    }
    const fallback = proposeFirstFreePlaza(input.authorizedQuantity, used)
    return {
      plaza: fallback,
      theoreticalPlaza: null,
      fallbackWarning:
        fallback !== null
          ? `La plaza 1 ya está ocupada; se propone la plaza libre más baja (${fallback}).`
          : "No quedan plazas libres disponibles en este puesto.",
    }
  }

  if (!used.has(theoretical)) {
    return { plaza: theoretical, theoreticalPlaza: theoretical, fallbackWarning: null }
  }

  const fallback = proposeFirstFreePlaza(input.authorizedQuantity, used)
  return {
    plaza: fallback,
    theoreticalPlaza: theoretical,
    fallbackWarning:
      fallback !== null
        ? `La plaza teórica del día (${theoretical}) ya está ocupada; se propone la plaza libre más baja (${fallback}).`
        : `La plaza teórica del día (${theoretical}) ya está ocupada y no quedan plazas libres.`,
  }
}

/**
 * Si el turno cruza la medianoche (`shiftEnd < shiftStart`) y la hora elegida es anterior
 * a `shiftStart` (p. ej. 03:00 en turno 19:00–07:00), devuelve la fecha calendario real
 * del día siguiente (madrugada posterior).
 */
export function resolveOvernightShiftRealDate(
  shiftDate: string | null | undefined,
  time: string | null | undefined,
  shiftStart: string | null | undefined,
  shiftEnd: string | null | undefined
): string | null {
  if (!shiftDate || !time || !shiftStart || !shiftEnd) return null
  const s = timeToMinutes(shiftStart)
  const e = timeToMinutes(shiftEnd)
  const t = timeToMinutes(time)
  if (s === null || e === null || t === null) return null
  if (e < s && t < s) {
    return addIsoDays(shiftDate, 1)
  }
  return null
}

export interface PositionFormValidation {
  error: string | null
  quantity: number
  dailyHours: number | null
  weeklyHours: number | null
  monthlyHours: number | null
  breakMinutes: number | null
  scheduleMode: PositionScheduleMode
  excessPercent: number
}

/**
 * Valida el formulario del puesto y devuelve el primer error junto con los valores ya
 * convertidos. En `ROTATIVO`, las horas diarias/semanales/mensuales se guardan como `null`.
 */
export function validatePositionInput(input: {
  jobId: string
  jobExists: boolean
  name: string
  authorizedQuantity: string
  workLocation: string
  dailyHours: string
  weeklyHours: string
  monthlyHours: string
  breakMinutes: string
  segmentsCount: number
  scheduleNotes: string
  scheduleMode?: PositionScheduleMode
  shiftStartTime?: string
  shiftEndTime?: string
  excessPercent?: string
  /** Override exclusivo para pruebas automatizadas del interruptor único (Regla 10). */
  rotativoEnabled?: boolean
}): PositionFormValidation {
  const scheduleMode: PositionScheduleMode = input.scheduleMode ?? "REGULAR"
  const rotativoEnabled = input.rotativoEnabled ?? ROTATIVO_SCHEDULE_ENABLED
  const quantity = parseInt(input.authorizedQuantity, 10)
  const isRotativo = scheduleMode === "ROTATIVO"
  const daily = isRotativo ? null : parseNullableNumber(input.dailyHours)
  const weekly = isRotativo ? null : parseNullableNumber(input.weeklyHours)
  const monthly = isRotativo ? null : parseNullableNumber(input.monthlyHours)
  const breakValue = parseNullableNumber(input.breakMinutes)
  const rawExcess = parseNullableNumber(input.excessPercent ?? String(DEFAULT_EXCESS_PERCENT))
  const excessPercent = isRotativo ? (rawExcess ?? DEFAULT_EXCESS_PERCENT) : DEFAULT_EXCESS_PERCENT

  const invalid = (error: string): PositionFormValidation => ({
    error,
    quantity,
    dailyHours: daily,
    weeklyHours: weekly,
    monthlyHours: monthly,
    breakMinutes: breakValue,
    scheduleMode,
    excessPercent: Number.isFinite(excessPercent) ? excessPercent : DEFAULT_EXCESS_PERCENT,
  })

  if (!input.jobId) return invalid("El cargo es obligatorio")
  if (!input.name) return invalid("El nombre del puesto es obligatorio")
  if (!input.jobExists) return invalid("El cargo seleccionado no es válido")

  if (isNaN(quantity) || quantity < 1) {
    return invalid("La cantidad de puestos debe ser un número entero mayor o igual a 1")
  }
  if (quantity > MAX_AUTHORIZED_QUANTITY) {
    return invalid(`La cantidad de puestos no puede superar ${MAX_AUTHORIZED_QUANTITY}`)
  }

  if (scheduleMode !== "REGULAR" && scheduleMode !== "ROTATIVO") {
    return invalid("La modalidad de horario no es válida")
  }
  if (isRotativo && !rotativoEnabled) {
    return invalid("La modalidad de turnos ROTATIVO aún no está habilitada")
  }

  if (!input.workLocation.trim()) return invalid("El lugar de trabajo es obligatorio")
  if (!isRotativo) {
    if (
      daily === null || daily <= 0 ||
      weekly === null || weekly <= 0 ||
      monthly === null || monthly <= 0
    ) {
      return invalid(
        "La jornada es obligatoria: indica horas diarias, semanales y mensuales mayores que 0"
      )
    }
  }
  if (breakValue === null) return invalid("El descanso (minutos) es obligatorio")

  if (!isRotativo) {
    if (input.segmentsCount === 0 && !input.scheduleNotes.trim()) {
      return invalid("El horario es obligatorio: añade segmentos de horario o una descripción")
    }
    const hourFields: [string, number | null][] = [
      ["Horas diarias", daily],
      ["Horas semanales", weekly],
      ["Horas mensuales", monthly],
    ]
    for (const [label, value] of hourFields) {
      if (value !== null && (Number.isNaN(value) || value < 0)) {
        return invalid(`${label} debe ser un número mayor o igual a 0`)
      }
    }
  } else {
    if (!(input.shiftStartTime ?? "").trim() || !(input.shiftEndTime ?? "").trim()) {
      return invalid("La hora de inicio y la hora de fin del turno son obligatorias")
    }
    if (Number.isNaN(excessPercent) || excessPercent < 0) {
      return invalid("El porcentaje por exceso de horas debe ser mayor o igual a 0")
    }
  }

  if (breakValue !== null) {
    if (Number.isNaN(breakValue) || breakValue < 0) {
      return invalid("El descanso debe ser un número de minutos mayor o igual a 0")
    }
    if (!Number.isInteger(breakValue)) {
      return invalid("El descanso debe expresarse en minutos enteros")
    }
  }

  return {
    error: null,
    quantity,
    dailyHours: daily,
    weeklyHours: weekly,
    monthlyHours: monthly,
    breakMinutes: breakValue,
    scheduleMode,
    excessPercent: Math.round(excessPercent * 100) / 100,
  }
}

export interface ScheduledWeeklyHoursSummary {
  grossHours: number
  effectiveHours: number
  segmentCount: number
}

function timeToMinutes(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(time.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null
  return hours * 60 + minutes
}

function roundHours(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * Calcula las horas semanales brutas y efectivas (descontando el descanso por tramo cuando aplica)
 * a partir de los segmentos del horario habitual. Soporta turnos que cruzan medianoche.
 */
export function calculateScheduledWeeklyHours(
  segments: Pick<PositionScheduleSegment, "start_time" | "end_time">[],
  breakMinutes: number | null = 0
): ScheduledWeeklyHoursSummary {
  const safeBreak = breakMinutes && breakMinutes > 0 ? breakMinutes : 0
  let grossMinutes = 0
  let effectiveMinutes = 0

  for (const segment of segments) {
    const start = timeToMinutes(segment.start_time)
    const end = timeToMinutes(segment.end_time)
    if (start === null || end === null || start === end) continue
    const duration = end > start ? end - start : 24 * 60 - start + end
    grossMinutes += duration
    effectiveMinutes += safeBreak > 0 && duration > safeBreak ? duration - safeBreak : duration
  }

  return {
    grossHours: roundHours(grossMinutes / 60),
    effectiveHours: roundHours(effectiveMinutes / 60),
    segmentCount: segments.length,
  }
}

/**
 * Devuelve un aviso informativo (no bloqueante) cuando las horas semanales declaradas no coinciden
 * con el total de horas del horario habitual configurado.
 */
export function getScheduleWeeklyHoursWarning(input: {
  segments: Pick<PositionScheduleSegment, "start_time" | "end_time">[]
  weeklyHours: number | null
  breakMinutes: number | null
  scheduleMode?: PositionScheduleMode | null
}): string | null {
  if (input.scheduleMode && input.scheduleMode !== "REGULAR") {
    return null
  }
  if (
    input.segments.length === 0 ||
    input.weeklyHours === null ||
    Number.isNaN(input.weeklyHours) ||
    input.weeklyHours <= 0
  ) {
    return null
  }

  const summary = calculateScheduledWeeklyHours(input.segments, input.breakMinutes)
  const tolerance = 0.05
  if (
    Math.abs(summary.effectiveHours - input.weeklyHours) <= tolerance ||
    Math.abs(summary.grossHours - input.weeklyHours) <= tolerance
  ) {
    return null
  }

  const hasBreakDifference = Math.abs(summary.grossHours - summary.effectiveHours) > tolerance
  const scheduleLabel = hasBreakDifference
    ? `${summary.effectiveHours} h efectivas (${summary.grossHours} h brutas)`
    : `${summary.effectiveHours} h`

  return `Las horas semanales declaradas (${input.weeklyHours} h) no coinciden con la suma del horario habitual (${scheduleLabel} en ${summary.segmentCount} tramo(s)). Verifica si corresponde a sábados alternos u otra distribución.`
}

/** Mensaje de error del guardado del puesto (conflicto de código único o detalle de BD). */
export function positionSaveErrorMessage(error: unknown): string {
  let message = ""
  if (error instanceof Error) {
    message = error.message
  } else if (error && typeof error === "object") {
    const record = error as { message?: unknown; details?: unknown; hint?: unknown }
    const parts = [record.message, record.details, record.hint]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    message = parts.join(" — ")
  } else if (typeof error === "string") {
    message = error
  }

  if (!message.trim()) {
    return "Error al guardar el puesto"
  }
  if (
    message.includes("organization_positions_entity_code_unique") ||
    message.includes("organization_positions_job_id_code_unique")
  ) {
    return "Conflicto de código, inténtalo de nuevo"
  }
  return message
}

/**
 * Ordena los puestos respetando:
 *   1. El orden del área (`area.hierarchy_order`, luego `area.name`).
 *   2. Dentro del área, el orden del cargo (`job.hierarchy_order`, luego `job.name`).
 *   3. Dentro del cargo, el orden del puesto (`position.position_order`, luego `position.name`).
 */
export function sortPositionsByHierarchyOrder<
  T extends {
    name: string
    position_order?: number
    job_id?: string
    job?: {
      id?: string
      name?: string | null
      hierarchy_order?: number
      area_id?: string
      area?: { id?: string | null; name?: string | null; hierarchy_order?: number } | null
    } | null
  },
>(
  positions: T[],
  areas: { id: string; name: string; hierarchy_order: number }[] = [],
  jobs: { id: string; name: string; hierarchy_order: number; area_id: string }[] = []
): T[] {
  const areaById = new Map(areas.map((a) => [a.id, a]))
  const jobById = new Map(jobs.map((j) => [j.id, j]))

  return [...positions].sort((a, b) => {
    const jobIdA = a.job_id || a.job?.id || ""
    const jobIdB = b.job_id || b.job?.id || ""
    const jobA = jobById.get(jobIdA)
    const jobB = jobById.get(jobIdB)

    const areaIdA = jobA?.area_id || a.job?.area_id || a.job?.area?.id || ""
    const areaIdB = jobB?.area_id || b.job?.area_id || b.job?.area?.id || ""
    const areaA = areaById.get(areaIdA)
    const areaB = areaById.get(areaIdB)

    const areaOrderA =
      areaA?.hierarchy_order ?? a.job?.area?.hierarchy_order ?? Number.MAX_SAFE_INTEGER
    const areaOrderB =
      areaB?.hierarchy_order ?? b.job?.area?.hierarchy_order ?? Number.MAX_SAFE_INTEGER
    if (areaOrderA !== areaOrderB) return areaOrderA - areaOrderB

    const areaNameA = areaA?.name || a.job?.area?.name || ""
    const areaNameB = areaB?.name || b.job?.area?.name || ""
    const areaNameCmp = areaNameA.localeCompare(areaNameB)
    if (areaNameCmp !== 0) return areaNameCmp

    const jobOrderA =
      jobA?.hierarchy_order ?? a.job?.hierarchy_order ?? Number.MAX_SAFE_INTEGER
    const jobOrderB =
      jobB?.hierarchy_order ?? b.job?.hierarchy_order ?? Number.MAX_SAFE_INTEGER
    if (jobOrderA !== jobOrderB) return jobOrderA - jobOrderB

    const jobNameA = jobA?.name || a.job?.name || ""
    const jobNameB = jobB?.name || b.job?.name || ""
    const jobNameCmp = jobNameA.localeCompare(jobNameB)
    if (jobNameCmp !== 0) return jobNameCmp

    const posOrderA = a.position_order ?? 0
    const posOrderB = b.position_order ?? 0
    if (posOrderA !== posOrderB) return posOrderA - posOrderB

    return a.name.localeCompare(b.name)
  })
}

