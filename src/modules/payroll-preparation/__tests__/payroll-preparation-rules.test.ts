import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  buildStandardCubaHolidaysForYear,
  canCreateHolidayPrenominaInMonth,
  canDeletePrenominaPeriod,
  computeEntryPreview,
  computeHolidayConfigPreview,
  computeMaxWorkedDaysInPeriod,
  countUncoveredHolidaysInMonth,
  formatMissingHolidayPrenominaWarning,
  getDaysInMonth,
  getHolidaysInMonth,
  isEntryExcludedByExpiredContract,
  isWorkerIncludedInHolidayExcel,
  validateWorkedDays,
} from "../domain/rules"
import { normalizeWorkerEntry } from "../domain/normalization"
import {
  buildPrenominaFileName,
  buildPrenominaWorkbookBlob,
} from "../infrastructure/payroll-preparation.workbook"
import type { EntityAnnualHoliday, PrenominaHolidayEntry, PrenominaWorkerEntry } from "../domain/entities"

describe("QA #4 y #5 — Prenómina: tope de días e integración de asignaciones", () => {
  it("QA #4: calcula los días del mes y el tope por fecha de alta/baja en noviembre 2026", () => {
    expect(getDaysInMonth(2026, 11)).toBe(30)
    expect(getDaysInMonth(2024, 2)).toBe(29)

    // Laura Tester: alta 16/11/2026 -> máximo 15 días en noviembre
    const lauraMax = computeMaxWorkedDaysInPeriod({
      year: 2026,
      month: 11,
      activeStartDate: "2026-11-16",
      activeEndDate: null,
    })
    expect(lauraMax).toBe(15)

    // Rechaza 45 días (> días del mes) y 20 días (> días de alta de Laura)
    expect(
      validateWorkedDays(45, { maxMonthDays: 30, maxActiveDays: lauraMax })
    ).toContain("días del mes (30)")

    expect(
      validateWorkedDays(20, { maxMonthDays: 30, maxActiveDays: lauraMax })
    ).toContain("días de alta del trabajador en el período (15)")

    expect(
      validateWorkedDays(15, { maxMonthDays: 30, maxActiveDays: lauraMax })
    ).toBeNull()
  })

  it("QA #5: calcula topes por cada asignación histórica en el mes (Carlos Tester 16–20 y 25–30)", () => {
    const especialistaMax = computeMaxWorkedDaysInPeriod({
      year: 2026,
      month: 11,
      activeStartDate: "2026-11-16",
      activeEndDate: "2026-11-20",
    })
    const directorMax = computeMaxWorkedDaysInPeriod({
      year: 2026,
      month: 11,
      activeStartDate: "2026-11-25",
      activeEndDate: null,
    })

    expect(especialistaMax).toBe(5)
    expect(directorMax).toBe(6)

    const normalized = normalizeWorkerEntry({
      id: "e1",
      period_id: "p1",
      organization_entity_id: "ent1",
      worker_id: "w1",
      worker_name_snapshot: "Carlos Tester",
      identification_snapshot: "90010112345",
      area_name_snapshot: "RRHH",
      job_name_snapshot: "Especialista en Gestión de RRHH",
      position_name_snapshot: "Especialista RRHH QA",
      salary_group_id: null,
      salary_group_sequence: 2,
      salary_scale_id: null,
      salary_scale_amount: 5500,
      salary_currency: "CUP",
      workday_hours: 8,
      worked_days: 5,
      period_active_start: "2026-11-16",
      period_active_end: "2026-11-20",
      max_worked_days: 5,
      absence_days_in_period: 0,
      proposed_worked_days: 5,
      worked_days_manual: false,
      worked_hours: 40,
      hourly_scale_rate: 28.856243,
      scale_salary_payment: 1154.25,
      employment_start_date_snapshot: "2026-11-16",
      tenure_reference_date: "2026-11-30",
      tenure_years: 0,
      tenure_months: 0,
      tenure_total_months: 0,
      tenure_band_id: null,
      tenure_band_label: null,
      tenure_base_amount: null,
      tenure_hourly_rate: 0,
      tenure_payment: 0,
      tenure_status: "OK",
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
      total_payment: 1154.25,
    } as PrenominaWorkerEntry)

    expect(normalized.max_worked_days).toBe(5)
    expect(normalized.proposed_worked_days).toBe(5)
    expect(normalized.period_active_start).toBe("2026-11-16")
    expect(normalized.period_active_end).toBe("2026-11-20")
  })
})

