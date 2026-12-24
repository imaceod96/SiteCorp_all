import type { Workbook } from "exceljs"
import {
  MONTH_LABELS,
  PRENOMINA_STATUS_LABELS,
  ROTATION_HOLIDAY_DAYS_LABEL,
  isWorkerIncludedInHolidayExcel,
} from "../domain/rules"
import type { PrenominaExportMeta, PrenominaNightEntry, PrenominaWorkerEntry } from "../domain/entities"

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

/**
 * Nombre del archivo exportado:
 * `Prenomina_[Entidad]_[Mes]_[Año].xlsx` o `Prenomina_[Entidad]_[Nombre]_[Mes]_[Año].xlsx`.
 */
export function buildPrenominaFileName(
  entityName: string,
  year: number,
  month: number,
  periodName?: string
): string {
  const safeName = sanitizeFileToken(entityName, "Entidad")
  const monthName = MONTH_LABELS[month - 1] || String(month)
  const trimmedPeriod = (periodName || "").trim()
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

  const sheet = workbook.addWorksheet("Prenómina")
  const monthName = MONTH_LABELS[meta.month - 1] || String(meta.month)
  const dateLabel = meta.generatedAt.toLocaleDateString("es-CU")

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
