import { describe, expect, it, vi } from "vitest"
import ExcelJS from "exceljs"
import { supabase } from "@/lib/supabase"
import {
  buildRotationExportContextFromData,
  selectRotationExportContext,
} from "../infrastructure/payroll-preparation.repository"
import {
  HOLIDAY_PRENOMINA_EXPORT_HEADERS,
  PRENOMINA_EXPORT_HEADERS,
  ROTATION_PRENOMINA_EXPORT_HEADERS,
  ROTATION_SHEET_HEADERS,
  buildPrenominaFileName,
  buildPrenominaWorkbookBlob,
} from "../infrastructure/payroll-preparation.workbook"
import type {
  PrenominaHolidayEntry,
  PrenominaRotationSeat,
  PrenominaWorkerEntry,
  RotationExportDayRow,
  RotationExportPositionMeta,
} from "../domain/entities"

async function loadWorkbookFromBlob(blob: Blob): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook()
  const arrayBuffer = await blob.arrayBuffer()
  await wb.xlsx.load(arrayBuffer)
  return wb
}

function makeWorkerEntry(overrides: Partial<PrenominaWorkerEntry>): PrenominaWorkerEntry {
  return {
    id: "e-default",
    period_id: "p-rot",
    organization_entity_id: "org-1",
    worker_id: "w-default",
    worker_name_snapshot: "Trabajador",
    identification_snapshot: "90010112345",
    area_name_snapshot: "Seguridad",
    job_name_snapshot: "Custodio",
    position_name_snapshot: "Garita Norte",
    salary_group_id: "sg-1",
    salary_group_sequence: 10,
    salary_scale_id: "ss-1",
    salary_scale_amount: 4500,
    salary_currency: "CUP",
    workday_hours: 8,
    worked_days: 0,
    worked_hours: 0,
    hourly_scale_rate: 23.609654,
    scale_salary_payment: 0,
    employment_start_date_snapshot: null,
    tenure_reference_date: null,
    tenure_years: null,
    tenure_months: null,
    tenure_total_months: null,
    tenure_band_id: null,
    tenure_band_label: null,
    tenure_base_amount: 0,
    tenure_hourly_rate: 0,
    tenure_payment: 0,
    tenure_status: "NO_START_DATE",
    has_masters_degree_snapshot: false,
    has_doctorate_degree_snapshot: false,
    academic_category: null,
    academic_status: "OK",
    academic_monthly_amount: null,
    academic_hourly_rate: 0,
    academic_payment: 0,
    cla_applied: false,
    cla_day_enabled: false,
    cla_day_used: false,
    cla_day_hourly_rate: null,
    cla_day_minutes: 0,
    cla_day_hours: 0,
    cla_day_payment: 0,
    cla_night_enabled: false,
    cla_night_used: false,
    cla_night1_start: null,
    cla_night1_end: null,
    cla_night1_hourly_rate: null,
    cla_night1_minutes: 0,
    cla_night1_hours: 0,
    cla_night1_payment: 0,
    cla_night2_start: null,
    cla_night2_end: null,
    cla_night2_hourly_rate: null,
    cla_night2_minutes: 0,
    cla_night2_hours: 0,
    cla_night2_payment: 0,
    cla_total_payment: 0,
    night_payment_19_23: 0,
    night_payment_23_07: 0,
    total_night_payment: 0,
    total_payment: 0,
    plaza_number_snapshot: 1,
    theoretical_shifts: 0,
    theoretical_hours: 0,
    theoretical_holiday_hours: 0,
    real_hours: 0,
    real_holiday_hours: 0,
    real_net_hours_override: null,
    net_theoretical_hours: 0,
    net_real_hours: 0,
    normal_hours: 0,
    excess_hours: 0,
    excess_percent_default: 25,
    excess_percent_override: null,
    excess_percent_applied: 25,
    excess_payment: 0,
    night_manual_override: false,
    ...overrides,
  }
}

function makeSeat(overrides: Partial<PrenominaRotationSeat>): PrenominaRotationSeat {
  return {
    id: "seat-default",
    period_id: "p-rot",
    organization_entity_id: "org-1",
    position_id: "pos-1",
    position_name_snapshot: "Garita Norte",
    plaza_number: 1,
    worker_entry_id: null,
    assignment_id: null,
    worker_id: null,
    worker_name_snapshot: null,
    is_vacant: false,
    theoretical_shifts: 0,
    theoretical_hours: 0,
    theoretical_holiday_hours: 0,
    real_hours: 0,
    real_holiday_hours: 0,
    net_theoretical_hours: 0,
    net_real_hours: 0,
    excess_hours: 0,
    difference_hours: 0,
    ...overrides,
  }
}

