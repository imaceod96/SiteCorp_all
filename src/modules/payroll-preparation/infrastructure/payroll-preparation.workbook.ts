import type { Workbook } from "exceljs"
import { toRomanNumeral } from "@/utils/cuba-date"
import {
  MONTH_LABELS,
  PRENOMINA_STATUS_LABELS,
  ROTATION_HOLIDAY_DAYS_LABEL,
  isWorkerIncludedInHolidayExcel,
} from "../domain/rules"
import type {
  PrenominaExportMeta,
  PrenominaNightEntry,
  PrenominaPeriodType,
  PrenominaRotationSeat,
  PrenominaWorkerEntry,
  RotationExportPositionMeta,
} from "../domain/entities"

type ExcelJSModule = {
  Workbook: typeof Workbook
  default?: { Workbook: typeof Workbook }
}

export const PRENOMINA_EXPORT_HEADERS = [
  "No.",
  "Trabajador",
  "Salario Escala",
  "Tarifa por Hora",
  "Horas Trabajadas",
  "Pago Salario Escala",
  "Pago Antigüedad",
  "Total Nocturnidad",
  "CLA",
  "Pago categoría académica",
  "Total Trabajador",
] as const

export const HOLIDAY_PRENOMINA_EXPORT_HEADERS = [
  "No.",
  "Trabajador",
  "Salario Escala",
  "Tarifa por Hora",
  "Días Feriados",
  "Condición",
  "Pago Salario",
  "Antigüedad Aplicada",
  "Horas Pagadas",
  "Pago Salario Escala",
  "Pago Antigüedad",
  "Total Trabajador",
] as const

const COLUMN_WIDTHS = [6, 32, 16, 16, 16, 18, 16, 16, 14, 22, 16]

const HOLIDAY_COLUMN_WIDTHS = [6, 32, 16, 16, 28, 18, 16, 18, 14, 18, 16, 16]

/** Números monetarios/numerados: índices (1-based) de columnas numéricas del Excel ordinario. */
const NUMERIC_COLUMNS = [3, 4, 5, 6, 7, 8, 9, 10, 11]

/** Columnas numéricas del Excel de días feriados (1-based). */
const HOLIDAY_NUMERIC_COLUMNS = [3, 4, 9, 10, 11, 12]

const sanitizeFileToken = (raw: string, fallback: string): string =>
  (raw || fallback)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\\/:*?"<>|]+/g, "")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60) || fallback

export const ROTATION_PRENOMINA_EXPORT_HEADERS = [
  "Plaza",
  "Trabajador",
  "Carné de identidad",
  "Grupo escala",
  "Salario de escala",
  "Valor por hora",
  "Horas teóricas del mes",
  "Teóricas en feriado",
  "Horas reales trabajadas",
  "Reales en feriado",
  "Horas normales",
  "Horas en exceso",
  "Pago por horas normales",
  "% de recargo",
  "Pago por exceso",
  "Nocturnidad",
  "Antigüedad",
  "Categoría académica",
  "CLA",
  "Total trabajador",
] as const

export const ROTATION_SHEET_HEADERS = [
  "Puesto",
  "Fecha de inicio",
  "Hora de inicio",
  "Hora de fin",
  "Plaza teórica",
  "Trabajador real",
  "Horas en el mes",
  "Indicadores",
] as const

const ROTATION_COLUMN_WIDTHS = [
  8, 30, 16, 13, 16, 15, 16, 14, 16, 14, 14, 14, 18, 13, 16, 14, 14, 16, 12, 18,
]

const ROTATION_SHEET_WIDTHS = [24, 15, 13, 13, 14, 30, 15, 24]

/** Columnas numéricas de «Prenómina de turnos» que se suman en subtotales y total general (1-based). */
const ROTATION_SUM_COLUMNS = [7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 20] as const

