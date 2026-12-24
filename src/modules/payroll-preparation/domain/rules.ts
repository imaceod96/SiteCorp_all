import { todayIsoInCuba } from "@/utils/cuba-date"
import type {
  EntityAnnualHoliday,
  EntityAnnualHolidayInput,
  PrenominaClaConfig,
  PrenominaHolidayConfigInput,
  PrenominaHolidayEntry,
  PrenominaNightInput,
  PrenominaPeriod,
  PrenominaPeriodType,
  PrenominaStatus,
  PrenominaWorkerEntry,
} from "./entities"

/**
 * Prenómina — Reglas, cálculos y validaciones puras (Domain).
 *
 * El cálculo DEFINITIVO vive en la base de datos (RPC `prenomina_*`): este módulo reproduce
 * EXACTAMENTE las mismas constantes y fórmulas para previsualizar en la interfaz y para
 * exportar. No introduce conceptos, tarifas ni redondeos nuevos.
 *
 * CLA y Nocturnidad son conceptos DISTINTOS e independientes y ambos coexisten.
 */

/** Regla fija de negocio: divisor de horas del salario escala. NO depende del mes. */
export const MONTHLY_SALARY_HOURS_DIVISOR = 190.6

/** Tarifa adicional nocturnidad — Tramo 19:00–23:00 (CUP/hora). */
export const NIGHT_RATE_19_23 = 0.6

/** Tarifa adicional nocturnidad — Tramo 23:00–07:00 (CUP/hora). */
export const NIGHT_RATE_23_07 = 1.15

export const PRENOMINA_STATUS_LABELS: Record<string, string> = {
  BORRADOR: "Borrador",
  CERRADA: "Cerrada",
}

export const PRENOMINA_TYPE_LABELS: Record<PrenominaPeriodType, string> = {
  REGULAR: "Ordinaria",
  HOLIDAY: "Días feriados",
  ROTATION: "Turnos rotativos",
}

export const MONTH_LABELS = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
]

/** ¿El período está cerrado (sólo consulta, sin captura)? */
export const isPeriodClosed = (status: PrenominaStatus | string | null | undefined): boolean =>
  status === "CERRADA"

/** ¿Puede verse la prenómina con estos permisos? `prenomina.view` o `prenomina.manage`. */
export const canViewPrenomina = (permissions: string[]): boolean =>
  permissions.includes("prenomina.view") || permissions.includes("prenomina.manage")

/** ¿Puede capturarse/cerrarse la prenómina con estos permisos? `prenomina.manage`. */
export const canManagePrenomina = (permissions: string[]): boolean =>
  permissions.includes("prenomina.manage")

/**
 * ¿Puede eliminar un período completo de prenómina?
 * Exclusivo del superadministrador de plataforma (el backend exige `is_platform_superadmin()`).
 */
export const canDeletePrenominaPeriod = (isPlatformSuperAdmin: boolean): boolean =>
  isPlatformSuperAdmin === true

// ---------------------------------------------------------------------------
// Configuración CLA del período
// ---------------------------------------------------------------------------

/** Construye la configuración CLA a partir del snapshot congelado del registro. */
export function claConfigFromEntry(entry: PrenominaWorkerEntry): PrenominaClaConfig {
  const t = (value: string | null | undefined) => (value ? String(value).slice(0, 5) : null)
  return {
    applicable: entry.cla_day_enabled || entry.cla_night_enabled,
    day_enabled: entry.cla_day_enabled,
    day_rate: entry.cla_day_hourly_rate,
    night_enabled: entry.cla_night_enabled,
    night1_start: t(entry.cla_night1_start),
    night1_end: t(entry.cla_night1_end),
    night1_rate: entry.cla_night1_hourly_rate,
    night2_start: t(entry.cla_night2_start),
    night2_end: t(entry.cla_night2_end),
    night2_rate: entry.cla_night2_hourly_rate,
  }
}

// ---------------------------------------------------------------------------
// Nocturnidad (tramos fijos 19:00–23:00 y 23:00–07:00)
// ---------------------------------------------------------------------------

export interface NightOverlapHours {
  hours19_23: number
  hours23_07: number
}

const timeToMinutes = (time: string): number => {
  const [h, m] = String(time || "00:00").split(":")
  return Number(h) * 60 + Number(m || 0)
}

/**
 * Horas reales del horario introducido que se solapan con cada tramo nocturno,
 * contemplando horarios que cruzan medianoche (19:00 → 07:00) y parciales.
 */