function buildJanuary2027Days(
  positionId: string,
  positionName: string,
  options?: { uncoveredDates?: Set<string>; manualDates?: Set<string>; holidayDates?: Set<string> }
): RotationExportDayRow[] {
  const rows: RotationExportDayRow[] = []
  const cursor = new Date("2026-12-31T00:00:00Z")
  const end = new Date("2027-01-31T00:00:00Z")
  let idx = 0
  while (cursor <= end) {
    const iso = cursor.toISOString().slice(0, 10)
    const isUncovered = options?.uncoveredDates?.has(iso) ?? false
    const hoursInMonth = iso === "2026-12-31" ? 7 : iso === "2027-01-31" ? 17 : 24
    rows.push({
      position_id: positionId,
      position_name: positionName,
      shift_date: iso,
      start_time: "07:00",
      end_time: "07:00",
      theoretical_plaza: (idx % 4) + 1,
      worker_name: isUncovered ? null : `Trabajador ${(idx % 3) + 1}`,
      hours_in_month: isUncovered ? 0 : hoursInMonth,
      is_manual: options?.manualDates?.has(iso) ?? false,
      is_holiday: options?.holidayDates?.has(iso) ?? false,
      is_uncovered: isUncovered,
    })
    idx += 1
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return rows
}

function findRowByCellText(sheet: ExcelJS.Worksheet, col: number, text: string): ExcelJS.Row | undefined {
  for (let r = 1; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r)
    if (String(row.getCell(col).value ?? "") === text) return row
  }
  return undefined
}

function cellNumericValue(cell: ExcelJS.Cell): number {
  const val = cell.value
  if (typeof val === "number") return val
  if (val && typeof val === "object" && "result" in val && typeof val.result === "number") {
    return val.result
  }
  return Number(val)
}