describe("Contratos por tiempo determinado vencidos — exclusión de prenómina", () => {
  const overdueAlert = {
    worker_id: "w-expired",
    assignment_id: "a-expired",
    contract_id: "c-expired",
    contract_end_date: "2026-11-20",
    alert_state: "OVERDUE",
  }

  const dueTodayAlert = {
    worker_id: "w-today",
    assignment_id: "a-today",
    contract_id: "c-today",
    contract_end_date: "2026-11-30",
    alert_state: "DUE_TODAY",
  }

  it("excluye en BORRADOR al trabajador cuyo contrato determinado ya venció (noviembre o diciembre)", () => {
    const entry = { worker_id: "w-expired", assignment_id: "a-expired" }
    expect(
      isEntryExcludedByExpiredContract(
        entry,
        { period_year: 2026, period_month: 11, status: "BORRADOR" },
        [overdueAlert],
        "2026-11-30"
      )
    ).toBe(true)

    expect(
      isEntryExcludedByExpiredContract(
        entry,
        { period_year: 2026, period_month: 12, status: "BORRADOR" },
        [overdueAlert],
        "2026-11-30"
      )
    ).toBe(true)
  })

  it("mantiene al trabajador si su contrato vence hoy (aún no vencido) o en período anterior previo al vencimiento o en CERRADA", () => {
    expect(
      isEntryExcludedByExpiredContract(
        { worker_id: "w-today", assignment_id: "a-today" },
        { period_year: 2026, period_month: 11, status: "BORRADOR" },
        [dueTodayAlert],
        "2026-11-30"
      )
    ).toBe(false)

    // Octubre 2026: el contrato venció recién el 20/11/2026
    expect(
      isEntryExcludedByExpiredContract(
        { worker_id: "w-expired", assignment_id: "a-expired" },
        { period_year: 2026, period_month: 10, status: "BORRADOR" },
        [overdueAlert],
        "2026-11-30"
      )
    ).toBe(false)

    // Período cerrado: congelado
    expect(
      isEntryExcludedByExpiredContract(
        { worker_id: "w-expired", assignment_id: "a-expired" },
        { period_year: 2026, period_month: 11, status: "CERRADA" },
        [overdueAlert],
        "2026-11-30"
      )
    ).toBe(false)
  })

  it("en pluriempleo excluye únicamente la asignación con contrato vencido y conserva la otra", () => {
    expect(
      isEntryExcludedByExpiredContract(
        { worker_id: "w-expired", assignment_id: "a-other-active" },
        { period_year: 2026, period_month: 11, status: "BORRADOR" },
        [overdueAlert],
        "2026-11-30"
      )
    ).toBe(false)
  })

  it("mantiene paridad entre supabase/migrations y src/db/migrations para 20261130000011", () => {
    const supabaseSql = fs.readFileSync(
      path.resolve("supabase/migrations/20261130000011_expired_determined_contract_prenomina_exclusion.sql"),
      "utf8"
    )
    const dbSql = fs.readFileSync(
      path.resolve("src/db/migrations/20261130000011_expired_determined_contract_prenomina_exclusion.sql"),
      "utf8"
    )
    expect(supabaseSql).toBe(dbSql)
    expect(supabaseSql).toContain("prenomina_contract_is_expired")
    expect(supabaseSql).toContain("DELETE FROM public.prenomina_worker_entries")
    expect(supabaseSql).toContain("contract_prenomina_auto_refresh_trg")
  })
})

describe("Eliminación de períodos de prenómina exclusiva para SuperAdmin", () => {
  it("autoriza canDeletePrenominaPeriod únicamente cuando isPlatformSuperAdmin es true", () => {
    expect(canDeletePrenominaPeriod(true)).toBe(true)
    expect(canDeletePrenominaPeriod(false)).toBe(false)
  })

  it("mantiene paridad de la migración 20261130000012 y exige is_platform_superadmin()", () => {
    const supabaseSql = fs.readFileSync(
      path.resolve("supabase/migrations/20261130000012_superadmin_delete_prenomina_period.sql"),
      "utf8"
    )
    const dbSql = fs.readFileSync(
      path.resolve("src/db/migrations/20261130000012_superadmin_delete_prenomina_period.sql"),
      "utf8"
    )
    expect(supabaseSql).toBe(dbSql)
    expect(supabaseSql).toContain("public.prenomina_delete_period(p_period_id uuid)")
    expect(supabaseSql).toContain("public.is_platform_superadmin()")
    expect(supabaseSql).toContain("DELETE FROM public.prenomina_periods")
    expect(supabaseSql).toContain("ERRCODE = '42501'")
  })

  it("EntityPrenomina restringe el botón de eliminar períodos con canDeletePrenominaPeriod(isPlatformSuperAdmin)", () => {
    const pageSrc = fs.readFileSync(
      path.resolve("src/modules/payroll-preparation/presentation/pages/EntityPrenomina.tsx"),
      "utf8"
    )
    expect(pageSrc).toContain("canDeletePrenominaPeriod(isPlatformSuperAdmin)")
    expect(pageSrc).toContain("deletePrenominaPeriod")
    expect(pageSrc).toContain("AlertDialog")
  })
})