export function computeNightOverlapHours(start: string, end: string): NightOverlapHours {
  const s = timeToMinutes(start)
  let e = timeToMinutes(end)
  if (e <= s) e += 1440

  const overlap = (a: number, b: number) => Math.max(0, Math.min(e, b) - Math.max(s, a))

  let m1 = 0
  let m2 = 0
  for (const k of [-1440, 0, 1440]) {
    m1 += overlap(1140 + k, 1380 + k) // 19:00–23:00
    m2 += overlap(1380 + k, 1860 + k) // 23:00–07:00 (cruza medianoche)
  }
  const round2 = (n: number) => Math.round(n * 100) / 100
  return { hours19_23: round2(m1 / 60), hours23_07: round2(m2 / 60) }
}

export interface NightPreview {
  hours19_23: number
  hours23_07: number
  payment19_23: number
  payment23_07: number
  totalPayment: number
}

export function computeNightPreview(start: string, end: string, nights: number): NightPreview {
  const { hours19_23, hours23_07 } = computeNightOverlapHours(start, end)
  const safeNights = Math.max(0, nights || 0)
  const payment19_23 = Math.round(hours19_23 * NIGHT_RATE_19_23 * safeNights * 100) / 100
  const payment23_07 = Math.round(hours23_07 * NIGHT_RATE_23_07 * safeNights * 100) / 100
  return {
    hours19_23,
    hours23_07,
    payment19_23,
    payment23_07,
    totalPayment: Math.round((payment19_23 + payment23_07) * 100) / 100,
  }
}

// ---------------------------------------------------------------------------
// CLA — Condiciones Laborales Anormales
// ---------------------------------------------------------------------------

export interface ClaPreviewInput {
  applied: boolean
  dayEnabled: boolean
  dayRate: number | null
  dayMinutes: number
  nightEnabled: boolean
  night1Rate: number | null
  night1Minutes: number
  night2Rate: number | null
  night2Minutes: number
}

export interface ClaPreview {
  dayHours: number
  dayPayment: number
  night1Hours: number
  night1Payment: number
  night2Hours: number
  night2Payment: number
  totalPayment: number
}

/**
 * Previsualiza el CLA de un trabajador en el período (espejo de prenomina_recalc_entry).
 * Cada tramo es independiente: horas = minutos / 60 ; importe = horas × tarifa del tramo.
 * No redondea prematuramente las horas (4 decimales) y aplica la política monetaria
 * de Prenómina (2 decimales) al importe. NO tiene relación con la Nocturnidad.
 */
export function computeClaPreview(input: ClaPreviewInput): ClaPreview {
  const r2 = (n: number) => Math.round(n * 100) / 100
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4
  const dayHours = input.applied && input.dayEnabled ? r4((input.dayMinutes || 0) / 60) : 0
  const dayPayment = input.applied && input.dayEnabled ? r2(dayHours * Number(input.dayRate || 0)) : 0
  const night1Hours = input.applied && input.nightEnabled ? r4((input.night1Minutes || 0) / 60) : 0
  const night1Payment = input.applied && input.nightEnabled ? r2(night1Hours * Number(input.night1Rate || 0)) : 0
  const night2Hours = input.applied && input.nightEnabled ? r4((input.night2Minutes || 0) / 60) : 0
  const night2Payment = input.applied && input.nightEnabled ? r2(night2Hours * Number(input.night2Rate || 0)) : 0
  return {
    dayHours,
    dayPayment,
    night1Hours,
    night1Payment,
    night2Hours,
    night2Payment,
    totalPayment: r2(dayPayment + night1Payment + night2Payment),
  }
}

// ---------------------------------------------------------------------------
// Previsualización total del trabajador
// ---------------------------------------------------------------------------

export interface EntryPreview {
  hourlyRate: number
  workedHours: number
  scaleSalaryPayment: number
  tenureHourlyRate: number
  tenurePayment: number
  academicHourlyRate: number
  academicPayment: number
  claTotalPayment: number
  nightPayment19_23: number
  nightPayment23_07: number
  totalNightPayment: number
  totalPayment: number
}