describe("Fase E — Exportación Excel de prenómina de turnos rotativos", () => {
  it("genera el nombre de archivo con «turnos», mes y año para ROTATION y preserva REGULAR/HOLIDAY", () => {
    const rotName = buildPrenominaFileName("Empresa Demo", 2027, 1, "Prenómina mensual", "ROTATION")
    expect(rotName.toLowerCase()).toContain("turnos")
    expect(rotName).toContain("Enero")
    expect(rotName).toContain("2027")
    expect(rotName).toMatch(/\.xlsx$/)

    const regName = buildPrenominaFileName("Empresa Demo", 2027, 1, "Prenómina mensual", "REGULAR")
    expect(regName).toBe("Prenomina_Empresa_Demo_Enero_2027.xlsx")

    const holName = buildPrenominaFileName("Empresa Demo", 2027, 1, "Feriados", "HOLIDAY")
    expect(holName).toBe("Prenomina_Empresa_Demo_Feriados_Enero_2027.xlsx")
  })

  it("E1: P3 (3/4, sin feriados) genera 2 hojas, 20 columnas exactas, 4 filas (última VACANTE 185 h), importes exactos, control 744/744/744/0 y 32 filas en Rotación", async () => {
    const entries: PrenominaWorkerEntry[] = [
      makeWorkerEntry({
        id: "e-1",
        worker_id: "w-1",
        assignment_id: "a-1",
        worker_name_snapshot: "Ana Pérez",
        plaza_number_snapshot: 1,
        theoretical_hours: 175,
        real_hours: 248,
        net_theoretical_hours: 175,
        net_real_hours: 248,
        normal_hours: 175,
        excess_hours: 73,
        scale_salary_payment: 4131.69,
        excess_payment: 2154.38,
        total_night_payment: 116.4,
        total_payment: 6402.47,
      }),
      makeWorkerEntry({
        id: "e-2",
        worker_id: "w-2",
        assignment_id: "a-2",
        worker_name_snapshot: "Luis Gómez",
        plaza_number_snapshot: 2,
        theoretical_hours: 192,
        real_hours: 248,
        net_theoretical_hours: 192,
        net_real_hours: 248,
        normal_hours: 192,
        excess_hours: 56,
        scale_salary_payment: 4533.05,
        excess_payment: 1652.68,
        total_night_payment: 121.6,
        total_payment: 6307.33,
        real_net_hours_override: 248,
      }),
      makeWorkerEntry({
        id: "e-3",
        worker_id: "w-3",
        assignment_id: "a-3",
        worker_name_snapshot: "Marta Díaz",
        plaza_number_snapshot: 3,
        theoretical_hours: 192,
        real_hours: 248,
        net_theoretical_hours: 192,
        net_real_hours: 248,
        normal_hours: 192,
        excess_hours: 56,
        scale_salary_payment: 4533.05,
        excess_payment: 1652.67,
        total_night_payment: 121.6,
        total_payment: 6307.32,
        excess_percent_override: 25,
        night_manual_override: true,
      }),
    ]

    const seats: PrenominaRotationSeat[] = [
      makeSeat({
        id: "s-1",
        plaza_number: 1,
        worker_entry_id: "e-1",
        assignment_id: "a-1",
        worker_id: "w-1",
        worker_name_snapshot: "Ana Pérez",
        theoretical_hours: 175,
        real_hours: 248,
      }),
      makeSeat({
        id: "s-2",
        plaza_number: 2,
        worker_entry_id: "e-2",
        assignment_id: "a-2",
        worker_id: "w-2",
        worker_name_snapshot: "Luis Gómez",
        theoretical_hours: 192,
        real_hours: 248,
      }),
      makeSeat({
        id: "s-3",
        plaza_number: 3,
        worker_entry_id: "e-3",
        assignment_id: "a-3",
        worker_id: "w-3",
        worker_name_snapshot: "Marta Díaz",
        theoretical_hours: 192,
        real_hours: 248,
      }),
      makeSeat({
        id: "s-4",
        plaza_number: 4,
        is_vacant: true,
        theoretical_hours: 185,
        real_hours: 0,
      }),
    ]

    const positions: RotationExportPositionMeta[] = [
      {
        position_id: "pos-1",
        position_name: "Garita Norte",
        job_name: "Custodio",
        area_name: "Seguridad",
        shift_start_time: "07:00",
        shift_end_time: "07:00",
        authorized_quantity: 4,
        covered_count: 3,
      },
    ]

    const days = buildJanuary2027Days("pos-1", "Garita Norte", {
      manualDates: new Set(["2027-01-10"]),
      holidayDates: new Set(["2027-01-01"]),
    })

    const blob = await buildPrenominaWorkbookBlob(entries, {}, {
      entityName: "Entidad Demo",
      year: 2027,
      month: 1,
      status: "BORRADOR",
      generatedAt: new Date("2027-02-01T12:00:00Z"),
      periodType: "ROTATION",
      periodName: "Prenómina de turnos",
      rotationSeats: seats,
      rotationPositions: positions,
      rotationDays: days,
    })

    const wb = await loadWorkbookFromBlob(blob)
    expect(wb.worksheets.map((s) => s.name)).toEqual(["Prenómina de turnos", "Rotación"])

    const main = wb.getWorksheet("Prenómina de turnos")!
    const headerRow = main.getRow(9)
    const headers = Array.from({ length: 20 }, (_, i) => String(headerRow.getCell(i + 1).value ?? ""))
    expect(headers).toEqual([...ROTATION_PRENOMINA_EXPORT_HEADERS])
    expect(headers).toHaveLength(20)

    // Bloque: fila 10 título, 11..14 las 4 filas (3 trabajadores + 1 VACANTE)
    expect(String(main.getRow(10).getCell(1).value)).toContain("Plazas: 3/4")
    expect(String(main.getRow(14).getCell(2).value)).toBe("VACANTE")
    expect(Number(main.getRow(14).getCell(7).value)).toBe(185)

    // Formatos numéricos y notas de ajuste manual RRHH
    expect(main.getRow(11).getCell(6).numFmt).toBe("#,##0.000000")
    expect(main.getRow(11).getCell(13).numFmt).toBe("#,##0.00")
    expect(main.getRow(11).getCell(2).note).toBeUndefined()
    expect(String(main.getRow(12).getCell(2).note)).toContain("horas reales netas")
    expect(String(main.getRow(13).getCell(2).note)).toContain("% de exceso")
    expect(String(main.getRow(13).getCell(2).note)).toContain("nocturnidad")

    // Subtotal con fórmulas SUM y valores exactos almacenados
    const subtotalRow = findRowByCellText(main, 2, "Subtotal Garita Norte")!
    expect(subtotalRow).toBeDefined()
    expect((subtotalRow.getCell(13).value as { formula: string }).formula).toBe("SUM(M11:M14)")
    expect(cellNumericValue(subtotalRow.getCell(13))).toBeCloseTo(13197.79, 2)
    expect(cellNumericValue(subtotalRow.getCell(15))).toBeCloseTo(5459.73, 2)
    expect(cellNumericValue(subtotalRow.getCell(16))).toBeCloseTo(359.6, 2)
    expect(cellNumericValue(subtotalRow.getCell(20))).toBeCloseTo(19017.12, 2)

    // Línea de control: 744 / 744 / 744 / 0
    const controlRow = findRowByCellText(main, 2, "Control")!
    expect(controlRow).toBeDefined()
    expect(Number(controlRow.getCell(4).value)).toBe(744)
    expect(Number(controlRow.getCell(6).value)).toBe(744)
    expect(Number(controlRow.getCell(8).value)).toBe(744)
    expect(Number(controlRow.getCell(10).value)).toBe(0)

    // TOTAL GENERAL con fórmula SUM referenciando subtotal
    const grandRow = findRowByCellText(main, 2, "TOTAL GENERAL")!
    expect(grandRow).toBeDefined()
    expect((grandRow.getCell(20).value as { formula: string }).formula).toBe(
      `SUM(T${subtotalRow.number})`
    )
    expect(cellNumericValue(grandRow.getCell(20))).toBeCloseTo(19017.12, 2)

    // Hoja 2: Rotación con 32 filas (31/12/2026 a 31/01/2027)
    const rot = wb.getWorksheet("Rotación")!
    const rotHeaders = Array.from({ length: 8 }, (_, i) => String(rot.getRow(6).getCell(i + 1).value ?? ""))
    expect(rotHeaders).toEqual([...ROTATION_SHEET_HEADERS])
    const dataRows = rot.rowCount - 6
    expect(dataRows).toBe(32)
    expect(String(rot.getRow(7).getCell(2).value)).toBe("31/12/2026")
    expect(String(rot.getRow(38).getCell(2).value)).toBe("31/01/2027")
    expect(rot.getRow(7).getCell(7).numFmt).toBe("#,##0.00")
    expect(String(rot.getRow(8).getCell(8).value)).toContain("Feriado")
    expect(String(rot.getRow(17).getCell(8).value)).toContain("MANUAL")
  })

  it("E2: puesto 1/4 refleja 377 horas sin cubrir en control y 16 días «Sin cubrir» en Rotación", async () => {
    const uncoveredDates = new Set<string>()
    for (let d = 1; d <= 16; d += 1) {
      uncoveredDates.add(`2027-01-${String(d).padStart(2, "0")}`)
    }

    const blob = await buildPrenominaWorkbookBlob(
      [
        makeWorkerEntry({
          id: "e-only",
          assignment_id: "a-only",
          worker_name_snapshot: "Carlos Ruiz",
          plaza_number_snapshot: 1,
          theoretical_hours: 186,
          real_hours: 367,
          normal_hours: 186,
          excess_hours: 181,
          scale_salary_payment: 4391.4,
          excess_payment: 5341.68,
          total_payment: 9733.08,
        }),
      ],
      {},
      {
        entityName: "Entidad Demo",
        year: 2027,
        month: 1,
        status: "BORRADOR",
        generatedAt: new Date("2027-02-01T12:00:00Z"),
        periodType: "ROTATION",
        rotationSeats: [
          makeSeat({
            id: "s-1",
            plaza_number: 1,
            worker_entry_id: "e-only",
            assignment_id: "a-only",
            worker_name_snapshot: "Carlos Ruiz",
            theoretical_hours: 186,
            real_hours: 367,
          }),
          makeSeat({ id: "s-2", plaza_number: 2, is_vacant: true, theoretical_hours: 186 }),
          makeSeat({ id: "s-3", plaza_number: 3, is_vacant: true, theoretical_hours: 186 }),
          makeSeat({ id: "s-4", plaza_number: 4, is_vacant: true, theoretical_hours: 186 }),
        ],
        rotationPositions: [
          {
            position_id: "pos-1",
            position_name: "Garita Norte",
            job_name: "Custodio",
            area_name: "Seguridad",
            shift_start_time: "07:00",
            shift_end_time: "07:00",
            authorized_quantity: 4,
            covered_count: 1,
          },
        ],
        rotationDays: buildJanuary2027Days("pos-1", "Garita Norte", { uncoveredDates }),
      }
    )

    const wb = await loadWorkbookFromBlob(blob)
    const main = wb.getWorksheet("Prenómina de turnos")!
    const controlRow = findRowByCellText(main, 2, "Control")!
    expect(Number(controlRow.getCell(4).value)).toBe(744)
    expect(Number(controlRow.getCell(8).value)).toBe(367)
    expect(Number(controlRow.getCell(10).value)).toBe(377)

    const rot = wb.getWorksheet("Rotación")!
    let uncoveredCount = 0
    for (let r = 7; r <= rot.rowCount; r += 1) {
      if (String(rot.getRow(r).getCell(8).value ?? "").includes("Sin cubrir")) {
        uncoveredCount += 1
      }
    }
    expect(uncoveredCount).toBe(16)
  })

  it("E3: una misma plaza con dos trabajadores y un hueco muestra 2 filas de trabajadores y 1 fila VACANTE", async () => {
    const blob = await buildPrenominaWorkbookBlob(
      [
        makeWorkerEntry({
          id: "e-a",
          assignment_id: "a-a",
          worker_name_snapshot: "Elena Torres",
          plaza_number_snapshot: 2,
          theoretical_hours: 80,
          real_hours: 80,
          total_payment: 1888.77,
        }),
        makeWorkerEntry({
          id: "e-b",
          assignment_id: "a-b",
          worker_name_snapshot: "Pedro Sosa",
          plaza_number_snapshot: 2,
          theoretical_hours: 70,
          real_hours: 70,
          total_payment: 1652.68,
        }),
      ],
      {},
      {
        entityName: "Entidad Demo",
        year: 2027,
        month: 1,
        status: "BORRADOR",
        generatedAt: new Date("2027-02-01T12:00:00Z"),
        periodType: "ROTATION",
        rotationSeats: [
          makeSeat({ id: "s-b", plaza_number: 2, worker_entry_id: "e-b", assignment_id: "a-b", worker_name_snapshot: "Pedro Sosa", theoretical_hours: 70, real_hours: 70 }),
          makeSeat({ id: "s-vac", plaza_number: 2, is_vacant: true, theoretical_hours: 35, real_hours: 0 }),
          makeSeat({ id: "s-a", plaza_number: 2, worker_entry_id: "e-a", assignment_id: "a-a", worker_name_snapshot: "Elena Torres", theoretical_hours: 80, real_hours: 80 }),
        ],
        rotationPositions: [
          {
            position_id: "pos-1",
            position_name: "Garita Sur",
            job_name: "Custodio",
            area_name: "Seguridad",
            shift_start_time: "07:00",
            shift_end_time: "07:00",
            authorized_quantity: 1,
            covered_count: 1,
          },
        ],
        rotationDays: [],
      }
    )

    const wb = await loadWorkbookFromBlob(blob)
    const main = wb.getWorksheet("Prenómina de turnos")!
    // Filas de datos del bloque: 11, 12, 13 (trabajadores primero ordenados, luego VACANTE)
    expect(Number(main.getRow(11).getCell(1).value)).toBe(2)
    expect(String(main.getRow(11).getCell(2).value)).toBe("Elena Torres")
    expect(Number(main.getRow(12).getCell(1).value)).toBe(2)
    expect(String(main.getRow(12).getCell(2).value)).toBe("Pedro Sosa")
    expect(Number(main.getRow(13).getCell(1).value)).toBe(2)
    expect(String(main.getRow(13).getCell(2).value)).toBe("VACANTE")
    expect(Number(main.getRow(13).getCell(7).value)).toBe(35)
  })

  it("E4: dos puestos ROTATIVO generan un bloque por puesto y TOTAL GENERAL suma ambos subtotales con fórmula", async () => {
    const blob = await buildPrenominaWorkbookBlob(
      [
        makeWorkerEntry({
          id: "e-p1",
          assignment_id: "a-p1",
          position_name_snapshot: "Garita Norte",
          worker_name_snapshot: "Ana Pérez",
          total_payment: 1000,
          scale_salary_payment: 1000,
        }),
        makeWorkerEntry({
          id: "e-p2",
          assignment_id: "a-p2",
          position_name_snapshot: "Garita Sur",
          worker_name_snapshot: "Luis Gómez",
          total_payment: 2500,
          scale_salary_payment: 2500,
        }),
      ],
      {},
      {
        entityName: "Entidad Demo",
        year: 2027,
        month: 1,
        status: "BORRADOR",
        generatedAt: new Date("2027-02-01T12:00:00Z"),
        periodType: "ROTATION",
        rotationSeats: [
          makeSeat({
            id: "s-p1",
            position_id: "pos-1",
            position_name_snapshot: "Garita Norte",
            plaza_number: 1,
            worker_entry_id: "e-p1",
            assignment_id: "a-p1",
            worker_name_snapshot: "Ana Pérez",
            theoretical_hours: 186,
            real_hours: 186,
          }),
          makeSeat({
            id: "s-p2",
            position_id: "pos-2",
            position_name_snapshot: "Garita Sur",
            plaza_number: 1,
            worker_entry_id: "e-p2",
            assignment_id: "a-p2",
            worker_name_snapshot: "Luis Gómez",
            theoretical_hours: 186,
            real_hours: 186,
          }),
        ],
        rotationPositions: [
          {
            position_id: "pos-1",
            position_name: "Garita Norte",
            job_name: "Custodio",
            area_name: "Norte",
            shift_start_time: "07:00",
            shift_end_time: "07:00",
            authorized_quantity: 1,
            covered_count: 1,
          },
          {
            position_id: "pos-2",
            position_name: "Garita Sur",
            job_name: "Custodio",
            area_name: "Sur",
            shift_start_time: "19:00",
            shift_end_time: "19:00",
            authorized_quantity: 1,
            covered_count: 1,
          },
        ],
        rotationDays: [],
      }
    )

    const wb = await loadWorkbookFromBlob(blob)
    const main = wb.getWorksheet("Prenómina de turnos")!
    const sub1 = findRowByCellText(main, 2, "Subtotal Garita Norte")!
    const sub2 = findRowByCellText(main, 2, "Subtotal Garita Sur")!
    const grand = findRowByCellText(main, 2, "TOTAL GENERAL")!

    expect(sub1).toBeDefined()
    expect(sub2).toBeDefined()
    expect(grand).toBeDefined()
    expect((grand.getCell(20).value as { formula: string }).formula).toBe(
      `SUM(T${sub1.number},T${sub2.number})`
    )
    expect(cellNumericValue(grand.getCell(20))).toBeCloseTo(3500, 2)
  })

  it("E5: los Excel REGULAR y HOLIDAY permanecen intactos (una sola hoja «Prenómina» y encabezados originales)", async () => {
    const regBlob = await buildPrenominaWorkbookBlob(
      [
        makeWorkerEntry({
          id: "e-reg",
          worked_hours: 190.6,
          scale_salary_payment: 4500,
          total_payment: 4500,
        }),
      ],
      {},
      {
        entityName: "Entidad Demo",
        year: 2027,
        month: 1,
        status: "BORRADOR",
        generatedAt: new Date("2027-02-01T12:00:00Z"),
        periodType: "REGULAR",
      }
    )
    const regWb = await loadWorkbookFromBlob(regBlob)
    expect(regWb.worksheets.map((s) => s.name)).toEqual(["Prenómina"])
    const regSheet = regWb.getWorksheet("Prenómina")!
    const regHeaders = Array.from(
      { length: PRENOMINA_EXPORT_HEADERS.length },
      (_, i) => String(regSheet.getRow(8).getCell(i + 1).value ?? "")
    )
    expect(regHeaders).toEqual([...PRENOMINA_EXPORT_HEADERS])

    const holEntry = makeWorkerEntry({
      id: "e-hol",
      position_schedule_mode: "REGULAR",
      holiday_worked: true,
      holiday_payment_multiplier: 2,
      worked_hours: 8,
      scale_salary_payment: 377.75,
      total_payment: 377.75,
    })
    const holItems: PrenominaHolidayEntry[] = [
      {
        id: "h-1",
        period_id: "p-hol",
        worker_entry_id: "e-hol",
        organization_entity_id: "org-1",
        holiday_id: "hd-1",
        holiday_date: "2027-01-01",
        holiday_name_snapshot: "Triunfo",
        worked: true,
        pay_if_not_worked: false,
        payment_multiplier: 2,
        pay_tenure: false,
        tenure_multiplier: 2,
        day_weight: 1,
        daily_hours: 8,
        payable_days: 1,
        payable_hours: 16,
        scale_salary_payment: 377.75,
        tenure_hours: 0,
        tenure_payment: 0,
        total_payment: 377.75,
      },
    ]
    const holBlob = await buildPrenominaWorkbookBlob([holEntry], {}, {
      entityName: "Entidad Demo",
      year: 2027,
      month: 1,
      status: "BORRADOR",
      generatedAt: new Date("2027-02-01T12:00:00Z"),
      periodType: "HOLIDAY",
      periodName: "Feriados Enero",
      holidaysByEntry: { "e-hol": holItems },
    })
    const holWb = await loadWorkbookFromBlob(holBlob)
    expect(holWb.worksheets.map((s) => s.name)).toEqual(["Prenómina"])
    const holSheet = holWb.getWorksheet("Prenómina")!
    const holHeaders = Array.from(
      { length: HOLIDAY_PRENOMINA_EXPORT_HEADERS.length },
      (_, i) => String(holSheet.getRow(9).getCell(i + 1).value ?? "")
    )
    expect(holHeaders).toEqual([...HOLIDAY_PRENOMINA_EXPORT_HEADERS])
  })

  it("Corrección 4: month_shift_hours viene de las versiones del mes (744h aunque teóricas sumen 648h)", async () => {
    const { positions, days } = buildRotationExportContextFromData(
      2027,
      1,
      [
        {
          id: "pos-1",
          name: "Garita Norte",
          schedule_mode: "ROTATIVO",
          authorized_quantity: 4,
          shift_start_time: "07:00:00",
          shift_end_time: "07:00:00",
          job: { name: "Custodio", area: { name: "Seguridad" } },
        },
      ],
      [
        {
          position_id: "pos-1",
          effective_from: "2026-12-31",
          effective_to: null,
          authorized_quantity: 4,
          initial_plaza: 1,
          shift_start_time: "07:00:00",
          shift_end_time: "07:00:00",
        },
      ],
      [],
      []
    )

    expect(positions).toHaveLength(1)
    expect(positions[0].month_shift_hours).toBe(744)
    expect(days).toHaveLength(32)

    const entries: PrenominaWorkerEntry[] = [
      makeWorkerEntry({ id: "e-1", assignment_id: "a-1", worker_name_snapshot: "T1", plaza_number_snapshot: 1, theoretical_hours: 192, real_hours: 204 }),
      makeWorkerEntry({ id: "e-2", assignment_id: "a-2", worker_name_snapshot: "T2", plaza_number_snapshot: 2, theoretical_hours: 192, real_hours: 204 }),
      makeWorkerEntry({ id: "e-3", assignment_id: "a-3", worker_name_snapshot: "T3", plaza_number_snapshot: 3, theoretical_hours: 192, real_hours: 204 }),
      makeWorkerEntry({ id: "e-4", assignment_id: "a-4", worker_name_snapshot: "T4 (desde 19/01)", plaza_number_snapshot: 4, theoretical_hours: 72, real_hours: 132 }),
    ]
    const seats: PrenominaRotationSeat[] = [
      makeSeat({ id: "s-1", plaza_number: 1, worker_entry_id: "e-1", assignment_id: "a-1", worker_name_snapshot: "T1", theoretical_hours: 192, real_hours: 204 }),
      makeSeat({ id: "s-2", plaza_number: 2, worker_entry_id: "e-2", assignment_id: "a-2", worker_name_snapshot: "T2", theoretical_hours: 192, real_hours: 204 }),
      makeSeat({ id: "s-3", plaza_number: 3, worker_entry_id: "e-3", assignment_id: "a-3", worker_name_snapshot: "T3", theoretical_hours: 192, real_hours: 204 }),
      makeSeat({ id: "s-4", plaza_number: 4, worker_entry_id: "e-4", assignment_id: "a-4", worker_name_snapshot: "T4 (desde 19/01)", theoretical_hours: 72, real_hours: 132 }),
    ]

    const blob = await buildPrenominaWorkbookBlob(entries, {}, {
      entityName: "Entidad Demo",
      year: 2027,
      month: 1,
      status: "BORRADOR",
      generatedAt: new Date("2027-02-01T12:00:00Z"),
      periodType: "ROTATION",
      rotationSeats: seats,
      rotationPositions: positions,
      rotationDays: days,
    })

    const wb = await loadWorkbookFromBlob(blob)
    const main = wb.getWorksheet("Prenómina de turnos")!
    const controlRow = findRowByCellText(main, 2, "Control")!
    expect(controlRow).toBeDefined()
    expect(Number(controlRow.getCell(4).value)).toBe(744)
    expect(Number(controlRow.getCell(6).value)).toBe(648)
    expect(Number(controlRow.getCell(8).value)).toBe(744)
    expect(Number(controlRow.getCell(10).value)).toBe(0)
  })

  it("Corrección 5a: mes cerrado usa horario y plazas de position_rotation_versions vigentes en ese mes (ignora cambios posteriores)", async () => {
    const { positions, days } = buildRotationExportContextFromData(
      2027,
      1,
      [
        {
          id: "pos-closed",
          name: "Garita Histórica",
          // El puesto hoy (marzo) tiene 6 plazas y horario 19:00–07:00
          schedule_mode: "ROTATIVO",
          authorized_quantity: 6,
          shift_start_time: "19:00:00",
          shift_end_time: "07:00:00",
          job: { name: "Custodio", area: { name: "Seguridad" } },
        },
      ],
      [
        {
          position_id: "pos-closed",
          effective_from: "2026-12-31",
          effective_to: "2027-02-28",
          authorized_quantity: 4,
          initial_plaza: 1,
          shift_start_time: "07:00:00",
          shift_end_time: "07:00:00",
        },
        {
          position_id: "pos-closed",
          effective_from: "2027-03-01",
          effective_to: null,
          authorized_quantity: 6,
          initial_plaza: 1,
          shift_start_time: "19:00:00",
          shift_end_time: "07:00:00",
        },
      ],
      [],
      []
    )

    expect(positions[0].shift_start_time).toBe("07:00")
    expect(positions[0].shift_end_time).toBe("07:00")
    expect(positions[0].authorized_quantity).toBe(4)

    const blob = await buildPrenominaWorkbookBlob(
      [
        makeWorkerEntry({ id: "e-1", assignment_id: "a-1", position_name_snapshot: "Garita Histórica", plaza_number_snapshot: 1, theoretical_hours: 186, real_hours: 248 }),
        makeWorkerEntry({ id: "e-2", assignment_id: "a-2", position_name_snapshot: "Garita Histórica", plaza_number_snapshot: 2, theoretical_hours: 186, real_hours: 248 }),
        makeWorkerEntry({ id: "e-3", assignment_id: "a-3", position_name_snapshot: "Garita Histórica", plaza_number_snapshot: 3, theoretical_hours: 186, real_hours: 248 }),
      ],
      {},
      {
        entityName: "Entidad Demo",
        year: 2027,
        month: 1,
        status: "CERRADA",
        generatedAt: new Date("2027-04-01T12:00:00Z"),
        periodType: "ROTATION",
        rotationSeats: [
          makeSeat({ id: "s-1", position_id: "pos-closed", plaza_number: 1, worker_entry_id: "e-1", assignment_id: "a-1", theoretical_hours: 186, real_hours: 248 }),
          makeSeat({ id: "s-2", position_id: "pos-closed", plaza_number: 2, worker_entry_id: "e-2", assignment_id: "a-2", theoretical_hours: 186, real_hours: 248 }),
          makeSeat({ id: "s-3", position_id: "pos-closed", plaza_number: 3, worker_entry_id: "e-3", assignment_id: "a-3", theoretical_hours: 186, real_hours: 248 }),
          makeSeat({ id: "s-4", position_id: "pos-closed", plaza_number: 4, is_vacant: true, theoretical_hours: 186, real_hours: 0 }),
        ],
        rotationPositions: positions,
        rotationDays: days,
      }
    )

    const wb = await loadWorkbookFromBlob(blob)
    const main = wb.getWorksheet("Prenómina de turnos")!
    const titleText = String(main.getRow(10).getCell(1).value)
    expect(titleText).toContain("Horario: 07:00–07:00")
    expect(titleText).toContain("Plazas: 3/4")
    expect(titleText).not.toContain("19:00")
  })

  it("Corrección 5b: cambio de versión a mitad de mes muestra ambos horarios y ambas plazas con sus fechas en el título del bloque", async () => {
    const { positions, days } = buildRotationExportContextFromData(
      2027,
      1,
      [
        {
          id: "pos-split",
          name: "Garita Cambio",
          schedule_mode: "ROTATIVO",
          authorized_quantity: 5,
          shift_start_time: "08:00:00",
          shift_end_time: "08:00:00",
          job: { name: "Custodio", area: { name: "Seguridad" } },
        },
      ],
      [
        {
          position_id: "pos-split",
          effective_from: "2026-12-31",
          effective_to: "2027-01-15",
          authorized_quantity: 4,
          initial_plaza: 1,
          shift_start_time: "07:00:00",
          shift_end_time: "07:00:00",
        },
        {
          position_id: "pos-split",
          effective_from: "2027-01-16",
          effective_to: null,
          authorized_quantity: 5,
          initial_plaza: 1,
          shift_start_time: "08:00:00",
          shift_end_time: "08:00:00",
        },
      ],
      [],
      []
    )

    expect(positions[0].month_shift_hours).toBe(744)
    expect(positions[0].version_segments).toEqual([
      {
        from_date: "2027-01-01",
        to_date: "2027-01-15",
        shift_start_time: "07:00",
        shift_end_time: "07:00",
        authorized_quantity: 4,
      },
      {
        from_date: "2027-01-16",
        to_date: "2027-01-31",
        shift_start_time: "08:00",
        shift_end_time: "08:00",
        authorized_quantity: 5,
      },
    ])

    const blob = await buildPrenominaWorkbookBlob(
      [
        makeWorkerEntry({ id: "e-1", assignment_id: "a-1", position_name_snapshot: "Garita Cambio", plaza_number_snapshot: 1, theoretical_hours: 186, real_hours: 186 }),
      ],
      {},
      {
        entityName: "Entidad Demo",
        year: 2027,
        month: 1,
        status: "CERRADA",
        generatedAt: new Date("2027-02-01T12:00:00Z"),
        periodType: "ROTATION",
        rotationSeats: [
          makeSeat({ id: "s-1", position_id: "pos-split", plaza_number: 1, worker_entry_id: "e-1", assignment_id: "a-1", theoretical_hours: 186, real_hours: 186 }),
        ],
        rotationPositions: positions,
        rotationDays: days,
      }
    )

    const wb = await loadWorkbookFromBlob(blob)
    const main = wb.getWorksheet("Prenómina de turnos")!
    const titleText = String(main.getRow(10).getCell(1).value)
    expect(titleText).toContain("07:00–07:00 (01/01/2027–15/01/2027), 08:00–08:00 (16/01/2027–31/01/2027)")
    expect(titleText).toContain("4 (01/01/2027–15/01/2027), 5 (16/01/2027–31/01/2027)")
  })

  it("Corrección 5c: selectRotationExportContext lanza error si falla position_rotation_versions o position_shifts", async () => {
    const mockBuilder = (result: { data: unknown; error: unknown }) => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        gte: () => chain,
        lte: () => chain,
        order: () => chain,
        then: (onFulfilled: (val: unknown) => unknown) => Promise.resolve(result).then(onFulfilled),
      }
      return chain
    }

    const posData = [
      {
        id: "pos-1",
        name: "Garita Norte",
        schedule_mode: "ROTATIVO",
        authorized_quantity: 4,
        shift_start_time: "07:00:00",
        shift_end_time: "07:00:00",
        job: null,
      },
    ]

    const spy = vi.spyOn(supabase, "from")
    try {
      spy.mockImplementation(((table: string) => {
        if (table === "organization_positions") return mockBuilder({ data: posData, error: null })
        if (table === "position_rotation_versions") {
          return mockBuilder({ data: null, error: new Error("RLS denied versions") })
        }
        return mockBuilder({ data: [], error: null })
      }) as never)

      await expect(
        selectRotationExportContext("org-1", 2027, 1, ["pos-1"], [])
      ).rejects.toThrow("RLS denied versions")

      spy.mockImplementation(((table: string) => {
        if (table === "organization_positions") return mockBuilder({ data: posData, error: null })
        if (table === "position_rotation_versions") return mockBuilder({ data: [], error: null })
        if (table === "position_shifts") {
          return mockBuilder({ data: null, error: new Error("Network error shifts") })
        }
        return mockBuilder({ data: [], error: null })
      }) as never)

      await expect(
        selectRotationExportContext("org-1", 2027, 1, ["pos-1"], [])
      ).rejects.toThrow("Network error shifts")
    } finally {
      spy.mockRestore()
    }
  })
})

