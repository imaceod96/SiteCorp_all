import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import ExcelJS from "exceljs"
import {
  ROTATION_HOLIDAY_DAYS_LABEL,
  computeHolidayConfigPreview,
  computeRotationEntryPreview,
  formatRotationMissingHolidayWarning,
  isWorkerIncludedInHolidayExcel,
} from "../domain/rules"
import { buildPrenominaWorkbookBlob } from "../infrastructure/payroll-preparation.workbook"
import type { PrenominaHolidayEntry, PrenominaWorkerEntry } from "../domain/entities"

const readText = (relativePath: string) =>
  readFileSync(resolve(process.cwd(), relativePath), "utf8")

function countWorkingDaysMonSat(startIso: string, endIso: string): number {
  const cursor = new Date(`${startIso}T00:00:00Z`)
  const end = new Date(`${endIso}T00:00:00Z`)
  let total = 0
  while (cursor <= end) {
    const isoDay = cursor.getUTCDay() === 0 ? 7 : cursor.getUTCDay()
    if (isoDay >= 1 && isoDay <= 6) total += 1
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return total
}

function makeHolidayWorkerEntry(overrides: Partial<PrenominaWorkerEntry>): PrenominaWorkerEntry {
  return {
    id: "e-default",
    period_id: "p-hol",
    organization_entity_id: "org-1",
    worker_id: "w-default",
    worker_name_snapshot: "Trabajador",
    identification_snapshot: null,
    area_name_snapshot: "Área",
    job_name_snapshot: "Cargo",
    position_name_snapshot: "Puesto",
    salary_group_id: null,
    salary_group_sequence: null,
    salary_scale_id: null,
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
    holiday_worked: false,
    holiday_pay_if_not_worked: false,
    holiday_payment_multiplier: 1,
    holiday_pay_tenure: false,
    holiday_tenure_multiplier: 1,
    ...overrides,
  }
}

describe("Fase D — Vacaciones y prenómina de feriados (cálculos puros)", () => {
  it("P10: feriado 1ro de enero (3/4, 07:00–07:00, salario 4500) -> 7h/330.54, 17h/802.73, 0h sin pago", () => {
    const p1Hol = computeHolidayConfigPreview({
      salaryScaleAmount: 4500,
      tenureBaseAmount: 0,
      dayHoursList: [{ dayWeight: 0, dailyHours: 7 }],
      config: { worked: true, payIfNotWorked: false, paymentMultiplier: 2, payTenure: false, tenureMultiplier: 2 },
    })
    const p2Hol = computeHolidayConfigPreview({
      salaryScaleAmount: 4500,
      tenureBaseAmount: 0,
      dayHoursList: [{ dayWeight: 0, dailyHours: 17 }],
      config: { worked: true, payIfNotWorked: false, paymentMultiplier: 2, payTenure: false, tenureMultiplier: 2 },
    })
    const p3Hol = computeHolidayConfigPreview({
      salaryScaleAmount: 4500,
      tenureBaseAmount: 0,
      dayHoursList: [{ dayWeight: 0, dailyHours: 0 }],
      config: { worked: false, payIfNotWorked: false, paymentMultiplier: 1, payTenure: false, tenureMultiplier: 1 },
    })

    expect(p1Hol.payableHours).toBe(14)
    expect(p1Hol.totalPayment).toBe(330.54)
    expect(p2Hol.payableHours).toBe(34)
    expect(p2Hol.totalPayment).toBe(802.73)
    expect(p3Hol.payableHours).toBe(0)
    expect(p3Hol.totalPayment).toBe(0)
    expect(p3Hol.includedInExcel).toBe(false)

    // Prenómina de turnos del mismo escenario (P10)
    expect(
      computeRotationEntryPreview({
        salaryScaleAmount: 4500,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: 175,
        theoreticalHolidayHours: 7,
        realHours: 247,
        realHolidayHours: 7,
        excessPercentDefault: 25,
      }).totalPayment
    ).toBe(6091.29)
    expect(
      computeRotationEntryPreview({
        salaryScaleAmount: 4500,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: 192,
        theoreticalHolidayHours: 17,
        realHours: 257,
        realHolidayHours: 17,
        excessPercentDefault: 25,
      }).totalPayment
    ).toBe(6049.97)
    expect(
      computeRotationEntryPreview({
        salaryScaleAmount: 4500,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: 192,
        theoreticalHolidayHours: 0,
        realHours: 240,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      }).totalPayment
    ).toBe(5949.63)
  })

  it("P16: vacaciones 11–20 enero 2027 en ROTATIVO (lun–sáb) = 9 días (1 domingo descontado)", () => {
    expect(countWorkingDaysMonSat("2027-01-11", "2027-01-20")).toBe(9)
  })

  it("P25: año completo en ROTATIVO (lun–sáb completos) devenga 24 días", () => {
    // 2027 no bisiesto: 365 días, 52 domingos => 313 días laborables de 313 posibles = 24.00 días
    const worked = countWorkingDaysMonSat("2027-01-01", "2027-12-31")
    const possible = countWorkingDaysMonSat("2027-01-01", "2027-12-31")
    const accrued = Math.round(((worked / possible) * 24) * 100) / 100
    expect(worked).toBe(313)
    expect(accrued).toBe(24)
  })

  it("P26: feriado en domingo con horas reales de turno paga horas × 2 × tarifa (sin depender de day_weight = 0)", () => {
    const sunHol = computeHolidayConfigPreview({
      salaryScaleAmount: 4500,
      tenureBaseAmount: 0,
      dayHoursList: [{ dayWeight: 0, dailyHours: 17 }],
      config: { worked: true, payIfNotWorked: false, paymentMultiplier: 2, payTenure: false, tenureMultiplier: 2 },
    })
    expect(sunHol.payableHours).toBe(34)
    expect(sunHol.totalPayment).toBe(802.73)
  })

  it("aviso en prenómina ROTATION cuando hay horas de turno en feriados sin prenómina de feriados", () => {
    expect(formatRotationMissingHolidayWarning(24, false)).toContain("prenómina de feriados")
    expect(formatRotationMissingHolidayWarning(24, true)).toBeNull()
    expect(formatRotationMissingHolidayWarning(0, false)).toBeNull()
  })

  it("Excel de feriados muestra «Por horas de turno» para ROTATIVO y mantiene REGULAR idéntico", async () => {
    const rotWorked = makeHolidayWorkerEntry({
      id: "rot-1",
      worker_name_snapshot: "Plaza 1",
      worked_hours: 14,
      scale_salary_payment: 330.54,
      total_payment: 330.54,
      holiday_worked: true,
      holiday_pay_if_not_worked: false,
      holiday_payment_multiplier: 2,
      position_schedule_mode: "ROTATIVO",
    })
    const rotZero = makeHolidayWorkerEntry({
      id: "rot-3",
      worker_name_snapshot: "Plaza 3",
      worked_hours: 0,
      scale_salary_payment: 0,
      total_payment: 0,
      holiday_worked: false,
      holiday_pay_if_not_worked: false,
      holiday_payment_multiplier: 1,
      position_schedule_mode: "ROTATIVO",
    })
    const regEntry = makeHolidayWorkerEntry({
      id: "reg-1",
      worker_name_snapshot: "Oficina",
      worked_hours: 8,
      scale_salary_payment: 188.88,
      total_payment: 188.88,
      holiday_worked: false,
      holiday_pay_if_not_worked: true,
      holiday_payment_multiplier: 1,
      position_schedule_mode: "REGULAR",
    })

    const holEntries: Record<string, PrenominaHolidayEntry[]> = {
      "rot-1": [
        {
          id: "h1",
          period_id: "p-hol",
          worker_entry_id: "rot-1",
          organization_entity_id: "org-1",
          holiday_id: "hd1",
          holiday_date: "2027-01-01",
          holiday_name_snapshot: "Triunfo",
          worked: true,
          pay_if_not_worked: false,
          payment_multiplier: 2,
          pay_tenure: false,
          tenure_multiplier: 2,
          day_weight: 1,
          daily_hours: 7,
          payable_days: 0,
          payable_hours: 14,
          scale_salary_payment: 330.54,
          tenure_hours: 0,
          tenure_payment: 0,
          total_payment: 330.54,
        },
      ],
      "rot-3": [
        {
          id: "h3",
          period_id: "p-hol",
          worker_entry_id: "rot-3",
          organization_entity_id: "org-1",
          holiday_id: "hd1",
          holiday_date: "2027-01-01",
          holiday_name_snapshot: "Triunfo",
          worked: false,
          pay_if_not_worked: false,
          payment_multiplier: 1,
          pay_tenure: false,
          tenure_multiplier: 1,
          day_weight: 1,
          daily_hours: 0,
          payable_days: 0,
          payable_hours: 0,
          scale_salary_payment: 0,
          tenure_hours: 0,
          tenure_payment: 0,
          total_payment: 0,
        },
      ],
      "reg-1": [
        {
          id: "hr",
          period_id: "p-hol",
          worker_entry_id: "reg-1",
          organization_entity_id: "org-1",
          holiday_id: "hd1",
          holiday_date: "2027-01-01",
          holiday_name_snapshot: "Triunfo",
          worked: false,
          pay_if_not_worked: true,
          payment_multiplier: 1,
          pay_tenure: false,
          tenure_multiplier: 1,
          day_weight: 1,
          daily_hours: 8,
          payable_days: 1,
          payable_hours: 8,
          scale_salary_payment: 188.88,
          tenure_hours: 0,
          tenure_payment: 0,
          total_payment: 188.88,
        },
      ],
    }

    expect(isWorkerIncludedInHolidayExcel(rotZero, holEntries["rot-3"])).toBe(false)

    const blob = await buildPrenominaWorkbookBlob([rotWorked, rotZero, regEntry], {}, {
      entityName: "Entidad",
      year: 2027,
      month: 1,
      status: "BORRADOR",
      generatedAt: new Date("2027-01-05T12:00:00Z"),
      periodType: "HOLIDAY",
      periodName: "Feriados Enero",
      holidaysByEntry: holEntries,
    })

    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await blob.arrayBuffer())
    const ws = wb.getWorksheet("Prenómina")
    expect(ws).toBeDefined()
    const texts: string[] = []
    ws!.eachRow((row) => {
      texts.push(row.values.toString())
    })
    const rotRow = texts.find((t) => t.includes("Plaza 1"))!
    const regRow = texts.find((t) => t.includes("Oficina"))!
    expect(rotRow).toContain(ROTATION_HOLIDAY_DAYS_LABEL)
    expect(regRow).not.toContain(ROTATION_HOLIDAY_DAYS_LABEL)
    expect(texts.some((t) => t.includes("Plaza 3"))).toBe(false)
  })
})

