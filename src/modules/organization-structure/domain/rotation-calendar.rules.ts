/**
 * Turnos rotativos — motor puro de calendario y conteo de horas (Fase B).
 *
 * Espejo exacto de la lógica autoritativa en SQL
 * (`20261225000001_rotation_shift_calendars.sql`) para pruebas unitarias
 * deterministas y utilidades de formato en la UI.
 */

export interface RotationVersionSpec {
  effective_from: string // YYYY-MM-DD
  effective_to?: string | null // YYYY-MM-DD | null
  authorized_quantity: number
  shift_start_time: string // HH:MM
  shift_end_time: string // HH:MM
  initial_plaza: number
}

export interface RotationAssignmentSpec {
  id: string
  worker_id: string
  worker_name?: string
  plaza_number: number
  first_shift_date: string // YYYY-MM-DD
  first_shift_time?: string | null // HH:MM
  start_date?: string
  end_date?: string | null // YYYY-MM-DD | null
}

export interface RotationVacationSpec {
  worker_id: string
  assignment_id?: string | null
  start_date: string // YYYY-MM-DD
  end_date: string // YYYY-MM-DD
  status?: string // 'CANCELLED' ignorado
}

export interface RotationMedicalCertSpec {
  worker_id: string
  start_date: string // YYYY-MM-DD
  return_date: string // YYYY-MM-DD (exclusivo: ausente hasta return_date - 1)
}

export interface RotationManualShiftSpec {
  shift_date: string // YYYY-MM-DD
  assignment_id: string
  worker_id: string
  start_at?: string // YYYY-MM-DDTHH:MM
  end_at?: string // YYYY-MM-DDTHH:MM
  locked?: boolean
}

export interface GeneratedShiftRow {
  shift_date: string
  assignment_id: string
  worker_id: string
  plaza_number: number
  start_at: string // YYYY-MM-DDTHH:MM
  end_at: string // YYYY-MM-DDTHH:MM
  source: "AUTO" | "MANUAL"
}

export interface PlazaMonthSummary {
  plaza_number: number
  assignment_id: string | null
  worker_id: string | null
  worker_name: string | null
  is_vacant: boolean
  theoretical_shifts?: number
  horas_teoricas: number
  horas_teoricas_feriado?: number
  horas_reales: number
  horas_reales_feriado?: number
  exceso: number
  diferencia: number
}

export interface CalendarWarning {
  code?: string
  shift_date?: string
  worker_id?: string
  worker_name?: string
  reason?: string
  message?: string
}

export interface RotationCalendarShift {
  id: string
  assignment_id: string
  worker_id: string
  worker_name: string
  plaza_number: number | null
  start_at: string
  end_at: string
  source: "AUTO" | "MANUAL"
  notes: string | null
  is_locked: boolean
  hours_in_month: number
}

export interface RotationCalendarDay {
  date: string
  theoretical_plaza: number | null
  theoretical_worker_id: string | null
  theoretical_worker_name: string | null
  theoretical_is_vacant: boolean
  shift_start_time: string | null
  shift_end_time: string | null
  shifts: RotationCalendarShift[]
  is_uncovered: boolean
}

export interface RotationCalendarWorker {
  assignment_id: string
  worker_id: string
  worker_name: string
  plaza_number: number | null
  first_shift_date: string | null
  first_shift_time: string | null
  end_date: string | null
}

export interface RotationCalendarResponse {
  position: {
    id: string
    name: string
    schedule_mode: string
    authorized_quantity: number
    shift_start_time: string | null
    shift_end_time: string | null
  }
  year: number
  month: number
  is_rotativo_enabled: boolean
  can_manage: boolean
  days: RotationCalendarDay[]
  plazas: PlazaMonthSummary[]
  workers: RotationCalendarWorker[]
  warnings: CalendarWarning[]
}