export function computeEntryPreview(
  salaryScaleAmount: number | null,
  tenureBaseAmount: number | null,
  workdayHours: number | null,
  workedDays: number,
  nights: NightPreview[],
  academicMonthlyAmount: number | null = null,
  cla: ClaPreview | null = null
): EntryPreview {
  const hourlyRate =
    salaryScaleAmount && salaryScaleAmount > 0
      ? Math.round((salaryScaleAmount / MONTHLY_SALARY_HOURS_DIVISOR) * 1e6) / 1e6
      : 0
  // Antigüedad: mismo divisor y MISMAS horas trabajadas que el salario escala.
  const tenureHourlyRate =
    tenureBaseAmount && tenureBaseAmount > 0
      ? Math.round((tenureBaseAmount / MONTHLY_SALARY_HOURS_DIVISOR) * 1e6) / 1e6
      : 0
  // Categoría académica: mismo divisor y MISMAS horas trabajadas (concepto mensual).
  const academicHourlyRate =
    academicMonthlyAmount && academicMonthlyAmount > 0
      ? Math.round((academicMonthlyAmount / MONTHLY_SALARY_HOURS_DIVISOR) * 1e6) / 1e6
      : 0
  const workedHours = Math.round((workedDays || 0) * (workdayHours || 0) * 1e4) / 1e4
  const scaleSalaryPayment = Math.round(workedHours * hourlyRate * 100) / 100
  const tenurePayment = Math.round(workedHours * tenureHourlyRate * 100) / 100
  const academicPayment = Math.round(workedHours * academicHourlyRate * 100) / 100
  const nightPayment19_23 = Math.round(nights.reduce((acc, n) => acc + n.payment19_23, 0) * 100) / 100
  const nightPayment23_07 = Math.round(nights.reduce((acc, n) => acc + n.payment23_07, 0) * 100) / 100
  const totalNightPayment = Math.round((nightPayment19_23 + nightPayment23_07) * 100) / 100
  const claTotalPayment = cla ? cla.totalPayment : 0
  return {
    hourlyRate,
    workedHours,
    scaleSalaryPayment,
    tenureHourlyRate,
    tenurePayment,
    academicHourlyRate,
    academicPayment,
    claTotalPayment,
    nightPayment19_23,
    nightPayment23_07,
    totalNightPayment,
    totalPayment:
      Math.round(
        (scaleSalaryPayment + tenurePayment + academicPayment + totalNightPayment + claTotalPayment) * 100
      ) / 100,
  }
}

// ---------------------------------------------------------------------------
// Validaciones de captura (mismos mensajes que ya ve el usuario)
// ---------------------------------------------------------------------------