/** Columnas con formato #,##0.00 en «Prenómina de turnos» (1-based). */
const ROTATION_DEC2_COLUMNS = [5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const

const colLetter = (col1Based: number): string => {
  let n = col1Based
  let s = ""
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100

const formatDateDMYExport = (iso: string): string => {
  const s = String(iso || "").slice(0, 10)
  const [y, m, d] = s.split("-")
  if (!y || !m || !d) return s
  return `${d}/${m}/${y}`
}

/**
 * Nombre del archivo exportado:
 * `Prenomina_[Entidad]_[Mes]_[Año].xlsx`, `Prenomina_[Entidad]_[Nombre]_[Mes]_[Año].xlsx`
 * o `Prenomina_[Entidad]_turnos_[Mes]_[Año].xlsx` para ROTATION.
 */
export function buildPrenominaFileName(
  entityName: string,
  year: number,
  month: number,
  periodName?: string,
  periodType?: PrenominaPeriodType
): string {
  const safeName = sanitizeFileToken(entityName, "Entidad")
  const monthName = MONTH_LABELS[month - 1] || String(month)
  const trimmedPeriod = (periodName || "").trim()
  if (periodType === "ROTATION") {
    const lower = trimmedPeriod.toLowerCase()
    const token =
      trimmedPeriod && lower.includes("turnos")
        ? sanitizeFileToken(trimmedPeriod, "turnos")
        : "turnos"
    return `Prenomina_${safeName}_${token}_${monthName}_${year}.xlsx`
  }
  if (trimmedPeriod && trimmedPeriod.toLowerCase() !== "prenómina mensual") {
    const safePeriod = sanitizeFileToken(trimmedPeriod, "Feriados")
    return `Prenomina_${safeName}_${safePeriod}_${monthName}_${year}.xlsx`
  }
  return `Prenomina_${safeName}_${monthName}_${year}.xlsx`
}

/** Construye el libro del período (hoja «Prenómina») según tipo Ordinaria o Días feriados. */
export async function buildPrenominaWorkbookBlob(
  entries: PrenominaWorkerEntry[],
  nightsByEntry: Record<string, PrenominaNightEntry[]>,
  meta: PrenominaExportMeta
): Promise<Blob> {
  void nightsByEntry

  const mod: ExcelJSModule = await import("exceljs")
  const ExcelJS = mod?.default ?? mod

  const workbook = new ExcelJS.Workbook()
  workbook.creator = "SiteCorp"
  workbook.created = meta.generatedAt

  const monthName = MONTH_LABELS[meta.month - 1] || String(meta.month)
  const dateLabel = meta.generatedAt.toLocaleDateString("es-CU")

  if (meta.periodType === "ROTATION") {
    const mainSheet = workbook.addWorksheet("Prenómina de turnos")
    mainSheet.columns = ROTATION_COLUMN_WIDTHS.map((width, index) => ({ width, key: `c${index}` }))

    const metaRows: [string, string][] = [
      ["PRENÓMINA DE TURNOS ROTATIVOS", ""],
      ["Entidad:", meta.entityName],
      ["Nombre:", meta.periodName || "Prenómina de turnos rotativos"],
      ["Mes:", monthName],
      ["Año:", String(meta.year)],
      ["Fecha de generación:", dateLabel],
      ["Estado:", PRENOMINA_STATUS_LABELS[meta.status] || meta.status],
    ]
    metaRows.forEach(([label, value], index) => {
      const row = mainSheet.addRow([label, value])
      if (index === 0) row.font = { bold: true, size: 14 }
    })
    mainSheet.addRow([])

    const headerRow = mainSheet.addRow([...ROTATION_PRENOMINA_EXPORT_HEADERS])
    headerRow.font = { bold: true }
    headerRow.alignment = { vertical: "middle", wrapText: true }

    const entriesById = new Map<string, PrenominaWorkerEntry>()
    const entriesByAssignment = new Map<string, PrenominaWorkerEntry>()
    for (const e of entries) {
      entriesById.set(e.id, e)
      if (e.assignment_id) entriesByAssignment.set(e.assignment_id, e)
    }

    const seats = meta.rotationSeats || []
    const seatsByPos = new Map<string, PrenominaRotationSeat[]>()
    for (const seat of seats) {
      const list = seatsByPos.get(seat.position_id) || []
      list.push(seat)
      seatsByPos.set(seat.position_id, list)
    }

    // Fallback si algún puesto tiene entries sin seat o no se pasó meta.rotationPositions
    const posMetaById = new Map<string, RotationExportPositionMeta>()
    for (const pm of meta.rotationPositions || []) {
      posMetaById.set(pm.position_id, pm)
    }
    const orderedPositionIds: string[] = []
    for (const pm of meta.rotationPositions || []) {
      if (seatsByPos.has(pm.position_id) || entries.some((e) => e.position_name_snapshot === pm.position_name)) {
        orderedPositionIds.push(pm.position_id)
      }
    }
    for (const seat of seats) {
      if (!orderedPositionIds.includes(seat.position_id)) {
        orderedPositionIds.push(seat.position_id)
        if (!posMetaById.has(seat.position_id)) {
          const sampleEntry =
            (seat.worker_entry_id && entriesById.get(seat.worker_entry_id)) ||
            (seat.assignment_id && entriesByAssignment.get(seat.assignment_id)) ||
            null
          posMetaById.set(seat.position_id, {
            position_id: seat.position_id,
            position_name: seat.position_name_snapshot || sampleEntry?.position_name_snapshot || "Puesto",
            job_name: sampleEntry?.job_name_snapshot ?? null,
            area_name: sampleEntry?.area_name_snapshot ?? null,
            shift_start_time: null,
            shift_end_time: null,
            authorized_quantity: 0,
            covered_count: 0,
          })
        }
      }
    }

    // Si no se recibieron seats (fallback defensivo), agrupar por position_name_snapshot
    const useFallbackByPositionName = orderedPositionIds.length === 0 && entries.length > 0
    if (useFallbackByPositionName) {
      const byName = new Map<string, PrenominaWorkerEntry[]>()
      for (const e of entries) {
        const key = e.position_name_snapshot || "Puesto"
        const list = byName.get(key) || []
        list.push(e)
        byName.set(key, list)
      }
      let idx = 0
      for (const [posName, group] of byName.entries()) {
        idx += 1
        const syntheticId = `fallback-${idx}`
        orderedPositionIds.push(syntheticId)
        posMetaById.set(syntheticId, {
          position_id: syntheticId,
          position_name: posName,
          job_name: group[0]?.job_name_snapshot ?? null,
          area_name: group[0]?.area_name_snapshot ?? null,
          shift_start_time: null,
          shift_end_time: null,
          authorized_quantity: group.length,
          covered_count: group.length,
        })
        seatsByPos.set(
          syntheticId,
          group.map((e, i) => ({
            id: `fs-${e.id}`,
            period_id: e.period_id,
            organization_entity_id: e.organization_entity_id,
            position_id: syntheticId,
            position_name_snapshot: posName,
            plaza_number: Number(e.plaza_number_snapshot ?? i + 1),
            worker_entry_id: e.id,
            assignment_id: e.assignment_id ?? null,
            worker_id: e.worker_id,
            worker_name_snapshot: e.worker_name_snapshot,
            is_vacant: false,
            theoretical_shifts: Number(e.theoretical_shifts || 0),
            theoretical_hours: Number(e.theoretical_hours || 0),
            theoretical_holiday_hours: Number(e.theoretical_holiday_hours || 0),
            real_hours: Number(e.real_hours || 0),
            real_holiday_hours: Number(e.real_holiday_hours || 0),
            net_theoretical_hours: Number(e.net_theoretical_hours || 0),
            net_real_hours: Number(e.net_real_hours || 0),
            excess_hours: Number(e.excess_hours || 0),
            difference_hours: 0,
          }))
        )
      }
    }

    const subtotalRows: number[] = []
    const grandSums = new Array<number>(21).fill(0)
    const manualNoteFor = (entry: PrenominaWorkerEntry): string | null => {
      const reasons: string[] = []
      if (entry.real_net_hours_override !== null && entry.real_net_hours_override !== undefined) {
        reasons.push("horas reales netas")
      }
      if (entry.excess_percent_override !== null && entry.excess_percent_override !== undefined) {
        reasons.push("% de exceso")
      }
      if (entry.night_manual_override) {
        reasons.push("nocturnidad")
      }
      return reasons.length > 0 ? `Ajuste manual RRHH: ${reasons.join(", ")}` : null
    }

    for (const posId of orderedPositionIds) {
      const posMeta = posMetaById.get(posId)!
      const posSeats = [...(seatsByPos.get(posId) || [])].sort((a, b) => {
        if (a.plaza_number !== b.plaza_number) return a.plaza_number - b.plaza_number
        if (a.is_vacant !== b.is_vacant) return a.is_vacant ? 1 : -1
        return String(a.worker_name_snapshot || "").localeCompare(String(b.worker_name_snapshot || ""), "es")
      })

      const segments = posMeta.version_segments || []
      const lastSeg = segments[segments.length - 1]
      const uniquePlazasCovered = new Set(
        posSeats.filter((s) => !s.is_vacant).map((s) => s.plaza_number)
      )
      const uniquePlazasSeen = new Set(posSeats.map((s) => s.plaza_number))
      const authorizedCount =
        segments.length > 0
          ? Number(lastSeg.authorized_quantity || 0)
          : posMeta.authorized_quantity > 0
            ? posMeta.authorized_quantity
            : uniquePlazasSeen.size
      const coveredCount = uniquePlazasCovered.size

      const scheduleLabel = (() => {
        if (segments.length > 1) {
          const distinctSchedules = new Set(
            segments.map((sg) =>
              sg.shift_start_time && sg.shift_end_time
                ? `${sg.shift_start_time}–${sg.shift_end_time}`
                : "—"
            )
          )
          if (distinctSchedules.size > 1) {
            return segments
              .map(
                (sg) =>
                  `${sg.shift_start_time && sg.shift_end_time ? `${sg.shift_start_time}–${sg.shift_end_time}` : "—"} (${formatDateDMYExport(sg.from_date)}–${formatDateDMYExport(sg.to_date)})`
              )
              .join(", ")
          }
          return Array.from(distinctSchedules)[0] || "—"
        }
        if (segments.length === 1) {
          return segments[0].shift_start_time && segments[0].shift_end_time
            ? `${segments[0].shift_start_time}–${segments[0].shift_end_time}`
            : "—"
        }
        return posMeta.shift_start_time && posMeta.shift_end_time
          ? `${posMeta.shift_start_time}–${posMeta.shift_end_time}`
          : "—"
      })()

      const plazasLabel = (() => {
        if (segments.length > 1) {
          const distinctAuth = new Set(segments.map((sg) => sg.authorized_quantity))
          if (distinctAuth.size > 1) {
            const detail = segments
              .map(
                (sg) =>
                  `${sg.authorized_quantity} (${formatDateDMYExport(sg.from_date)}–${formatDateDMYExport(sg.to_date)})`
              )
              .join(", ")
            return `${coveredCount} cubiertas / autorizadas: ${detail}`
          }
        }
        return `${coveredCount}/${authorizedCount}`
      })()

      const sampleEntry = posSeats
        .map(
          (s) =>
            (s.worker_entry_id && entriesById.get(s.worker_entry_id)) ||
            (s.assignment_id && entriesByAssignment.get(s.assignment_id)) ||
            null
        )
        .find((x): x is PrenominaWorkerEntry => Boolean(x))
      const jobLabel = posMeta.job_name || sampleEntry?.job_name_snapshot || "—"
      const areaLabel = posMeta.area_name || sampleEntry?.area_name_snapshot || "—"

      const blockTitleRow = mainSheet.addRow([
        `Puesto: ${posMeta.position_name} | Cargo: ${jobLabel} | Área: ${areaLabel} | Horario: ${scheduleLabel} | Plazas: ${plazasLabel}`,
      ])
      blockTitleRow.font = { bold: true }

      const firstDataRow = mainSheet.rowCount + 1
      const posSums = new Array<number>(21).fill(0)
      let blockRealHours = 0
      let blockTheoHours = 0

      for (const seat of posSeats) {
        if (seat.is_vacant) {
          const th = Number(seat.theoretical_hours || 0)
          const thHol = Number(seat.theoretical_holiday_hours || 0)
          blockTheoHours += th
          const rowValues = [
            seat.plaza_number,
            "VACANTE",
            "",
            "",
            null,
            null,
            th,
            thHol,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
          ]
          const row = mainSheet.addRow(rowValues)
          row.getCell(2).font = { italic: true }
          row.getCell(6).numFmt = "#,##0.000000"
          ROTATION_DEC2_COLUMNS.forEach((col) => {
            row.getCell(col).numFmt = "#,##0.00"
          })
          posSums[7] += th
          posSums[8] += thHol
        } else {
          const entry =
            (seat.worker_entry_id && entriesById.get(seat.worker_entry_id)) ||
            (seat.assignment_id && entriesByAssignment.get(seat.assignment_id)) ||
            null
          if (!entry) continue

          const th = Number(seat.theoretical_hours ?? entry.theoretical_hours ?? 0)
          const thHol = Number(seat.theoretical_holiday_hours ?? entry.theoretical_holiday_hours ?? 0)
          const rh = Number(seat.real_hours ?? entry.real_hours ?? 0)
          const rhHol = Number(seat.real_holiday_hours ?? entry.real_holiday_hours ?? 0)
          const normalH = Number(entry.normal_hours || 0)
          const excessH = Number(entry.excess_hours || 0)
          const normalPay = Number(entry.scale_salary_payment || 0)
          const excessPct = Number(entry.excess_percent_applied ?? entry.excess_percent_default ?? 25)
          const excessPay = Number(entry.excess_payment || 0)
          const nightPay = Number(entry.total_night_payment || 0)
          const tenurePay = Number(entry.tenure_payment || 0)
          const acadPay = Number(entry.academic_payment || 0)
          const claPay = Number(entry.cla_total_payment || 0)
          const totalPay = Number(entry.total_payment || 0)
          const groupLabel =
            entry.salary_group_sequence !== null && entry.salary_group_sequence !== undefined
              ? `Grupo ${toRomanNumeral(entry.salary_group_sequence)}`
              : ""

          blockTheoHours += th
          blockRealHours += rh

          const rowValues = [
            seat.plaza_number,
            entry.worker_name_snapshot,
            entry.identification_snapshot || "",
            groupLabel,
            entry.salary_scale_amount !== null ? Number(entry.salary_scale_amount) : null,
            Number(entry.hourly_scale_rate || 0),
            th,
            thHol,
            rh,
            rhHol,
            normalH,
            excessH,
            normalPay,
            excessPct,
            excessPay,
            nightPay,
            tenurePay,
            acadPay,
            claPay,
            totalPay,
          ]
          const row = mainSheet.addRow(rowValues)
          const note = manualNoteFor(entry)
          if (note) {
            row.getCell(2).note = note
          }
          row.getCell(6).numFmt = "#,##0.000000"
          ROTATION_DEC2_COLUMNS.forEach((col) => {
            row.getCell(col).numFmt = "#,##0.00"
          })

          for (const col of ROTATION_SUM_COLUMNS) {
            posSums[col] += Number(rowValues[col - 1] || 0)
          }
        }
      }

      const lastDataRow = mainSheet.rowCount
      const subtotalValues: (string | number | { formula: string; result: number })[] = new Array(20).fill("")
      subtotalValues[1] = `Subtotal ${posMeta.position_name}`
      for (const col of ROTATION_SUM_COLUMNS) {
        const letter = colLetter(col)
        subtotalValues[col - 1] =
          lastDataRow >= firstDataRow
            ? { formula: `SUM(${letter}${firstDataRow}:${letter}${lastDataRow})`, result: r2(posSums[col]) }
            : 0
        grandSums[col] += r2(posSums[col])
      }
      const subtotalRow = mainSheet.addRow(subtotalValues)
      subtotalRow.font = { bold: true }
      subtotalRows.push(subtotalRow.number)
      ROTATION_DEC2_COLUMNS.forEach((col) => {
        if (col !== 5 && col !== 14) {
          subtotalRow.getCell(col).numFmt = "#,##0.00"
        }
      })

      // Línea de control por puesto
      const monthShiftHours = r2(
        posMeta.month_shift_hours !== null && posMeta.month_shift_hours !== undefined
          ? Number(posMeta.month_shift_hours)
          : blockTheoHours
      )
      const theoRounded = r2(blockTheoHours)
      const realRounded = r2(blockRealHours)
      const uncoveredRounded = r2(Math.max(0, monthShiftHours - realRounded))
      const controlRow = mainSheet.addRow([
        "",
        "Control",
        "Horas de turno del mes",
        monthShiftHours,
        "Horas teóricas repartidas",
        theoRounded,
        "Horas reales",
        realRounded,
        "Horas sin cubrir",
        uncoveredRounded,
      ])
      controlRow.font = { italic: true }
      controlRow.getCell(4).numFmt = "#,##0.00"
      controlRow.getCell(6).numFmt = "#,##0.00"
      controlRow.getCell(8).numFmt = "#,##0.00"
      controlRow.getCell(10).numFmt = "#,##0.00"

      mainSheet.addRow([])
    }

    // TOTAL GENERAL (fórmulas SUM de los subtotales)
    const grandValues: (string | number | { formula: string; result: number })[] = new Array(20).fill("")
    grandValues[1] = "TOTAL GENERAL"
    for (const col of ROTATION_SUM_COLUMNS) {
      const letter = colLetter(col)
      const refs = subtotalRows.map((rn) => `${letter}${rn}`).join(",")
      grandValues[col - 1] =
        subtotalRows.length > 0
          ? { formula: `SUM(${refs})`, result: r2(grandSums[col]) }
          : 0
    }
    const grandRow = mainSheet.addRow(grandValues)
    grandRow.font = { bold: true }
    ROTATION_DEC2_COLUMNS.forEach((col) => {
      if (col !== 5 && col !== 14) {
        grandRow.getCell(col).numFmt = "#,##0.00"
      }
    })

    // Hoja 2: Rotación
    const rotSheet = workbook.addWorksheet("Rotación")
    rotSheet.columns = ROTATION_SHEET_WIDTHS.map((width, index) => ({ width, key: `r${index}` }))
    const rotMetaRows: [string, string][] = [
      ["ROTACIÓN DEL MES", ""],
      ["Entidad:", meta.entityName],
      ["Mes:", monthName],
      ["Año:", String(meta.year)],
    ]
    rotMetaRows.forEach(([label, value], index) => {
      const row = rotSheet.addRow([label, value])
      if (index === 0) row.font = { bold: true, size: 14 }
    })
    rotSheet.addRow([])

    const rotHeaderRow = rotSheet.addRow([...ROTATION_SHEET_HEADERS])
    rotHeaderRow.font = { bold: true }
    rotHeaderRow.alignment = { vertical: "middle" }

    for (const d of meta.rotationDays || []) {
      const flags: string[] = []
      if (d.is_manual) flags.push("MANUAL")
      if (d.is_holiday) flags.push("Feriado")
      if (d.is_uncovered) flags.push("Sin cubrir")
      const row = rotSheet.addRow([
        d.position_name,
        formatDateDMYExport(d.shift_date),
        d.start_time || "—",
        d.end_time || "—",
        d.theoretical_plaza ?? "",
        d.worker_name || (d.is_uncovered ? "Sin cubrir" : "—"),
        Number(d.hours_in_month || 0),
        flags.join(", "),
      ])
      row.getCell(7).numFmt = "#,##0.00"
    }

    const buffer = await workbook.xlsx.writeBuffer()
    return new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
  }

  const sheet = workbook.addWorksheet("Prenómina")

  if (meta.periodType === "HOLIDAY") {
    sheet.columns = HOLIDAY_COLUMN_WIDTHS.map((width, index) => ({ width, key: `c${index}` }))

    const metaRows: [string, string][] = [
      ["PRENÓMINA DE DÍAS FERIADOS", ""],
      ["Nombre:", meta.periodName || "Días feriados"],
      ["Entidad:", meta.entityName],
      ["Mes:", monthName],
      ["Año:", String(meta.year)],
      ["Fecha de generación:", dateLabel],
      ["Estado:", PRENOMINA_STATUS_LABELS[meta.status] || meta.status],
    ]
    metaRows.forEach(([label, value], index) => {
      const row = sheet.addRow([label, value])
      if (index === 0) row.font = { bold: true, size: 14 }
    })
    sheet.addRow([])

    const headerRow = sheet.addRow([...HOLIDAY_PRENOMINA_EXPORT_HEADERS])
    headerRow.font = { bold: true }
    headerRow.alignment = { vertical: "middle" }

    const holidaysByEntry = meta.holidaysByEntry || {}
    const includedEntries = entries.filter((entry) =>
      isWorkerIncludedInHolidayExcel(entry, holidaysByEntry[entry.id])
    )

    let totalHours = 0
    let totalScale = 0
    let totalTenure = 0
    let totalAll = 0

    includedEntries.forEach((entry, index) => {
      const holidayItems = (holidaysByEntry[entry.id] || []).filter(
        (h) => Number(h.daily_hours) > 0 && (h.worked || h.pay_if_not_worked)
      )
      const isRotativo = entry.position_schedule_mode === "ROTATIVO"
      const holidaySummary =
        holidayItems.length > 0
          ? `${holidayItems
              .map((h) => `${h.holiday_date.slice(8, 10)}/${h.holiday_date.slice(5, 7)} (${h.holiday_name_snapshot})`)
              .join(", ")}${isRotativo ? ` (${ROTATION_HOLIDAY_DAYS_LABEL})` : ""}`
          : isRotativo
            ? ROTATION_HOLIDAY_DAYS_LABEL
            : "Feriados del período"
      const conditionLabel = entry.holiday_worked
        ? isRotativo
          ? `Sí trabajó (${ROTATION_HOLIDAY_DAYS_LABEL})`
          : "Sí trabajó"
        : "No trabajó (pagado)"
      const salaryMultLabel = entry.holiday_worked
        ? entry.holiday_payment_multiplier === 2
          ? "Doble (2×)"
          : "Sencillo (1×)"
        : "Normal (1×)"
      const tenureMultLabel = entry.holiday_pay_tenure
        ? entry.holiday_tenure_multiplier === 2
          ? "Doble (2×)"
          : "Sencilla (1×)"
        : "No aplica"

      const row = sheet.addRow([
        index + 1,
        entry.worker_name_snapshot,
        entry.salary_scale_amount,
        entry.hourly_scale_rate,
        holidaySummary,
        conditionLabel,
        salaryMultLabel,
        tenureMultLabel,
        entry.worked_hours,
        entry.scale_salary_payment,
        entry.tenure_payment,
        entry.total_payment,
      ])
      HOLIDAY_NUMERIC_COLUMNS.forEach((col) => {
        row.getCell(col).numFmt = "#,##0.00"
      })

      totalHours += Number(entry.worked_hours || 0)
      totalScale += Number(entry.scale_salary_payment || 0)
      totalTenure += Number(entry.tenure_payment || 0)
      totalAll += Number(entry.total_payment || 0)
    })

    const totalRow = sheet.addRow([
      "",
      "TOTAL GENERAL",
      "",
      "",
      "",
      "",
      "",
      "",
      Math.round(totalHours * 100) / 100,
      Math.round(totalScale * 100) / 100,
      Math.round(totalTenure * 100) / 100,
      Math.round(totalAll * 100) / 100,
    ])
    totalRow.font = { bold: true }
    HOLIDAY_NUMERIC_COLUMNS.forEach((col) => {
      totalRow.getCell(col).numFmt = "#,##0.00"
    })

    const buffer = await workbook.xlsx.writeBuffer()
    return new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
  }

  sheet.columns = COLUMN_WIDTHS.map((width, index) => ({ width, key: `c${index}` }))

  // Metadatos de cabecera (Ordinaria)
  const metaRows: [string, string][] = [
    ["PRENÓMINA", ""],
    ["Entidad:", meta.entityName],
    ["Mes:", monthName],
    ["Año:", String(meta.year)],
    ["Fecha de generación:", dateLabel],
    ["Estado:", PRENOMINA_STATUS_LABELS[meta.status] || meta.status],
  ]
  metaRows.forEach(([label, value], index) => {
    const row = sheet.addRow([label, value])
    if (index === 0) row.font = { bold: true, size: 14 }
  })
  sheet.addRow([])

  // Encabezados
  const headerRow = sheet.addRow([...PRENOMINA_EXPORT_HEADERS])
  headerRow.font = { bold: true }
  headerRow.alignment = { vertical: "middle" }

  let totalScale = 0
  let totalTenure = 0
  let totalAcademic = 0
  let totalNight = 0
  let totalCla = 0
  let totalAll = 0

  entries.forEach((entry, index) => {
    const row = sheet.addRow([
      index + 1,
      entry.worker_name_snapshot,
      entry.salary_scale_amount,
      entry.hourly_scale_rate,
      entry.worked_hours,
      entry.scale_salary_payment,
      entry.tenure_payment,
      entry.total_night_payment,
      entry.cla_total_payment,
      entry.academic_payment,
      entry.total_payment,
    ])
    NUMERIC_COLUMNS.forEach((col) => {
      row.getCell(col).numFmt = "#,##0.00"
    })

    totalScale += Number(entry.scale_salary_payment || 0)
    totalTenure += Number(entry.tenure_payment || 0)
    totalAcademic += Number(entry.academic_payment || 0)
    totalNight += Number(entry.total_night_payment || 0)
    totalCla += Number(entry.cla_total_payment || 0)
    totalAll += Number(entry.total_payment || 0)
  })

  // Fila TOTAL GENERAL
  const totalRow = sheet.addRow([
    "",
    "TOTAL GENERAL",
    "",
    "",
    "",
    Math.round(totalScale * 100) / 100,
    Math.round(totalTenure * 100) / 100,
    Math.round(totalNight * 100) / 100,
    Math.round(totalCla * 100) / 100,
    Math.round(totalAcademic * 100) / 100,
    Math.round(totalAll * 100) / 100,
  ])
  totalRow.font = { bold: true }
  NUMERIC_COLUMNS.forEach((col) => {
    totalRow.getCell(col).numFmt = "#,##0.00"
  })

  const buffer = await workbook.xlsx.writeBuffer()
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  })
}

/** Descarga el libro generado en el navegador. */
export function savePrenominaExcelBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