export interface VacationRotationImpactItem {
  position_id: string
  position_name: string
  affected_shifts: Array<{
    shift_date: string
    start_at: string
    end_at: string
    covered_by_worker_id: string | null
    covered_by_worker_name: string | null
    uncovered: boolean
    was_manual_reverted: boolean
  }>
  return_date: string | null
  warnings: CalendarWarning[]
}

// ---------------------------------------------------------------------------
// Helpers de fechas/horas locales (sin zona horaria / DST)
// ---------------------------------------------------------------------------
const DAY_MS = 86_400_000

function parseDateUtc(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  return Date.UTC(y, m - 1, d)
}

function formatDateUtc(ms: number): string {
  const dt = new Date(ms)
  const y = dt.getUTCFullYear()
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0")
  const d = String(dt.getUTCDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

export function addDaysIso(iso: string, days: number): string {
  return formatDateUtc(parseDateUtc(iso) + days * DAY_MS)
}

export function diffDaysIso(a: string, b: string): number {
  return Math.round((parseDateUtc(a) - parseDateUtc(b)) / DAY_MS)
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.slice(0, 5).split(":").map(Number)
  return (h || 0) * 60 + (m || 0)
}

function parseTimestampMinutes(ts: string): number {
  const datePart = ts.slice(0, 10)
  const timePart = ts.slice(11, 16)
  return Math.round(parseDateUtc(datePart) / 60_000) + timeToMinutes(timePart)
}

function formatTimestampFromDateTime(dateIso: string, hhmm: string): string {
  return `${dateIso}T${hhmm.slice(0, 5)}`
}

export function shiftCrossesMidnight(startTime: string, endTime: string): boolean {
  return timeToMinutes(endTime) <= timeToMinutes(startTime)
}

export function isTimeWithinWindow(time: string, start: string, end: string): boolean {
  const t = timeToMinutes(time)
  const s = timeToMinutes(start)
  const e = timeToMinutes(end)
  if (s === e) return true
  if (s < e) return t >= s && t < e
  return t >= s || t < e
}

export function computeShiftBounds(
  shiftDate: string,
  shiftStart: string,
  shiftEnd: string,
  overrideStart?: string | null
): { start_at: string; end_at: string; crosses_midnight: boolean } {
  const cross = shiftCrossesMidnight(shiftStart, shiftEnd)
  let effStart = shiftStart.slice(0, 5)
  let effDate = shiftDate
  if (overrideStart && isTimeWithinWindow(overrideStart, shiftStart, shiftEnd)) {
    effStart = overrideStart.slice(0, 5)
    if (cross && timeToMinutes(overrideStart) < timeToMinutes(shiftStart)) {
      effDate = addDaysIso(shiftDate, 1)
    }
  }
  const endDate = cross ? addDaysIso(shiftDate, 1) : shiftDate
  return {
    start_at: formatTimestampFromDateTime(effDate, effStart),
    end_at: formatTimestampFromDateTime(endDate, shiftEnd.slice(0, 5)),
    crosses_midnight: cross,
  }
}

export function getRotationVersionOn(
  versions: RotationVersionSpec[],
  dateIso: string,
  earliestAnchor?: string | null
): RotationVersionSpec | null {
  if (versions.length === 0) return null
  const sorted = [...versions].sort((a, b) => a.effective_from.localeCompare(b.effective_from))
  const covering = sorted.filter(
    (v) => v.effective_from <= dateIso && (!v.effective_to || v.effective_to >= dateIso)
  )
  if (covering.length > 0) return covering[covering.length - 1]
  const first = sorted[0]
  const anchor = earliestAnchor && earliestAnchor < first.effective_from ? earliestAnchor : first.effective_from
  if (dateIso < anchor) return null
  if (dateIso < first.effective_from) return first
  return null
}

function getRotationVersionForPlazaCalc(
  versions: RotationVersionSpec[],
  dateIso: string
): RotationVersionSpec | null {
  if (versions.length === 0) return null
  const sorted = [...versions].sort((a, b) => a.effective_from.localeCompare(b.effective_from))
  const covering = sorted.filter(
    (v) => v.effective_from <= dateIso && (!v.effective_to || v.effective_to >= dateIso)
  )
  if (covering.length > 0) return covering[covering.length - 1]
  const first = sorted[0]
  if (dateIso < first.effective_from) return first
  return null
}

export function computeShiftBoundsForDay(
  versions: RotationVersionSpec[],
  shiftDate: string,
  ver: RotationVersionSpec,
  overrideStart?: string | null,
  earliestAnchor?: string | null
): { start_at: string; end_at: string; crosses_midnight: boolean } {
  const base = computeShiftBounds(shiftDate, ver.shift_start_time, ver.shift_end_time, overrideStart)
  const nextDay = addDaysIso(shiftDate, 1)
  const nextVer = getRotationVersionOn(versions, nextDay, earliestAnchor)
  if (nextVer && nextVer !== ver) {
    const nextStart = formatTimestampFromDateTime(nextDay, nextVer.shift_start_time.slice(0, 5))
    const oldNextStart = formatTimestampFromDateTime(nextDay, ver.shift_start_time.slice(0, 5))
    const startMin = parseTimestampMinutes(base.start_at)
    const endMin = parseTimestampMinutes(base.end_at)
    const nextStartMin = parseTimestampMinutes(nextStart)
    const isContinuous24h = timeToMinutes(ver.shift_end_time) === timeToMinutes(ver.shift_start_time)

    if (isContinuous24h && base.end_at === oldNextStart) {
      if (nextStartMin > startMin) {
        return { ...base, end_at: nextStart }
      }
    } else if (endMin > nextStartMin && nextStartMin > startMin) {
      return { ...base, end_at: nextStart }
    }
  }
  return base
}

export function computeTheoreticalPlazaOn(
  versions: RotationVersionSpec[],
  dateIso: string
): number | null {
  const v = getRotationVersionForPlazaCalc(versions, dateIso)
  if (!v) return null
  const offset = v.initial_plaza - 1 + diffDaysIso(dateIso, v.effective_from)
  return (((offset % v.authorized_quantity) + v.authorized_quantity) % v.authorized_quantity) + 1
}

export function isWorkerAbsentForShift(
  workerId: string,
  shiftDate: string,
  crossesMidnight: boolean,
  vacations: RotationVacationSpec[],
  certs: RotationMedicalCertSpec[],
  assignmentId?: string | null
): boolean {
  const pad = crossesMidnight ? 1 : 0
  for (const v of vacations) {
    if (v.worker_id !== workerId || v.status === "CANCELLED") continue
    if (v.assignment_id && assignmentId && v.assignment_id !== assignmentId) continue
    const start = pad ? addDaysIso(v.start_date, -1) : v.start_date
    if (start <= shiftDate && shiftDate <= v.end_date) return true
  }
  // Punto 2: los certificados médicos NO protegen la víspera y aplican a todos los puestos.
  for (const c of certs) {
    if (c.worker_id !== workerId) continue
    if (c.start_date <= shiftDate && shiftDate < c.return_date) return true
  }
  return false
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function monthBoundsIso(year: number, month: number): { firstDay: string; lastDay: string; startMin: number; endMin: number } {
  const firstDay = `${year}-${String(month).padStart(2, "0")}-01`
  const lastDate = new Date(Date.UTC(year, month, 0))
  const lastDay = formatDateUtc(lastDate.getTime())
  const nextMonthFirst = addDaysIso(lastDay, 1)
  return {
    firstDay,
    lastDay,
    startMin: parseTimestampMinutes(`${firstDay}T00:00`),
    endMin: parseTimestampMinutes(`${nextMonthFirst}T00:00`),
  }
}

export function overlapHoursInRange(
  startAt: string,
  endAt: string,
  rangeStartMin: number,
  rangeEndMin: number
): number {
  const s = Math.max(parseTimestampMinutes(startAt), rangeStartMin)
  const e = Math.min(parseTimestampMinutes(endAt), rangeEndMin)
  if (e <= s) return 0
  return round2((e - s) / 60)
}

/**
 * Simulador puro de los 2 pasos (idéntico a `public.generate_position_shifts` en SQL).
 */
export function simulatePositionRotation(params: {
  versions: RotationVersionSpec[]
  assignments: RotationAssignmentSpec[]
  from: string
  to: string
  vacations?: RotationVacationSpec[]
  medicalCertificates?: RotationMedicalCertSpec[]
  manualShifts?: RotationManualShiftSpec[]
}): {
  shifts: GeneratedShiftRow[]
  baseByDate: Record<string, string | null>
  revertedManual: CalendarWarning[]
} {
  const {
    versions,
    assignments,
    from,
    to,
    vacations = [],
    medicalCertificates = [],
    manualShifts = [],
  } = params

  if (versions.length === 0 || to < from) {
    return { shifts: [], baseByDate: {}, revertedManual: [] }
  }

  const allAnchors = [
    ...versions.map((v) => v.effective_from),
    ...assignments.map((a) => a.first_shift_date),
  ].sort()
  const anchor = allAnchors[0] ?? from

  const activeOn = (d: string) =>
    assignments
      .filter((a) => a.first_shift_date <= d && (!a.end_date || a.end_date >= d))
      .sort(
        (a, b) =>
          a.plaza_number - b.plaza_number ||
          a.first_shift_date.localeCompare(b.first_shift_date) ||
          a.id.localeCompare(b.id)
      )

  // Paso 1: rotación base desde anchor hasta to + 1
  const baseByDate: Record<string, string | null> = {}
  let lastBaseReal: string | null = null
  let lastBaseAny: string | null = null
  const baseEnd = addDaysIso(to, 1)

  for (let d = anchor; d <= baseEnd; d = addDaysIso(d, 1)) {
    const v = getRotationVersionOn(versions, d, anchor)
    if (!v) {
      baseByDate[d] = null
      lastBaseReal = null
      continue
    }
    const act = activeOn(d)
    const tp = computeTheoreticalPlazaOn(versions, d)
    let chosen: string | null = null

    if (act.length > 0) {
      const firstToday = act.find((a) => a.first_shift_date === d)
      if (firstToday) {
        if (firstToday.id !== lastBaseReal) chosen = firstToday.id
      } else if (act.length === v.authorized_quantity) {
        const tw = act.find((a) => a.plaza_number === tp)
        if (tw && tw.id !== lastBaseReal) chosen = tw.id
      } else {
        const actIds = act.map((a) => a.id)
        let startIdx = 0
        if (lastBaseAny && actIds.includes(lastBaseAny)) {
          startIdx = (actIds.indexOf(lastBaseAny) + 1) % actIds.length
        }
        for (let k = 0; k < actIds.length; k++) {
          const cand = actIds[(startIdx + k) % actIds.length]
          if (cand !== lastBaseReal) {
            chosen = cand
            break
          }
        }
      }
    }

    baseByDate[d] = chosen
    lastBaseReal = chosen
    if (chosen !== null) lastBaseAny = chosen
  }

  // Paso 2: calendario real desde anchor (o from) hasta to
  const manualByDate = new Map<string, RotationManualShiftSpec[]>()
  for (const ms of manualShifts) {
    const list = manualByDate.get(ms.shift_date) ?? []
    list.push(ms)
    manualByDate.set(ms.shift_date, list)
  }

  const shifts: GeneratedShiftRow[] = []
  const revertedManual: CalendarWarning[] = []
  let lastReal: string | null = null
  let lastAny: string | null = null
  const startDay = anchor < from ? anchor : from

  for (let d = startDay; d <= to; d = addDaysIso(d, 1)) {
    const v = getRotationVersionOn(versions, d, anchor)
    if (!v) {
      lastReal = null
      continue
    }
    const cross = shiftCrossesMidnight(v.shift_start_time, v.shift_end_time)

    // Manuales del día (respetar salvo ausencia o baja)
    const manualToday = manualByDate.get(d) ?? []
    let keptManual = false
    for (const ms of manualToday) {
      const asg = assignments.find((a) => a.id === ms.assignment_id)
      const absent = isWorkerAbsentForShift(
        ms.worker_id,
        d,
        cross,
        vacations,
        medicalCertificates,
        ms.assignment_id
      )
      const inactive = !asg || (asg.end_date && asg.end_date < d)
      if (!ms.locked && (absent || inactive)) {
        revertedManual.push({
          shift_date: d,
          worker_id: ms.worker_id,
          worker_name: asg?.worker_name,
          reason: absent
            ? "El turno manual volvió a automático porque el trabajador está ausente ese día"
            : "El turno manual volvió a automático porque el trabajador causó baja",
        })
        continue
      }
      const bounds =
        ms.start_at && ms.end_at
          ? { start_at: ms.start_at, end_at: ms.end_at }
          : computeShiftBounds(d, v.shift_start_time, v.shift_end_time, null)
      if (d >= from) {
        shifts.push({
          shift_date: d,
          assignment_id: ms.assignment_id,
          worker_id: ms.worker_id,
          plaza_number: asg?.plaza_number ?? 0,
          start_at: bounds.start_at,
          end_at: bounds.end_at,
          source: "MANUAL",
        })
      }
      keptManual = true
      lastReal = ms.assignment_id
      lastAny = ms.assignment_id
    }

    if (keptManual) continue

    const act = activeOn(d)
    const present = act.filter(
      (a) => !isWorkerAbsentForShift(a.worker_id, d, cross, vacations, medicalCertificates, a.id)
    )
    const avail = present.filter((a) => a.id !== lastReal)
    const availIds = avail.map((a) => a.id)
    const baseToday = baseByDate[d] ?? null
    const baseNext = baseByDate[addDaysIso(d, 1)] ?? null

    let chosenId: string | null = null
    if (avail.length > 0) {
      const firstToday = avail.find((a) => a.first_shift_date === d)
      if (firstToday) {
        chosenId = firstToday.id
      } else if (present.length === act.length && baseToday && availIds.includes(baseToday)) {
        chosenId = baseToday
      } else {
        const actIds = act.map((a) => a.id)
        let startIdx = 0
        if (lastAny && actIds.includes(lastAny)) {
          startIdx = (actIds.indexOf(lastAny) + 1) % actIds.length
        }
        let nonNext: string | null = null
        for (let k = 0; k < actIds.length; k++) {
          const cand = actIds[(startIdx + k) % actIds.length]
          if (availIds.includes(cand)) {
            if (chosenId === null) chosenId = cand
            if (cand !== baseNext && nonNext === null) nonNext = cand
          }
        }
        if (present.length === act.length && baseToday && baseToday === lastReal && nonNext) {
          chosenId = nonNext
        }
      }
    }

    if (!chosenId) {
      lastReal = null
      continue
    }

    const chosenAsg = act.find((a) => a.id === chosenId)!
    const override = chosenAsg.first_shift_date === d ? chosenAsg.first_shift_time : null
    const bounds = computeShiftBoundsForDay(versions, d, v, override, anchor)

    if (d >= from) {
      shifts.push({
        shift_date: d,
        assignment_id: chosenAsg.id,
        worker_id: chosenAsg.worker_id,
        plaza_number: chosenAsg.plaza_number,
        start_at: bounds.start_at,
        end_at: bounds.end_at,
        source: "AUTO",
      })
    }

    lastReal = chosenId
    lastAny = chosenId
  }

  return { shifts, baseByDate, revertedManual }
}

/**
 * Conteo de horas exacto del mes (B6 + Puntos 3, 4, 5 + feriados Fase C),
 * espejo de `public.compute_position_month_hours`.
 */
export function computePositionMonthHours(params: {
  versions: RotationVersionSpec[]
  assignments: RotationAssignmentSpec[]
  shifts: GeneratedShiftRow[]
  year: number
  month: number
  holidays?: string[]
}): PlazaMonthSummary[] {
  const { versions, assignments, shifts, year, month, holidays = [] } = params
  const { firstDay, lastDay, startMin, endMin } = monthBoundsIso(year, month)

  const allAnchors = [
    ...versions.map((v) => v.effective_from),
    ...assignments.map((a) => a.first_shift_date),
  ].sort()
  const earliestAnchor = allAnchors[0] ?? null

  const holidaySet = holidays.filter((h) => h >= firstDay && h <= lastDay)

  const holidayHoursInOverlap = (startAt: string, endAt: string): number => {
    const ovStartMin = Math.max(parseTimestampMinutes(startAt), startMin)
    const ovEndMin = Math.min(parseTimestampMinutes(endAt), endMin)
    if (ovEndMin <= ovStartMin) return 0
    let total = 0
    for (const h of holidaySet) {
      const hStartMin = parseTimestampMinutes(`${h}T00:00`)
      const hEndMin = parseTimestampMinutes(`${addDaysIso(h, 1)}T00:00`)
      const hs = Math.max(ovStartMin, hStartMin)
      const he = Math.min(ovEndMin, hEndMin)
      if (he > hs) total += (he - hs) / 60
    }
    return round2(total)
  }

  const theoByAsg = new Map<string, number>()
  const theoHolByAsg = new Map<string, number>()
  const theoShiftsByAsg = new Map<string, number>()

  const theoVacByPlaza = new Map<number, number>()
  const theoVacHolByPlaza = new Map<number, number>()
  const theoVacShiftsByPlaza = new Map<number, number>()

  const realByAsg = new Map<string, number>()
  const realHolByAsg = new Map<string, number>()
  const plazasSeen = new Set<number>()

  for (let d = addDaysIso(firstDay, -1); d <= lastDay; d = addDaysIso(d, 1)) {
    const v = getRotationVersionOn(versions, d, earliestAnchor)
    if (!v) continue
    const tp = computeTheoreticalPlazaOn(versions, d)
    if (tp === null) continue
    plazasSeen.add(tp)

    const activeAsg = assignments
      .filter(
        (a) =>
          a.plaza_number === tp &&
          a.first_shift_date <= d &&
          (!a.end_date || a.end_date >= d)
      )
      .sort((a, b) => b.first_shift_date.localeCompare(a.first_shift_date))[0]

    let bounds: { start_at: string; end_at: string } | null = null
    let targetAsgId: string | null = null

    if (activeAsg) {
      const override = activeAsg.first_shift_date === d ? activeAsg.first_shift_time : null
      bounds = computeShiftBoundsForDay(versions, d, v, override, earliestAnchor)
      targetAsgId = activeAsg.id
    } else {
      const hasFutureStarter = assignments.some(
        (a) =>
          a.plaza_number === tp &&
          a.first_shift_date > d &&
          a.first_shift_date <= lastDay &&
          (!a.end_date || a.end_date >= d)
      )
      const hasPriorOccupant = assignments.some(
        (a) =>
          a.plaza_number === tp &&
          a.first_shift_date < d &&
          a.end_date != null &&
          a.end_date < d
      )
      if (hasFutureStarter && !hasPriorOccupant) {
        bounds = null
      } else {
        bounds = computeShiftBoundsForDay(versions, d, v, null, earliestAnchor)
      }
    }

    if (bounds) {
      const hrs = overlapHoursInRange(bounds.start_at, bounds.end_at, startMin, endMin)
      if (hrs > 0) {
        const holHrs = holidayHoursInOverlap(bounds.start_at, bounds.end_at)
        if (targetAsgId) {
          theoByAsg.set(targetAsgId, round2((theoByAsg.get(targetAsgId) ?? 0) + hrs))
          theoHolByAsg.set(targetAsgId, round2((theoHolByAsg.get(targetAsgId) ?? 0) + holHrs))
          theoShiftsByAsg.set(targetAsgId, (theoShiftsByAsg.get(targetAsgId) ?? 0) + 1)
        } else {
          theoVacByPlaza.set(tp, round2((theoVacByPlaza.get(tp) ?? 0) + hrs))
          theoVacHolByPlaza.set(tp, round2((theoVacHolByPlaza.get(tp) ?? 0) + holHrs))
          theoVacShiftsByPlaza.set(tp, (theoVacShiftsByPlaza.get(tp) ?? 0) + 1)
        }
      }
    }
  }

  for (const s of shifts) {
    const hrs = overlapHoursInRange(s.start_at, s.end_at, startMin, endMin)
    if (hrs > 0) {
      const asg = assignments.find((a) => a.id === s.assignment_id)
      const pNum = asg?.plaza_number ?? s.plaza_number
      if (pNum) plazasSeen.add(pNum)
      const holHrs = holidayHoursInOverlap(s.start_at, s.end_at)
      realByAsg.set(s.assignment_id, round2((realByAsg.get(s.assignment_id) ?? 0) + hrs))
      realHolByAsg.set(s.assignment_id, round2((realHolByAsg.get(s.assignment_id) ?? 0) + holHrs))
    }
  }

  const result: PlazaMonthSummary[] = []
  const sortedPlazas = [...plazasSeen].sort((a, b) => a - b)

  for (const p of sortedPlazas) {
    const plazaAsgs = assignments
      .filter(
        (a) =>
          a.plaza_number === p &&
          (theoByAsg.has(a.id) ||
            realByAsg.has(a.id) ||
            (a.first_shift_date <= lastDay && (!a.end_date || a.end_date >= firstDay)))
      )
      .sort(
        (a, b) =>
          a.first_shift_date.localeCompare(b.first_shift_date) || a.id.localeCompare(b.id)
      )

    for (const asg of plazaAsgs) {
      const th = round2(theoByAsg.get(asg.id) ?? 0)
      const thHol = round2(theoHolByAsg.get(asg.id) ?? 0)
      const thShifts = theoShiftsByAsg.get(asg.id) ?? 0
      const rh = round2(realByAsg.get(asg.id) ?? 0)
      const rhHol = round2(realHolByAsg.get(asg.id) ?? 0)
      const diff = round2((rh - rhHol) - (th - thHol))
      result.push({
        plaza_number: p,
        assignment_id: asg.id,
        worker_id: asg.worker_id,
        worker_name: asg.worker_name ?? null,
        is_vacant: false,
        theoretical_shifts: thShifts,
        horas_teoricas: th,
        horas_teoricas_feriado: thHol,
        horas_reales: rh,
        horas_reales_feriado: rhHol,
        exceso: round2(Math.max(0, diff)),
        diferencia: diff,
      })
    }

    const vacTh = round2(theoVacByPlaza.get(p) ?? 0)
    const vacThHol = round2(theoVacHolByPlaza.get(p) ?? 0)
    const vacThShifts = theoVacShiftsByPlaza.get(p) ?? 0
    if (vacTh > 0) {
      result.push({
        plaza_number: p,
        assignment_id: null,
        worker_id: null,
        worker_name: null,
        is_vacant: true,
        theoretical_shifts: vacThShifts,
        horas_teoricas: vacTh,
        horas_teoricas_feriado: vacThHol,
        horas_reales: 0,
        horas_reales_feriado: 0,
        exceso: 0,
        diferencia: round2(-(vacTh - vacThHol)),
      })
    }
  }

  return result
}