/** Días naturales del mes indicado (1..12). */
export function getDaysInMonth(year: number, month: number): number {
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return 31
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/**
 * Calcula los días naturales de vigencia de una asignación/empleo dentro del mes.
 */
export function computeMaxWorkedDaysInPeriod(params: {
  year: number
  month: number
  activeStartDate?: string | null
  activeEndDate?: string | null
  holidayDates?: string[]
  weekdayWeights?: Partial<Record<number, number>> | null
}): number {
  const daysInMonth = getDaysInMonth(params.year, params.month)
  const pad = (n: number) => String(n).padStart(2, "0")
  const monthStart = `${params.year}-${pad(params.month)}-01`
  const monthEnd = `${params.year}-${pad(params.month)}-${pad(daysInMonth)}`

  const effStart =
    params.activeStartDate && params.activeStartDate > monthStart
      ? params.activeStartDate
      : monthStart
  const effEnd =
    params.activeEndDate && params.activeEndDate < monthEnd
      ? params.activeEndDate
      : monthEnd

  if (effStart > effEnd) return 0
  const [sy, sm, sd] = effStart.split("-").map(Number)
  const [ey, em, ed] = effEnd.split("-").map(Number)
  const startMs = Date.UTC(sy, sm - 1, sd)
  const endMs = Date.UTC(ey, em - 1, ed)

  if (params.weekdayWeights) {
    const holidaySet = new Set(params.holidayDates ?? [])
    let sum = 0
    const cursor = new Date(startMs)
    while (cursor.getTime() <= endMs) {
      const iso = cursor.toISOString().slice(0, 10)
      if (!holidaySet.has(iso)) {
        const jsDay = cursor.getUTCDay()
        const isoDow = jsDay === 0 ? 7 : jsDay
        sum += Number(params.weekdayWeights[isoDow] ?? 0)
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
    return Math.round(sum * 100) / 100
  }

  const totalDays = Math.round((endMs - startMs) / (24 * 60 * 60 * 1000)) + 1
  if (!params.holidayDates || params.holidayDates.length === 0) return totalDays
  const excludedCount = new Set(
    params.holidayDates.filter((d) => d >= effStart && d <= effEnd)
  ).size
  return Math.max(0, totalDays - excludedCount)
}

/** Valida los días trabajados contra negativos, días del mes y días de alta en el período. */
export function validateWorkedDays(
  workedDays: number,
  limits?: { maxMonthDays?: number; maxActiveDays?: number | null }
): string | null {
  if (Number.isNaN(workedDays) || workedDays < 0) {
    return "Los días trabajados no pueden ser negativos"
  }
  if (
    limits?.maxMonthDays !== undefined &&
    limits.maxMonthDays > 0 &&
    workedDays > limits.maxMonthDays
  ) {
    return `Los días trabajados (${workedDays}) no pueden superar los días del mes (${limits.maxMonthDays})`
  }
  if (
    limits?.maxActiveDays !== undefined &&
    limits.maxActiveDays !== null &&
    workedDays > limits.maxActiveDays
  ) {
    return `Los días trabajados (${workedDays}) no pueden superar los días de alta del trabajador en el período (${limits.maxActiveDays})`
  }
  return null
}

/** Cada registro nocturno necesita horario y noches mayores que cero. */
export function validateNightInput(input: PrenominaNightInput): string | null {
  if (!input.start || !input.end) return "Cada registro nocturno debe tener hora de inicio y fin"
  if (input.nights <= 0) return "Las noches trabajadas deben ser mayores que cero"
  return null
}

/**
 * Lee los minutos CLA capturados: vacío = 0; sólo enteros >= 0.
 * Devuelve el error exacto que se muestra al usuario junto al tramo afectado.
 */
export function validateClaMinutes(
  raw: string,
  label: string
): { minutes: number; error: string | null } {
  const trimmed = raw.trim()
  if (trimmed === "") return { minutes: 0, error: null }
  if (!/^\d+$/.test(trimmed)) {
    return {
      minutes: 0,
      error: `${label}: los minutos deben ser un número entero mayor o igual que 0`,
    }
  }
  return { minutes: Number(trimmed), error: null }
}

/**
 * Horarios nocturnos que se conservan al guardar un registro: identifica los que el usuario
 * eliminó (existían antes y ya no están) para borrarlos en el backend.
 */
export const deletedNightIds = (
  originalIds: string[],
  rows: Pick<PrenominaNightInput, "id">[]
): string[] => {
  const keptIds = rows.map((row) => row.id).filter((id): id is string => !!id)
  return originalIds.filter((id) => !keptIds.includes(id))
}

export interface ExpiredContractAlertRef {
  worker_id: string
  assignment_id: string | null
  contract_id: string
  contract_end_date: string | null
  alert_state: string
}

/**
 * Determina si un registro de prenómina en BORRADOR debe excluirse porque su
 * contrato por tiempo determinado ya venció para el período evaluado.
 * Espejo exacto de `public.prenomina_contract_is_expired` en el backend.
 */
export function isEntryExcludedByExpiredContract(
  entry: Pick<PrenominaWorkerEntry, "worker_id" | "assignment_id"> & {
    employment_contract_id?: string | null
  },
  period: Pick<PrenominaPeriod, "period_year" | "period_month" | "status"> | null | undefined,
  expiredContracts: ExpiredContractAlertRef[],
  todayIso: string = todayIsoInCuba()
): boolean {
  if (!period || period.status !== "BORRADOR" || expiredContracts.length === 0) {
    return false
  }

  const daysInMonth = getDaysInMonth(period.period_year, period.period_month)
  const pad = (n: number) => String(n).padStart(2, "0")
  const monthStart = `${period.period_year}-${pad(period.period_month)}-01`
  const monthEnd = `${period.period_year}-${pad(period.period_month)}-${pad(daysInMonth)}`
  const referenceEnd = monthEnd < todayIso ? monthEnd : todayIso

  return expiredContracts.some((alert) => {
    if (alert.alert_state !== "OVERDUE" || !alert.contract_end_date) return false
    const expiredForPeriod =
      alert.contract_end_date < monthStart || alert.contract_end_date < referenceEnd
    if (!expiredForPeriod) return false

    if (entry.employment_contract_id && alert.contract_id) {
      return entry.employment_contract_id === alert.contract_id
    }
    if (entry.assignment_id && alert.assignment_id) {
      return entry.assignment_id === alert.assignment_id
    }
    return entry.worker_id === alert.worker_id
  })
}

// ---------------------------------------------------------------------------
// Calendario anual y Prenómina adicional de días feriados
// ---------------------------------------------------------------------------

/** Devuelve los feriados configurados para el año y mes indicados, ordenados por fecha. */
export function getHolidaysInMonth(
  holidays: EntityAnnualHoliday[],
  year: number,
  month: number
): EntityAnnualHoliday[] {
  const pad = (n: number) => String(n).padStart(2, "0")
  const prefix = `${year}-${pad(month)}-`
  return holidays
    .filter((h) => h.holiday_year === year && String(h.holiday_date || "").startsWith(prefix))
    .sort((a, b) => a.holiday_date.localeCompare(b.holiday_date))
}

/** Sólo se permite crear prenóminas adicionales en meses que tengan al menos un feriado configurado. */
export function canCreateHolidayPrenominaInMonth(
  holidays: EntityAnnualHoliday[],
  year: number,
  month: number
): boolean {
  return getHolidaysInMonth(holidays, year, month).length > 0
}

/** Cuenta los feriados del mes que aún no tienen prenómina adicional de feriados creada. */
export function countUncoveredHolidaysInMonth(params: {
  holidays: EntityAnnualHoliday[]
  periods: Pick<PrenominaPeriod, "period_type" | "period_year" | "period_month" | "holiday_ids">[]
  year: number
  month: number
}): number {
  const monthHolidays = getHolidaysInMonth(params.holidays, params.year, params.month)
  if (monthHolidays.length === 0) return 0

  const holidayPeriods = params.periods.filter(
    (p) =>
      p.period_type === "HOLIDAY" &&
      p.period_year === params.year &&
      p.period_month === params.month
  )
  if (holidayPeriods.length === 0) return monthHolidays.length

  return monthHolidays.filter(
    (h) =>
      !holidayPeriods.some(
        (hp) => !hp.holiday_ids || hp.holiday_ids.length === 0 || hp.holiday_ids.includes(h.id)
      )
  ).length
}

/** Etiqueta mostrada en lugar de días pagables para puestos ROTATIVO en prenómina de feriados (Fase D). */
export const ROTATION_HOLIDAY_DAYS_LABEL = "Por horas de turno"

/** Mensaje de aviso no bloqueante cuando la prenómina ordinaria tiene feriados sin prenómina adicional. */
export function formatMissingHolidayPrenominaWarning(count: number): string | null {
  if (!count || count <= 0) return null
  return `Este mes tiene ${count} feriado(s) que no se pagan aquí. Crea la prenómina de feriados`
}

/** Aviso no bloqueante en prenómina ROTATION si hay horas de turno en feriados sin prenómina de feriados. */
export function formatRotationMissingHolidayWarning(
  holidayShiftHours: number,
  hasHolidayPeriod: boolean
): string | null {
  if (hasHolidayPeriod || Number(holidayShiftHours || 0) <= 0) return null
  return "Este mes tiene horas de turno en días feriados que se pagan en la prenómina de feriados. Crea la prenómina de feriados correspondiente."
}

/** Indica si un registro diario de feriado genera pago e inclusión. */
export function isHolidayEntryPayable(
  entry: Pick<PrenominaHolidayEntry, "worked" | "pay_if_not_worked"> & { daily_hours?: number | null }
): boolean {
  return (Boolean(entry.worked) || Boolean(entry.pay_if_not_worked)) && Number(entry.daily_hours ?? 1) > 0
}

/**
 * Regla de exportación a Excel en prenómina de días feriados:
 * Si no trabajó y se marcó no pagarlo ($0), el trabajador NO aparece en el Excel descargado.
 */
export function isWorkerIncludedInHolidayExcel(
  entry: Pick<
    PrenominaWorkerEntry,
    "holiday_worked" | "holiday_pay_if_not_worked" | "total_payment" | "worked_hours"
  >,
  holidayEntries?: PrenominaHolidayEntry[]
): boolean {
  if (holidayEntries && holidayEntries.length > 0) {
    return holidayEntries.some((h) => isHolidayEntryPayable(h))
  }
  const hasPayFlag = Boolean(entry.holiday_worked) || Boolean(entry.holiday_pay_if_not_worked)
  if (!hasPayFlag) return false
  return Number(entry.worked_hours || 0) > 0 || Number(entry.total_payment || 0) > 0
}

export interface HolidayConfigPreview {
  hourlyRate: number
  tenureHourlyRate: number
  payableDays: number
  payableHours: number
  scaleSalaryPayment: number
  tenureHours: number
  tenurePayment: number
  totalPayment: number
  includedInExcel: boolean
}

/**
 * Previsualiza el importe total del trabajador en una prenómina de días feriados
 * reproduciendo exactamente `prenomina_recalc_entry` para `period_type = 'HOLIDAY'`.
 */
export function computeHolidayConfigPreview(params: {
  salaryScaleAmount: number | null
  tenureBaseAmount: number | null
  dayHoursList: Array<{ dayWeight: number; dailyHours: number }>
  config: PrenominaHolidayConfigInput
}): HolidayConfigPreview {
  const r2 = (n: number) => Math.round(n * 100) / 100
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4
  const r6 = (n: number) => Math.round(n * 1e6) / 1e6

  const hourlyRate =
    params.salaryScaleAmount && params.salaryScaleAmount > 0
      ? r6(params.salaryScaleAmount / MONTHLY_SALARY_HOURS_DIVISOR)
      : 0
  const tenureHourlyRate =
    params.tenureBaseAmount && params.tenureBaseAmount > 0
      ? r6(params.tenureBaseAmount / MONTHLY_SALARY_HOURS_DIVISOR)
      : 0

  const worked = Boolean(params.config.worked)
  const payIfNotWorked = worked ? true : Boolean(params.config.payIfNotWorked)
  const paymentMultiplier: 1 | 2 = worked ? 2 : 1
  const payTenure = worked ? params.config.payTenure !== false : false
  const tenureMultiplier: 1 | 2 = worked ? 2 : 1

  if (!worked && !payIfNotWorked) {
    return {
      hourlyRate,
      tenureHourlyRate,
      payableDays: 0,
      payableHours: 0,
      scaleSalaryPayment: 0,
      tenureHours: 0,
      tenurePayment: 0,
      totalPayment: 0,
      includedInExcel: false,
    }
  }

  let payableDays = 0
  let payableHours = 0
  let scaleSalaryPayment = 0
  let tenureHours = 0
  let tenurePayment = 0
  let totalPayment = 0
  let hasPayableHours = false

  for (const day of params.dayHoursList) {
    const w = Number(day.dayWeight || 0)
    const dh = Number(day.dailyHours || 0)
    if (dh > 0) hasPayableHours = true

    const mult = worked ? paymentMultiplier : 1
    const dPayDays = r2(w * mult)
    const dPayHours = r4(dh * mult)
    const dScalePay = r2(dPayHours * hourlyRate)
    const dTenureHours = payTenure ? r4(dh * tenureMultiplier) : 0
    const dTenurePay = payTenure ? r2(dTenureHours * tenureHourlyRate) : 0
    const dTotal = r2(dScalePay + dTenurePay)

    payableDays = r2(payableDays + dPayDays)
    payableHours = r4(payableHours + dPayHours)
    scaleSalaryPayment = r2(scaleSalaryPayment + dScalePay)
    tenureHours = r4(tenureHours + dTenureHours)
    tenurePayment = r2(tenurePayment + dTenurePay)
    totalPayment = r2(totalPayment + dTotal)
  }

  return {
    hourlyRate,
    tenureHourlyRate,
    payableDays,
    payableHours,
    scaleSalaryPayment,
    tenureHours,
    tenurePayment,
    totalPayment,
    includedInExcel: hasPayableHours,
  }
}

/** Feriados nacionales oficiales habituales en Cuba para precarga rápida en Calendario anual. */
export function buildStandardCubaHolidaysForYear(year: number): EntityAnnualHolidayInput[] {
  return [
    { holiday_date: `${year}-01-01`, name: "Triunfo de la Revolución", notes: "Feriado nacional" },
    { holiday_date: `${year}-01-02`, name: "Día de la Victoria", notes: "Feriado nacional" },
    { holiday_date: `${year}-05-01`, name: "Día Internacional de los Trabajadores", notes: "Feriado nacional" },
    { holiday_date: `${year}-07-25`, name: "Conmemoración del Asalto al Cuartel Moncada", notes: "Feriado nacional" },
    { holiday_date: `${year}-07-26`, name: "Día de la Rebeldía Nacional", notes: "Feriado nacional" },
    { holiday_date: `${year}-07-27`, name: "Conmemoración del Asalto al Cuartel Moncada", notes: "Feriado nacional" },
    { holiday_date: `${year}-10-10`, name: "Inicio de las Guerras de Independencia", notes: "Feriado nacional" },
    { holiday_date: `${year}-12-25`, name: "Día de Navidad", notes: "Feriado nacional" },
    { holiday_date: `${year}-12-31`, name: "Fin de Año", notes: "Feriado nacional" },
  ]
}

// ---------------------------------------------------------------------------
// Prenómina de turnos rotativos (Fase C — espejo exacto de las RPC SQL)
// ---------------------------------------------------------------------------

/** Redondeo decimal half-away-from-zero consistente con numeric de PostgreSQL. */
const roundHalfUp = (value: number, decimals: number): number => {
  if (!Number.isFinite(value) || value === 0) return 0
  const sign = value < 0 ? -1 : 1
  const factor = 10 ** decimals
  return (sign * Math.floor(Math.abs(value) * factor + 0.5 + 1e-12)) / factor
}

export interface RotationEntryPreviewInput {
  salaryScaleAmount: number | null
  tenureBaseAmount: number | null
  academicMonthlyAmount: number | null
  theoreticalHours: number
  theoreticalHolidayHours: number
  realHours: number
  realHolidayHours: number
  realNetHoursOverride?: number | null
  excessPercentDefault?: number
  excessPercentOverride?: number | null
  nights?: NightPreview[]
  cla?: ClaPreview | null
}

export interface RotationEntryPreview {
  netTheoreticalHours: number
  netRealHours: number
  normalHours: number
  excessHours: number
  excessPercentApplied: number
  hourlyRate: number
  scaleSalaryPayment: number
  excessPayment: number
  tenureHourlyRate: number
  tenurePayment: number
  academicHourlyRate: number
  academicPayment: number
  claTotalPayment: number
  nightPayment19_23: number
  nightPayment23_07: number
  totalNightPayment: number
  totalPayment: number
}

/**
 * Espejo puro de `public.prenomina_recalc_entry` para `period_type = 'ROTATION'`:
 * - Descuenta feriados de ambos lados antes de comparar.
 * - Si existe `realNetHoursOverride`, reemplaza las horas reales netas.
 * - `valor_hora = round(escala / 190.6, 6)`.
 * - `normales = min(rn, tn)`, `exceso = max(0, rn - tn)`.
 * - Antigüedad y categoría académica se pagan SOLO sobre horas normales.
 */
export function computeRotationEntryPreview(
  input: RotationEntryPreviewInput
): RotationEntryPreview {
  const netTheoreticalHours = roundHalfUp(
    Math.max(0, Number(input.theoreticalHours || 0) - Number(input.theoreticalHolidayHours || 0)),
    2
  )
  const netRealHours =
    input.realNetHoursOverride !== null && input.realNetHoursOverride !== undefined
      ? roundHalfUp(Math.max(0, Number(input.realNetHoursOverride)), 2)
      : roundHalfUp(
          Math.max(0, Number(input.realHours || 0) - Number(input.realHolidayHours || 0)),
          2
        )
  const normalHours = roundHalfUp(Math.min(netRealHours, netTheoreticalHours), 2)
  const excessHours = roundHalfUp(Math.max(0, netRealHours - netTheoreticalHours), 2)
  const excessPercentApplied =
    input.excessPercentOverride !== null && input.excessPercentOverride !== undefined
      ? Number(input.excessPercentOverride)
      : Number(input.excessPercentDefault ?? 25)

  const scale = Number(input.salaryScaleAmount || 0)
  const hourlyRate = scale > 0 ? roundHalfUp(scale / MONTHLY_SALARY_HOURS_DIVISOR, 6) : 0
  const scaleSalaryPayment = roundHalfUp(normalHours * hourlyRate, 2)
  const excessPayment = roundHalfUp(
    excessHours * hourlyRate * (1 + excessPercentApplied / 100),
    2
  )

  const tenureBase = Number(input.tenureBaseAmount || 0)
  const tenureHourlyRate =
    tenureBase > 0 ? roundHalfUp(tenureBase / MONTHLY_SALARY_HOURS_DIVISOR, 6) : 0
  const tenurePayment = roundHalfUp(normalHours * tenureHourlyRate, 2)

  const acadBase = Number(input.academicMonthlyAmount || 0)
  const academicHourlyRate =
    acadBase > 0 ? roundHalfUp(acadBase / MONTHLY_SALARY_HOURS_DIVISOR, 6) : 0
  const academicPayment = roundHalfUp(normalHours * academicHourlyRate, 2)

  const nights = input.nights ?? []
  const nightPayment19_23 = roundHalfUp(
    nights.reduce((acc, n) => acc + Number(n.payment19_23 || 0), 0),
    2
  )
  const nightPayment23_07 = roundHalfUp(
    nights.reduce((acc, n) => acc + Number(n.payment23_07 || 0), 0),
    2
  )
  const totalNightPayment = roundHalfUp(nightPayment19_23 + nightPayment23_07, 2)
  const claTotalPayment = input.cla ? Number(input.cla.totalPayment || 0) : 0

  const totalPayment = roundHalfUp(
    scaleSalaryPayment +
      excessPayment +
      tenurePayment +
      academicPayment +
      totalNightPayment +
      claTotalPayment,
    2
  )

  return {
    netTheoreticalHours,
    netRealHours,
    normalHours,
    excessHours,
    excessPercentApplied,
    hourlyRate,
    scaleSalaryPayment,
    excessPayment,
    tenureHourlyRate,
    tenurePayment,
    academicHourlyRate,
    academicPayment,
    claTotalPayment,
    nightPayment19_23,
    nightPayment23_07,
    totalNightPayment,
    totalPayment,
  }
}

export interface RotationShiftSegment {
  start: string
  end: string
}

/**
 * Divide un turno en segmentos de hasta 24h (espejo de `prenomina_sync_rotation_nights`
 * para turnos largos en días de cambio de horario, p.ej. 07:00 → 08:00 del día siguiente = 25h).
 */
export function splitRotationShiftSegments(
  startAtIso: string,
  endAtIso: string
): RotationShiftSegment[] {
  const startMs = Date.parse(startAtIso)
  const endMs = Date.parse(endAtIso)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return []

  const wallMatch = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(startAtIso.trim())
  const baseWallMs = wallMatch
    ? Date.parse(`${wallMatch[1]}T${wallMatch[2]}:${wallMatch[3]}:00Z`)
    : startMs

  const fmt = (offsetMs: number) => {
    const d = new Date(baseWallMs + offsetMs)
    const hh = String(d.getUTCHours()).padStart(2, "0")
    const mm = String(d.getUTCMinutes()).padStart(2, "0")
    return `${hh}:${mm}`
  }

  const totalMs = endMs - startMs
  const maxMs = 24 * 60 * 60 * 1000
  const segments: RotationShiftSegment[] = []
  let cursor = 0
  while (cursor < totalMs) {
    const next = Math.min(cursor + maxMs, totalMs)
    segments.push({ start: fmt(cursor), end: fmt(next) })
    cursor = next
  }
  return segments
}

/**
 * Agrupa segmentos de turnos rotativos por `(start, end)` y devuelve sus vistas previas
 * de nocturnidad (incluye feriados y turnos >24h partidos).
 */
export function computeRotationNightsFromShifts(
  shifts: Array<{ start_at: string; end_at: string }>
): Array<{ start: string; end: string; nights: number; preview: NightPreview }> {
  const map = new Map<string, { start: string; end: string; nights: number }>()
  for (const s of shifts) {
    for (const seg of splitRotationShiftSegments(s.start_at, s.end_at)) {
      const key = `${seg.start}-${seg.end}`
      const existing = map.get(key)
      if (existing) {
        existing.nights += 1
      } else {
        map.set(key, { start: seg.start, end: seg.end, nights: 1 })
      }
    }
  }
  return Array.from(map.values())
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))
    .map((g) => ({
      ...g,
      preview: computeNightPreview(g.start, g.end, g.nights),
    }))
}

/**
 * Valida overrides opcionales de porcentaje de exceso y horas reales netas en ROTATION.
 */
export function validateRotationOverrides(params: {
  excessPercentOverride: number | null
  realNetHoursOverride: number | null
}): string | null {
  if (
    params.excessPercentOverride !== null &&
    (!Number.isFinite(params.excessPercentOverride) || params.excessPercentOverride < 0)
  ) {
    return "El porcentaje de exceso no puede ser negativo"
  }
  if (
    params.realNetHoursOverride !== null &&
    (!Number.isFinite(params.realNetHoursOverride) || params.realNetHoursOverride < 0)
  ) {
    return "Las horas reales no pueden ser negativas"
  }
  return null
}

/**
 * Calcula el salario escala ponderado por días cuando el valor del grupo cambia dentro del mes
 * (espejo de `public.prenomina_rotation_weighted_scale_salary`).
 */
export function computeWeightedScaleSalary(
  segments: Array<{ days: number; amount: number }>
): number {
  const totalDays = segments.reduce((acc, s) => acc + Number(s.days || 0), 0)
  if (totalDays <= 0) return 0
  const weightedSum = segments.reduce(
    (acc, s) => acc + Number(s.days || 0) * Number(s.amount || 0),
    0
  )
  return roundHalfUp(weightedSum / totalDays, 2)
}

/** Aviso no bloqueante cuando la entidad tiene puestos rotativos y falta crear la prenómina de turnos del mes. */
export function formatMissingRotationPrenominaWarning(hasRotativo: boolean, hasRotationPeriod: boolean): string | null {
  if (!hasRotativo || hasRotationPeriod) return null
  return "Esta entidad tiene puestos rotativos. Falta crear la prenómina de turnos rotativos de este mes"
}