describe("Calendario anual y Prenómina de días feriados", () => {
  const sampleHolidays: EntityAnnualHoliday[] = [
    {
      id: "h-nov-28",
      company_client_id: "client1",
      organization_entity_id: "ent1",
      holiday_date: "2026-11-28",
      holiday_year: 2026,
      name: "Feriado Sábado Media Jornada",
      notes: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    {
      id: "h-nov-27",
      company_client_id: "client1",
      organization_entity_id: "ent1",
      holiday_date: "2026-11-27",
      holiday_year: 2026,
      name: "Feriado Viernes",
      notes: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    {
      id: "h-dec-25",
      company_client_id: "client1",
      organization_entity_id: "ent1",
      holiday_date: "2026-12-25",
      holiday_year: 2026,
      name: "Navidad",
      notes: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  ]

  it("filtra feriados por mes ordenados y habilita prenómina adicional sólo si hay feriados", () => {
    const novHolidays = getHolidaysInMonth(sampleHolidays, 2026, 11)
    expect(novHolidays.map((h) => h.holiday_date)).toEqual(["2026-11-27", "2026-11-28"])
    expect(canCreateHolidayPrenominaInMonth(sampleHolidays, 2026, 11)).toBe(true)
    expect(canCreateHolidayPrenominaInMonth(sampleHolidays, 2026, 10)).toBe(false)

    const standardCuba = buildStandardCubaHolidaysForYear(2026)
    expect(standardCuba.some((h) => h.holiday_date === "2026-05-01")).toBe(true)
    expect(standardCuba.some((h) => h.holiday_date === "2026-12-25")).toBe(true)
  })

  it("descuenta los feriados dentro del rango activo en el tope de días de la prenómina ordinaria", () => {
    const regularMax = computeMaxWorkedDaysInPeriod({
      year: 2026,
      month: 11,
      activeStartDate: "2026-11-16",
      activeEndDate: null,
      holidayDates: ["2026-11-10", "2026-11-27", "2026-11-28"],
    })
    // Del 16 al 30 hay 15 días; 2026-11-10 queda fuera, se descuentan 2 días -> 13
    expect(regularMax).toBe(13)
  })

  it("precalcula horas reales y pagos según si trabajó, si se paga normal, sencillo/doble y antigüedad", () => {
    const dayHours = [
      { dayWeight: 1, dailyHours: 8 }, // Viernes jornada completa
      { dayWeight: 0.5, dailyHours: 4 }, // Sábado media jornada (<= 4h30)
    ]

    // a) No trabajó y NO se paga -> $0, 0h y excluido del Excel
    const caseNotPaid = computeHolidayConfigPreview({
      salaryScaleAmount: 5500,
      tenureBaseAmount: 1000,
      dayHoursList: dayHours,
      config: {
        worked: false,
        payIfNotWorked: false,
        paymentMultiplier: 1,
        payTenure: true,
        tenureMultiplier: 2,
      },
    })
    expect(caseNotPaid.totalPayment).toBe(0)
    expect(caseNotPaid.payableHours).toBe(0)
    expect(caseNotPaid.payableDays).toBe(0)
    expect(caseNotPaid.tenurePayment).toBe(0)
    expect(caseNotPaid.includedInExcel).toBe(false)

    // b) No trabajó pero SÍ se paga normal (1x) -> 1.5 días, 12 horas, sin antigüedad
    const casePaidNormal = computeHolidayConfigPreview({
      salaryScaleAmount: 5500,
      tenureBaseAmount: 1000,
      dayHoursList: dayHours,
      config: {
        worked: false,
        payIfNotWorked: true,
        paymentMultiplier: 2, // ignorado si no trabajó
        payTenure: false,
        tenureMultiplier: 1,
      },
    })
    expect(casePaidNormal.payableDays).toBe(1.5)
    expect(casePaidNormal.payableHours).toBe(12)
    expect(casePaidNormal.scaleSalaryPayment).toBe(346.27)
    expect(casePaidNormal.tenurePayment).toBe(0)
    expect(casePaidNormal.totalPayment).toBe(346.27)
    expect(casePaidNormal.includedInExcel).toBe(true)

    // c) Sí trabajó doble (2x) con antigüedad doble (2x) -> 3 días, 24h escala + 24h antigüedad
    const caseWorkedDouble = computeHolidayConfigPreview({
      salaryScaleAmount: 5500,
      tenureBaseAmount: 1000,
      dayHoursList: dayHours,
      config: {
        worked: true,
        payIfNotWorked: false,
        paymentMultiplier: 2,
        payTenure: true,
        tenureMultiplier: 2,
      },
    })
    expect(caseWorkedDouble.payableDays).toBe(3)
    expect(caseWorkedDouble.payableHours).toBe(24)
    expect(caseWorkedDouble.tenureHours).toBe(24)
    expect(caseWorkedDouble.scaleSalaryPayment).toBe(692.55)
    expect(caseWorkedDouble.tenurePayment).toBe(125.92)
    expect(caseWorkedDouble.totalPayment).toBe(818.47)
    expect(caseWorkedDouble.includedInExcel).toBe(true)

    // d) No trabajó pero sí se paga -> SIEMPRE sencillo (1x) y SIN antigüedad
    const caseNotWorkedNoTenure = computeHolidayConfigPreview({
      salaryScaleAmount: 5500,
      tenureBaseAmount: 1000,
      dayHoursList: dayHours,
      config: {
        worked: false,
        payIfNotWorked: true,
        paymentMultiplier: 1,
        payTenure: true, // regla de negocio: se ignora porque no trabajó
        tenureMultiplier: 2,
      },
    })
    expect(caseNotWorkedNoTenure.payableHours).toBe(12)
    expect(caseNotWorkedNoTenure.tenureHours).toBe(0)
    expect(caseNotWorkedNoTenure.scaleSalaryPayment).toBe(346.27)
    expect(caseNotWorkedNoTenure.tenurePayment).toBe(0)
    expect(caseNotWorkedNoTenure.totalPayment).toBe(346.27)

    // e) Feriado en día no laborable (0h) -> excluido del Excel aunque se marque trabajado
    const caseNonWorkingDay = computeHolidayConfigPreview({
      salaryScaleAmount: 5500,
      tenureBaseAmount: 1000,
      dayHoursList: [{ dayWeight: 0, dailyHours: 0 }],
      config: {
        worked: true,
        payIfNotWorked: true,
        paymentMultiplier: 2,
        payTenure: true,
        tenureMultiplier: 2,
      },
    })
    expect(caseNonWorkingDay.totalPayment).toBe(0)
    expect(caseNonWorkingDay.includedInExcel).toBe(false)

    // f) Horas reales trabajadas: 8 h -> 16 h pagadas; 6 h -> 12 h pagadas (salario escala y antigüedad ÷ 190.6)
    const caseWorked8h = computeHolidayConfigPreview({
      salaryScaleAmount: 5500,
      tenureBaseAmount: 1000,
      dayHoursList: [{ dayWeight: 1, dailyHours: 8 }],
      config: {
        worked: true,
        payIfNotWorked: false,
        paymentMultiplier: 2,
        payTenure: true,
        tenureMultiplier: 2,
      },
    })
    expect(caseWorked8h.hourlyRate).toBe(Number((5500 / 190.6).toFixed(6)))
    expect(caseWorked8h.tenureHourlyRate).toBe(Number((1000 / 190.6).toFixed(6)))
    expect(caseWorked8h.payableHours).toBe(16)
    expect(caseWorked8h.tenureHours).toBe(16)
    expect(caseWorked8h.scaleSalaryPayment).toBe(Number((caseWorked8h.hourlyRate * 16).toFixed(2)))
    expect(caseWorked8h.tenurePayment).toBe(Number((caseWorked8h.tenureHourlyRate * 16).toFixed(2)))

    const caseWorked6h = computeHolidayConfigPreview({
      salaryScaleAmount: 5500,
      tenureBaseAmount: 1000,
      dayHoursList: [{ dayWeight: 0.75, dailyHours: 6 }],
      config: {
        worked: true,
        payIfNotWorked: false,
        paymentMultiplier: 2,
        payTenure: true,
        tenureMultiplier: 2,
      },
    })
    expect(caseWorked6h.payableHours).toBe(12)
    expect(caseWorked6h.tenureHours).toBe(12)
    expect(caseWorked6h.scaleSalaryPayment).toBe(Number((caseWorked6h.hourlyRate * 12).toFixed(2)))
    expect(caseWorked6h.tenurePayment).toBe(Number((caseWorked6h.tenureHourlyRate * 12).toFixed(2)))
  })

  it("excluye del Excel de feriados al trabajador no trabajado y no pagado e incluye el nombre de la prenómina", async () => {
    const fileName = buildPrenominaFileName("Empresa Prueba", 2026, 11, "Pago Feriados Noviembre")
    expect(fileName).toBe("Prenomina_Empresa_Prueba_Pago_Feriados_Noviembre_Noviembre_2026.xlsx")

    const makeEntry = (overrides: Partial<PrenominaWorkerEntry>): PrenominaWorkerEntry =>
      normalizeWorkerEntry({
        id: "e-default",
        period_id: "p-hol",
        organization_entity_id: "ent1",
        worker_id: "w1",
        worker_name_snapshot: "Trabajador Pagado",
        identification_snapshot: "90010112345",
        area_name_snapshot: "Operaciones",
        job_name_snapshot: "Técnico",
        position_name_snapshot: "Técnico A",
        salary_group_id: null,
        salary_group_sequence: 3,
        salary_scale_id: null,
        salary_scale_amount: 5500,
        salary_currency: "CUP",
        workday_hours: 8,
        worked_days: 1.5,
        worked_hours: 12,
        hourly_scale_rate: 28.856243,
        scale_salary_payment: 346.27,
        employment_start_date_snapshot: "2026-11-01",
        tenure_base_amount: 1000,
        tenure_hourly_rate: 5.24659,
        tenure_payment: 0,
        total_payment: 346.27,
        holiday_worked: false,
        holiday_pay_if_not_worked: true,
        holiday_payment_multiplier: 1,
        holiday_pay_tenure: false,
        holiday_tenure_multiplier: 1,
        ...overrides,
      } as any)

    const paidEntry = makeEntry({ id: "e-paid", worker_name_snapshot: "Ana Pagada" })
    const unpaidEntry = makeEntry({
      id: "e-unpaid",
      worker_id: "w2",
      worker_name_snapshot: "Luis No Pagado",
      worked_days: 0,
      worked_hours: 0,
      scale_salary_payment: 0,
      tenure_payment: 0,
      total_payment: 0,
      holiday_worked: false,
      holiday_pay_if_not_worked: false,
    })

    const holidayRowsPaid: PrenominaHolidayEntry[] = [
      {
        id: "he-1",
        period_id: "p-hol",
        worker_entry_id: "e-paid",
        organization_entity_id: "ent1",
        holiday_id: "h-nov-27",
        holiday_date: "2026-11-27",
        holiday_name_snapshot: "Feriado Viernes",
        worked: false,
        pay_if_not_worked: true,
        payment_multiplier: 1,
        pay_tenure: false,
        tenure_multiplier: 1,
        day_weight: 1,
        daily_hours: 8,
        payable_days: 1,
        payable_hours: 8,
        scale_salary_payment: 230.85,
        tenure_hours: 0,
        tenure_payment: 0,
        total_payment: 230.85,
      },
    ]

    const holidayRowsUnpaid: PrenominaHolidayEntry[] = [
      {
        id: "he-2",
        period_id: "p-hol",
        worker_entry_id: "e-unpaid",
        organization_entity_id: "ent1",
        holiday_id: "h-nov-27",
        holiday_date: "2026-11-27",
        holiday_name_snapshot: "Feriado Viernes",
        worked: false,
        pay_if_not_worked: false,
        payment_multiplier: 1,
        pay_tenure: false,
        tenure_multiplier: 1,
        day_weight: 1,
        daily_hours: 8,
        payable_days: 0,
        payable_hours: 0,
        scale_salary_payment: 0,
        tenure_hours: 0,
        tenure_payment: 0,
        total_payment: 0,
      },
    ]

    expect(isWorkerIncludedInHolidayExcel(paidEntry, holidayRowsPaid)).toBe(true)
    expect(isWorkerIncludedInHolidayExcel(unpaidEntry, holidayRowsUnpaid)).toBe(false)

    const blob = await buildPrenominaWorkbookBlob(
      [paidEntry, unpaidEntry],
      {},
      {
        entityName: "Empresa Prueba",
        year: 2026,
        month: 11,
        status: "BORRADOR",
        generatedAt: new Date("2026-11-29T12:00:00Z"),
        periodType: "HOLIDAY",
        periodName: "Pago Feriados Noviembre",
        holidaysByEntry: {
          "e-paid": holidayRowsPaid,
          "e-unpaid": holidayRowsUnpaid,
        },
      }
    )

    const ExcelMod = await import("exceljs")
    const ExcelJS = ExcelMod.default ?? ExcelMod
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await blob.arrayBuffer())
    const ws = wb.getWorksheet("Prenómina")
    expect(ws).toBeDefined()

    const rowValues: string[] = []
    ws?.eachRow((row) => {
      rowValues.push(row.values ? JSON.stringify(row.values) : "")
    })
    const fullText = rowValues.join("\n")
    expect(fullText).toContain("Ana Pagada")
    expect(fullText).not.toContain("Luis No Pagado")
    expect(fullText).toContain("Pago Feriados Noviembre")
  })

  it("mantiene paridad entre supabase/migrations y src/db/migrations para 20261203000003", () => {
    const supabaseSql = fs.readFileSync(
      path.resolve("supabase/migrations/20261203000003_annual_holidays_and_holiday_prenomina.sql"),
      "utf8"
    )
    const dbSql = fs.readFileSync(
      path.resolve("src/db/migrations/20261203000003_annual_holidays_and_holiday_prenomina.sql"),
      "utf8"
    )
    expect(supabaseSql).toBe(dbSql)
    expect(supabaseSql).toContain("entity_annual_holidays")
    expect(supabaseSql).toContain("prenomina_holiday_entries")
    expect(supabaseSql).toContain("prenomina_save_holiday_entries")
  })

  it("omite las 14 columnas eliminadas en la exportación Excel de ambas prenóminas (Ordinaria y Días feriados)", async () => {
    const removedColumns = [
      "Identificación",
      "Área",
      "Cargo",
      "Puesto",
      "Grupo Escala",
      "Fecha de Incorporación",
      "Antigüedad",
      "Tramo de Antigüedad",
      "Importe Base Antigüedad",
      "Tarifa Antigüedad/Hora",
      "Nocturnidad 19–23",
      "Nocturnidad 23–07",
      "Días Trabajados",
      "Categoría académica",
    ]

    const sampleEntry = normalizeWorkerEntry({
      id: "e-excel-1",
      period_id: "p-excel-1",
      organization_entity_id: "ent1",
      worker_id: "w1",
      worker_name_snapshot: "María Ejemplo",
      identification_snapshot: "90010112345",
      area_name_snapshot: "Operaciones",
      job_name_snapshot: "Especialista",
      position_name_snapshot: "Especialista A",
      salary_group_id: null,
      salary_group_sequence: 4,
      salary_scale_id: null,
      salary_scale_amount: 5500,
      salary_currency: "CUP",
      workday_hours: 8,
      worked_days: 20,
      worked_hours: 160,
      hourly_scale_rate: 28.856243,
      scale_salary_payment: 4617,
      employment_start_date_snapshot: "2020-01-10",
      tenure_years: 6,
      tenure_months: 10,
      tenure_band_label: "5 a 10 años",
      tenure_base_amount: 1000,
      tenure_hourly_rate: 5.24659,
      tenure_payment: 839.45,
      total_night_payment: 120,
      cla_total_payment: 50,
      academic_category: "MAESTRIA",
      academic_payment: 200,
      total_payment: 5826.45,
      holiday_worked: true,
      holiday_pay_if_not_worked: false,
      holiday_payment_multiplier: 2,
      holiday_pay_tenure: true,
      holiday_tenure_multiplier: 2,
    } as any)

    const ExcelMod = await import("exceljs")
    const ExcelJS = ExcelMod.default ?? ExcelMod

    // 1) Prenómina ordinaria
    const regularBlob = await buildPrenominaWorkbookBlob([sampleEntry], {}, {
      entityName: "Empresa Prueba",
      year: 2026,
      month: 11,
      status: "BORRADOR",
      generatedAt: new Date("2026-11-29T12:00:00Z"),
      periodType: "REGULAR",
    })
    const regWb = new ExcelJS.Workbook()
    await regWb.xlsx.load(await regularBlob.arrayBuffer())
    const regWs = regWb.getWorksheet("Prenómina")
    expect(regWs).toBeDefined()

    const regHeaderRow = regWs?.getRow(8).values as unknown[]
    const regHeaders = regHeaderRow.slice(1).map((v) => String(v))
    expect(regHeaders).toEqual([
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
    ])
    for (const col of removedColumns) {
      expect(regHeaders).not.toContain(col)
    }

    const regTotalRow = regWs?.getRow(10)
    expect(regTotalRow?.getCell(2).value).toBe("TOTAL GENERAL")
    expect(regTotalRow?.getCell(6).value).toBe(4617)
    expect(regTotalRow?.getCell(7).value).toBe(839.45)
    expect(regTotalRow?.getCell(8).value).toBe(120)
    expect(regTotalRow?.getCell(9).value).toBe(50)
    expect(regTotalRow?.getCell(10).value).toBe(200)
    expect(regTotalRow?.getCell(11).value).toBe(5826.45)

    // 2) Prenómina de días feriados
    const holidayBlob = await buildPrenominaWorkbookBlob([sampleEntry], {}, {
      entityName: "Empresa Prueba",
      year: 2026,
      month: 11,
      status: "BORRADOR",
      generatedAt: new Date("2026-11-29T12:00:00Z"),
      periodType: "HOLIDAY",
      periodName: "Feriados Nov",
      holidaysByEntry: {
        "e-excel-1": [
          {
            id: "he-x",
            period_id: "p-excel-1",
            worker_entry_id: "e-excel-1",
            organization_entity_id: "ent1",
            holiday_id: "h-nov-27",
            holiday_date: "2026-11-27",
            holiday_name_snapshot: "Feriado Viernes",
            worked: true,
            pay_if_not_worked: false,
            payment_multiplier: 2,
            pay_tenure: true,
            tenure_multiplier: 2,
            day_weight: 1,
            daily_hours: 8,
            payable_days: 2,
            payable_hours: 16,
            scale_salary_payment: 461.7,
            tenure_hours: 16,
            tenure_payment: 83.95,
            total_payment: 545.65,
          },
        ],
      },
    })
    const holWb = new ExcelJS.Workbook()
    await holWb.xlsx.load(await holidayBlob.arrayBuffer())
    const holWs = holWb.getWorksheet("Prenómina")
    expect(holWs).toBeDefined()

    const holHeaderRow = holWs?.getRow(9).values as unknown[]
    const holHeaders = holHeaderRow.slice(1).map((v) => String(v))
    expect(holHeaders).toEqual([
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
    ])
    for (const col of removedColumns) {
      expect(holHeaders).not.toContain(col)
    }

    const holTotalRow = holWs?.getRow(11)
    expect(holTotalRow?.getCell(2).value).toBe("TOTAL GENERAL")
    expect(holTotalRow?.getCell(9).value).toBe(160)
    expect(holTotalRow?.getCell(10).value).toBe(4617)
    expect(holTotalRow?.getCell(11).value).toBe(839.45)
    expect(holTotalRow?.getCell(12).value).toBe(5826.45)
  })
})

describe("Punto 4.3 — Prenómina ordinaria excluye feriados y avisa si falta prenómina de feriados", () => {
  it("calcula Mayo 2026 (3,812.00 CUP, lun-vie 8h, 1ro de mayo feriado): 20 d, 160 h, 3,200 / 3,360 / 3,520 CUP", () => {
    const monFriWeights = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 0, 7: 0 }

    // Mayo 2026 sin feriados: 21 días lun-vie
    const withoutHolidays = computeMaxWorkedDaysInPeriod({
      year: 2026,
      month: 5,
      weekdayWeights: monFriWeights,
    })
    expect(withoutHolidays).toBe(21)

    // Con 2026-05-01 excluido en ordinaria: 20 días -> 160 h -> 3,200.00 CUP
    const ordinaryDays = computeMaxWorkedDaysInPeriod({
      year: 2026,
      month: 5,
      holidayDates: ["2026-05-01"],
      weekdayWeights: monFriWeights,
    })
    expect(ordinaryDays).toBe(20)

    const ordinary = computeEntryPreview(3812, 0, 8, ordinaryDays, [])
    expect(ordinary.hourlyRate).toBe(20)
    expect(ordinary.workedHours).toBe(160)
    expect(ordinary.scaleSalaryPayment).toBe(3200)
    expect(ordinary.totalPayment).toBe(3200)

    // Feriado no trabajado y pagado normal (1x): +160.00 -> 3,360.00 CUP
    const holidayNotWorkedPaid = computeHolidayConfigPreview({
      salaryScaleAmount: 3812,
      tenureBaseAmount: 0,
      dayHoursList: [{ dayWeight: 1, dailyHours: 8 }],
      config: {
        worked: false,
        payIfNotWorked: true,
        paymentMultiplier: 1,
        payTenure: false,
        tenureMultiplier: 1,
      },
    })
    expect(holidayNotWorkedPaid.totalPayment).toBe(160)
    expect(Number((ordinary.totalPayment + holidayNotWorkedPaid.totalPayment).toFixed(2))).toBe(3360)

    // Feriado trabajado (2x): +320.00 -> 3,520.00 CUP
    const holidayWorked = computeHolidayConfigPreview({
      salaryScaleAmount: 3812,
      tenureBaseAmount: 0,
      dayHoursList: [{ dayWeight: 1, dailyHours: 8 }],
      config: {
        worked: true,
        payIfNotWorked: false,
        paymentMultiplier: 2,
        payTenure: false,
        tenureMultiplier: 2,
      },
    })
    expect(holidayWorked.totalPayment).toBe(320)
    expect(Number((ordinary.totalPayment + holidayWorked.totalPayment).toFixed(2))).toBe(3520)
  })

  it("cuenta feriados descubiertos y formatea aviso no bloqueante de prenómina de feriados", () => {
    const mayHolidays: EntityAnnualHoliday[] = [
      {
        id: "h-may-1",
        company_client_id: "c1",
        organization_entity_id: "e1",
        holiday_date: "2026-05-01",
        holiday_year: 2026,
        name: "Día de los Trabajadores",
        notes: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "h-may-2",
        company_client_id: "c1",
        organization_entity_id: "e1",
        holiday_date: "2026-05-15",
        holiday_year: 2026,
        name: "Feriado adicional",
        notes: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ]

    expect(
      countUncoveredHolidaysInMonth({
        holidays: mayHolidays,
        periods: [{ period_type: "REGULAR", period_year: 2026, period_month: 5, holiday_ids: null }],
        year: 2026,
        month: 5,
      })
    ).toBe(2)

    expect(formatMissingHolidayPrenominaWarning(2)).toBe(
      "Este mes tiene 2 feriado(s) que no se pagan aquí. Crea la prenómina de feriados"
    )

    // Si existe prenómina de feriados que cubre solo h-may-1, queda 1 descubierto
    expect(
      countUncoveredHolidaysInMonth({
        holidays: mayHolidays,
        periods: [
          { period_type: "REGULAR", period_year: 2026, period_month: 5, holiday_ids: null },
          { period_type: "HOLIDAY", period_year: 2026, period_month: 5, holiday_ids: ["h-may-1"] },
        ],
        year: 2026,
        month: 5,
      })
    ).toBe(1)

    // Si cubre todos (holiday_ids null o ambos IDs), pasa a 0
    expect(
      countUncoveredHolidaysInMonth({
        holidays: mayHolidays,
        periods: [
          { period_type: "HOLIDAY", period_year: 2026, period_month: 5, holiday_ids: null },
        ],
        year: 2026,
        month: 5,
      })
    ).toBe(0)
    expect(formatMissingHolidayPrenominaWarning(0)).toBeNull()
  })

  it("mantiene paridad de la migración 20261223000001 y excluye feriados en UPDATE, INSERT y upsert_inputs", () => {
    const supabaseSql = fs.readFileSync(
      path.resolve("supabase/migrations/20261223000001_regular_prenomina_exclude_holidays.sql"),
      "utf8"
    )
    const dbSql = fs.readFileSync(
      path.resolve("src/db/migrations/20261223000001_regular_prenomina_exclude_holidays.sql"),
      "utf8"
    )
    expect(supabaseSql).toBe(dbSql)

    // 4 exclusiones en prenomina_refresh_workers (UPDATE win + UPDATE ab + INSERT win + INSERT ab)
    // + 1 exclusión en prenomina_upsert_inputs = 5 exclusiones por fecha g.d::date
    const holidayRefs = supabaseSql.match(/h\.holiday_date = g\.d::date/g) || []
    expect(holidayRefs.length).toBe(5)
    expect(supabaseSql).toContain("WHERE status = 'BORRADOR'")
    expect(supabaseSql).toContain("COALESCE(period_type, 'REGULAR') = 'REGULAR'")

    const dialogSrc = fs.readFileSync(
      path.resolve("src/modules/payroll-preparation/presentation/components/WorkerPrenominaDialog.tsx"),
      "utf8"
    )
    expect(dialogSrc).toContain("holidayDates")

    const pageSrc = fs.readFileSync(
      path.resolve("src/modules/payroll-preparation/presentation/pages/EntityPrenomina.tsx"),
      "utf8"
    )
    expect(pageSrc).toContain("formatMissingHolidayPrenominaWarning")
    expect(pageSrc).toContain("holidayDates={holidayDatesInPeriodMonth}")
  })
})

