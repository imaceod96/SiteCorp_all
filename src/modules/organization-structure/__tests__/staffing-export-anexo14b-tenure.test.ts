import { describe, it, expect } from "vitest"
import ExcelJS from "exceljs"
import { buildStaffingWorkbookBlob } from "../infrastructure/staffing-export.workbook"
import type { StaffingExportRow } from "../domain/entities"
import { previewVacationConsumption } from "@/modules/vacations-licenses/vacations/domain/rules"
import { hasInvalidComponent, buildComponentsPayload } from "@/modules/contracts/domain/compensation.rules"

describe("Anexo 14B — Exportación con valor monetario de Antigüedad", () => {
  it("incluye el monto de antigüedad en la columna 14 y lo suma en la columna 9 (Total)", async () => {
    const mockRow: StaffingExportRow = {
      area_id: "area-1",
      area_name: "Dirección",
      job_id: "job-1",
      job_name: "Especialista",
      position_id: "pos-1",
      position_name: "Especialista Principal",
      occupational_category: "Técnicos",
      worker_id: "w-1",
      worker_name: "Juan Pérez López",
      gender_code: "M",
      identification: "90010112345",
      preparation_level: "Superior",
      salary_group_sequence: 15,
      salary: 5000,
      cla_amount: 300,
      tenure_amount: 450,
      academic_amount: 500,
      academic_category: null,
      service_start: "2020-01-01",
      has_masters_degree: false,
      has_doctorate_degree: false,
    }

    const blob = await buildStaffingWorkbookBlob([mockRow], {
      entityName: "Empresa de Prueba",
      generatedAt: new Date("2026-12-02T12:00:00Z"),
    })

    const arrayBuffer = await blob.arrayBuffer()
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(arrayBuffer)

    const sheet = workbook.getWorksheet("Anexo14B")
    expect(sheet).toBeDefined()

    // Fila 8: NUMBERING_ROW (números de columna 1..15)
    // Fila 9: FIRST_DATA_ROW = Fila de área Dirección
    // Fila 10: Datos del trabajador
    const dataRow = sheet!.getRow(10)

    // Columna 9: Total (5000 + 300 + 500 + 450 = 6250)
    expect(dataRow.getCell(9).value).toBe(6250)
    expect(dataRow.getCell(9).numFmt).toBe("#,##0.00")

    // Columna 10: Salario escala (5000)
    expect(dataRow.getCell(10).value).toBe(5000)

    // Columna 11: CLA (300)
    expect(dataRow.getCell(11).value).toBe(300)

    // Columna 13: Pago por categoría académica (500)
    expect(dataRow.getCell(13).value).toBe(500)

    // Columna 14: Antigüedad / Años de servicios (450)
    expect(dataRow.getCell(14).value).toBe(450)
    expect(dataRow.getCell(14).numFmt).toBe("#,##0.00")
  })
})

describe("Vacaciones — Sábados de 4 horas cuentan como media jornada (0,5 días)", () => {
  it("cuenta sábado como 0,5 días cuando hasHalfDaySaturday es true", () => {
    // Del lunes 2026-10-05 al sábado 2026-10-10: 6 días naturales (5 lun-vie + 1 sábado)
    const resultNormal = previewVacationConsumption("2026-10-05", "2026-10-10", false)
    expect(resultNormal.naturalDays).toBe(6)
    expect(resultNormal.sundays).toBe(0)
    expect(resultNormal.saturdays).toBe(1)
    expect(resultNormal.chargedDays).toBe(6)

    const resultHalfSaturday = previewVacationConsumption("2026-10-05", "2026-10-10", true)
    expect(resultHalfSaturday.naturalDays).toBe(6)
    expect(resultHalfSaturday.sundays).toBe(0)
    expect(resultHalfSaturday.saturdays).toBe(1)
    // 6 - 0 - 0.5 = 5.5 días
    expect(resultHalfSaturday.chargedDays).toBe(5.5)
  })

  it("descuenta 0,5 por cada sábado en períodos de varias semanas", () => {
    // Del lunes 2026-10-05 al sábado 2026-10-17: 13 días naturales (1 domingo, 2 sábados, 10 lun-vie)
    const resultHalfSaturday = previewVacationConsumption("2026-10-05", "2026-10-17", true)
    expect(resultHalfSaturday.naturalDays).toBe(13)
    expect(resultHalfSaturday.sundays).toBe(1)
    expect(resultHalfSaturday.saturdays).toBe(2)
    // 13 - 1 (domingo) - 2 * 0.5 (sábados) = 11 días
    expect(resultHalfSaturday.chargedDays).toBe(11)
  })
})

describe("Contratos — Retribución con solo descripción (sin importe)", () => {
  it("valida que solo se requiera descripción y no importe", () => {
    const invalidEmptyDesc = [{ key: "1", component_type: "ADDITIONAL_PAYMENT" as const, description: "   " }]
    expect(hasInvalidComponent(invalidEmptyDesc)).toBe(true)

    const validDescNoAmount = [{ key: "2", component_type: "ADDITIONAL_PAYMENT" as const, description: "Plus por productividad" }]
    expect(hasInvalidComponent(validDescNoAmount)).toBe(false)
  })

  it("construye el payload con amount 0 y conserva la descripción", () => {
    const drafts = [
      { key: "1", component_type: "ADDITIONAL_PAYMENT" as const, description: "Pago por guardia técnica" },
      { key: "2", component_type: "ABNORMAL_CONDITIONS" as const, description: "Exposición a ruido" },
    ]
    const payload = buildComponentsPayload(drafts)
    expect(payload).toEqual([
      { component_type: "ADDITIONAL_PAYMENT", description: "Pago por guardia técnica", amount: 0 },
      { component_type: "ABNORMAL_CONDITIONS", description: "Exposición a ruido", amount: 0 },
    ])
  })
})
