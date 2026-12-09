import { describe, it, expect, vi, beforeEach } from "vitest"
import ExcelJS from "exceljs"

const { rpcMock, fromMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
}))

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: rpcMock,
    from: fromMock,
  },
}))

vi.mock("@/utils/cuba-date", () => ({
  todayIsoInCuba: () => "2026-12-03",
}))

import { buildStaffingWorkbookBlob } from "../infrastructure/staffing-export.workbook"
import { fetchStaffingExportRows } from "../infrastructure/staffing-export.repository"
import {
  completedMonthsBetweenDates,
  resolveTenureScaleAmountForWorker,
} from "../domain/tenure-scale.rules"
import type { StaffingExportRow, TenureScaleRange } from "../domain/entities"
import { previewVacationConsumption } from "@/modules/vacations-licenses/vacations/domain/rules"
import { hasInvalidComponent, buildComponentsPayload } from "@/modules/contracts/domain/compensation.rules"

describe("Reglas de Antigüedad — Cálculo de meses y tramos", () => {
  const ranges: TenureScaleRange[] = [
    {
      id: "r1",
      from_months: 12,
      to_months: 60,
      amount: 350,
      is_active: true,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    {
      id: "r2",
      from_months: 60,
      to_months: null,
      amount: 700,
      is_active: true,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  ]

  it("calcula meses completos respetando el día del mes sin desfase horario", () => {
    expect(completedMonthsBetweenDates("2021-12-15", "2026-12-03")).toBe(59)
    expect(completedMonthsBetweenDates("2021-12-03", "2026-12-03")).toBe(60)
    expect(completedMonthsBetweenDates("2027-01-01", "2026-12-03")).toBeNull()
    expect(completedMonthsBetweenDates(null, "2026-12-03")).toBeNull()
  })

  it("resuelve null sin tramos activos, 0 bajo el tramo mínimo, y el monto exacto en rango cerrado o abierto", () => {
    expect(resolveTenureScaleAmountForWorker("2021-12-03", "2026-12-03", [])).toBeNull()
    expect(resolveTenureScaleAmountForWorker("2026-06-01", "2026-12-03", ranges)).toBe(0)
    expect(resolveTenureScaleAmountForWorker("2021-12-15", "2026-12-03", ranges)).toBe(350)
    expect(resolveTenureScaleAmountForWorker("2021-12-03", "2026-12-03", ranges)).toBe(700)
    expect(resolveTenureScaleAmountForWorker("2027-01-01", "2026-12-03", ranges)).toBeNull()
  })
})

describe("Anexo 14B — Exportación con valor monetario de Antigüedad y Categoría Académica", () => {
  beforeEach(() => {
    rpcMock.mockReset()
    fromMock.mockReset()
  })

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

  it("enriquece antigüedad y Doctorado/Maestría desde tablas/RPCs cuando entity_staffing_export aún usa versión previa, y lo refleja en el Excel", async () => {
    // Simula un entity_staffing_export legado que omite tenure_amount y devuelve service_start/academic_amount nulos
    rpcMock.mockImplementation(async (fnName: string, params: Record<string, unknown>) => {
      if (fnName === "entity_staffing_export") {
        return {
          data: [
            {
              area_id: "area-1",
              area_name: "Dirección",
              job_id: "job-1",
              job_name: "Director",
              position_id: "pos-1",
              position_name: "Director General",
              occupational_category: "Cuadros",
              worker_id: "w-doc",
              worker_name: "Dra. Ana Ruiz",
              gender_code: "F",
              identification: "80010112345",
              preparation_level: "Superior",
              salary_group_sequence: 20,
              salary: 6000,
              cla_amount: null,
              // tenure_amount omitido intencionalmente (undefined)
              academic_amount: null,
              academic_category: null,
              service_start: null,
              has_masters_degree: false,
              has_doctorate_degree: false,
            },
            {
              area_id: "area-1",
              area_name: "Dirección",
              job_id: "job-2",
              job_name: "Especialista",
              position_id: "pos-2",
              position_name: "Especialista A",
              occupational_category: "Técnicos",
              worker_id: "w-msc",
              worker_name: "MSc. Carlos Gómez",
              gender_code: "M",
              identification: "85020212345",
              preparation_level: "Superior",
              salary_group_sequence: 16,
              salary: 4500,
              cla_amount: null,
              academic_amount: null,
              academic_category: null,
              service_start: null,
              has_masters_degree: false,
              has_doctorate_degree: false,
            },
            {
              area_id: "area-1",
              area_name: "Dirección",
              job_id: "job-3",
              job_name: "Auxiliar",
              position_id: "pos-3",
              position_name: "Plaza Vacante",
              occupational_category: "Servicios",
              worker_id: null,
              worker_name: null,
              gender_code: null,
              identification: null,
              preparation_level: null,
              salary_group_sequence: 5,
              salary: 2500,
              cla_amount: null,
              academic_amount: null,
              academic_category: null,
              service_start: null,
              has_masters_degree: false,
              has_doctorate_degree: false,
            },
          ],
          error: null,
        }
      }

      if (fnName === "resolve_academic_category_payment_for_flags") {
        if (params.p_has_doctorate) {
          return {
            data: { category: "DOCTOR", amount: 1200, configured: true, regime: "EMPRESARIAL", scope: "EMPRESARIAL_ENTITY" },
            error: null,
          }
        }
        if (params.p_has_masters) {
          return {
            data: { category: "MASTER", amount: 800, configured: true, regime: "EMPRESARIAL", scope: "EMPRESARIAL_ENTITY" },
            error: null,
          }
        }
      }

      return { data: null, error: null }
    })

    fromMock.mockImplementation((table: string) => {
      if (table === "workers") {
        return {
          select: () => ({
            in: async () => ({
              data: [
                {
                  id: "w-doc",
                  hire_date: "2018-01-01",
                  employment_start_date: null,
                  has_masters_degree: true,
                  has_doctorate_degree: true, // Doctor > Máster, nunca se suman
                },
                {
                  id: "w-msc",
                  hire_date: "2024-01-01",
                  employment_start_date: "2023-06-01",
                  has_masters_degree: true,
                  has_doctorate_degree: false,
                },
              ],
              error: null,
            }),
          }),
        }
      }

      if (table === "tenure_payment_scales") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({
                  data: [
                    {
                      id: "band-1",
                      organization_entity_id: "ent-1",
                      from_months: 12,
                      to_months: 60,
                      amount: 300,
                      is_active: true,
                    },
                    {
                      id: "band-2",
                      organization_entity_id: "ent-1",
                      from_months: 60,
                      to_months: null,
                      amount: 600,
                      is_active: true,
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        }
      }

      throw new Error(`Unexpected table: ${table}`)
    })

    const rows = await fetchStaffingExportRows("ent-1")
    expect(rows).toHaveLength(3)

    // w-doc: > 60 meses -> 600 antigüedad, Doctor (1200, sin sumar Máster)
    expect(rows[0].tenure_amount).toBe(600)
    expect(rows[0].academic_amount).toBe(1200)
    expect(rows[0].academic_category).toBe("DOCTOR")

    // w-msc: 2023-06-01 -> 2026-12-03 = 42 meses -> 300 antigüedad, Máster (800)
    expect(rows[1].tenure_amount).toBe(300)
    expect(rows[1].academic_amount).toBe(800)
    expect(rows[1].academic_category).toBe("MASTER")

    // Vacante: mantiene nulos
    expect(rows[2].tenure_amount).toBeNull()
    expect(rows[2].academic_amount).toBeNull()

    const blob = await buildStaffingWorkbookBlob(rows, {
      entityName: "Entidad Demo",
      generatedAt: new Date("2026-12-03T12:00:00Z"),
    })
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await blob.arrayBuffer())
    const sheet = workbook.getWorksheet("Anexo14B")!

    const docRow = sheet.getRow(10)
    expect(docRow.getCell(9).value).toBe(7800) // 6000 + 1200 + 600
    expect(docRow.getCell(13).value).toBe(1200)
    expect(docRow.getCell(14).value).toBe(600)

    const mscRow = sheet.getRow(11)
    expect(mscRow.getCell(9).value).toBe(5600) // 4500 + 800 + 300
    expect(mscRow.getCell(13).value).toBe(800)
    expect(mscRow.getCell(14).value).toBe(300)

    const vacantRow = sheet.getRow(12)
    expect(vacantRow.getCell(9).value).toBe(2500)
    expect(vacantRow.getCell(13).value).toBeNull()
    expect(vacantRow.getCell(14).value).toBeNull()
  })

  it("usa el fallback RPC resolve_tenure_payment_for_worker cuando RLS impide leer tenure_payment_scales", async () => {
    rpcMock.mockImplementation(async (fnName: string, params: Record<string, unknown>) => {
      if (fnName === "entity_staffing_export") {
        return {
          data: [
            {
              area_id: "area-1",
              area_name: "Operaciones",
              job_id: "job-1",
              job_name: "Operario",
              position_id: "pos-1",
              position_name: "Operario A",
              occupational_category: "Operarios",
              worker_id: "w-1",
              worker_name: "Luis Díaz",
              gender_code: "M",
              identification: "92030312345",
              preparation_level: "Medio Superior",
              salary_group_sequence: 10,
              salary: 3500,
              cla_amount: null,
              academic_amount: null,
              academic_category: null,
              service_start: "2020-01-01",
              has_masters_degree: false,
              has_doctorate_degree: false,
            },
          ],
          error: null,
        }
      }

      if (fnName === "resolve_tenure_payment_for_worker" && params.p_worker_id === "w-1") {
        return {
          data: [{ amount: 450 }],
          error: null,
        }
      }

      return { data: null, error: null }
    })

    fromMock.mockImplementation((table: string) => {
      if (table === "workers") {
        return {
          select: () => ({
            in: async () => ({
              data: [
                {
                  id: "w-1",
                  hire_date: "2020-01-01",
                  employment_start_date: "2020-01-01",
                  has_masters_degree: false,
                  has_doctorate_degree: false,
                },
              ],
              error: null,
            }),
          }),
        }
      }

      if (table === "tenure_payment_scales") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({
                  data: [], // Simula usuario sin permiso staffing.view bajo RLS
                  error: null,
                }),
              }),
            }),
          }),
        }
      }

      throw new Error(`Unexpected table: ${table}`)
    })

    const rows = await fetchStaffingExportRows("ent-1")
    expect(rows[0].tenure_amount).toBe(450)
    expect(rows[0].academic_amount).toBeNull()
    expect(rpcMock).toHaveBeenCalledWith("resolve_tenure_payment_for_worker", {
      p_entity_id: "ent-1",
      p_worker_id: "w-1",
      p_reference_date: "2026-12-03",
    })
  })
})

describe("Vacaciones — Sábados de hasta 4h 30m cuentan como media jornada (0,5 días)", () => {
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