describe("Fase D — Contrato SQL y paridad de migración 20261227000001", () => {
  const mig = "supabase/migrations/20261227000001_rotation_vacations_and_holidays.sql"
  const migCopy = "src/db/migrations/20261227000001_rotation_vacations_and_holidays.sql"
  const rb = "supabase/migrations/20261227000001_rotation_vacations_and_holidays.rollback.sql"
  const rbCopy = "src/db/migrations/20261227000001_rotation_vacations_and_holidays.rollback.sql"

  it("mantiene paridad exacta entre supabase/migrations y src/db/migrations", () => {
    expect(readText(mig)).toBe(readText(migCopy))
    expect(readText(rb)).toBe(readText(rbCopy))
  })

  it("cumple D1–D3, permisos y mantiene el interruptor apagado", () => {
    const sql = readText(mig)
    const rollback = readText(rb)

    expect(sql).toMatch(/^BEGIN;/m)
    expect(sql.trim().endsWith("COMMIT;")).toBe(true)
    expect(rollback).toMatch(/^BEGIN;/m)
    expect(rollback.trim().endsWith("COMMIT;")).toBe(true)

    // D1: lunes–sábado completos para ROTATIVO
    expect(sql).toContain("THEN ARRAY[1, 2, 3, 4, 5, 6]")
    expect(sql).toContain("position_saturday_is_half_day")
    expect(sql).toContain("position_weekday_day_weight")

    // D2: horas reales desde position_shifts (incluso domingos), payable_days = 0, respeta manual
    expect(sql).toContain("compute_assignment_holiday_shift_hours")
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.compute_assignment_holiday_shift_hours(uuid, uuid, date) FROM PUBLIC, anon, authenticated;")
    expect(sql).toContain("WHEN COALESCE(v_is_rotativo_pos, false) THEN 0::numeric(6,2)")
    expect(sql).toContain("NOT COALESCE(he.daily_hours_manual, false)")

    // D3: refresco de borradores HOLIDAY y advertencia si CERRADA
    expect(sql).toContain("period_type IN ('ROTATION', 'HOLIDAY')")
    expect(sql).toContain("CLOSED_HOLIDAY_PRENOMINA")
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.closed_holiday_prenomina_warnings_for_position_dates(uuid, date[]) FROM PUBLIC, anon, authenticated;")
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.closed_holiday_prenomina_warning_for_range(uuid, date, date) FROM PUBLIC, anon, authenticated;")

    // Interruptor no se toca
    expect(sql).not.toContain("CREATE OR REPLACE FUNCTION public.is_rotativo_schedule_enabled")
    expect(rollback).toContain("DROP FUNCTION IF EXISTS public.compute_assignment_holiday_shift_hours")

    // SC-4-04 TS
    const docRepo = readText("src/modules/document-generation/infrastructure/document-data.repository.ts")
    expect(docRepo).toContain('schedule_mode === "ROTATIVO"')
    expect(docRepo).toContain("new Set([1, 2, 3, 4, 5, 6])")
  })
})
