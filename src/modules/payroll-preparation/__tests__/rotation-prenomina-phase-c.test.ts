import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  PRENOMINA_TYPE_LABELS,
  computeNightPreview,
  computeRotationEntryPreview,
  computeRotationNightsFromShifts,
  computeWeightedScaleSalary,
  formatMissingRotationPrenominaWarning,
  splitRotationShiftSegments,
  validateRotationOverrides,
} from "../domain/rules"
import { normalizePrenominaPeriod, normalizeRotationSeat, normalizeWorkerEntry } from "../domain/normalization"
import type { PrenominaPeriod, PrenominaRotationSeat, PrenominaWorkerEntry } from "../domain/entities"

const readSql = (relativePath: string) =>
  readFileSync(resolve(process.cwd(), relativePath), "utf8")

describe("Fase C — Prenómina de turnos rotativos (cálculos puros)", () => {
  const BASE_SCALE = 4500

  it("P1: etiqueta del tipo ROTATION, normalización y valor_hora = round(4500/190.6, 6)", () => {
    expect(PRENOMINA_TYPE_LABELS.ROTATION).toBe("Turnos rotativos")
    const normalized = normalizePrenominaPeriod({
      id: "p1",
      organization_entity_id: "e1",
      period_year: 2027,
      period_month: 1,
      period_type: "ROTATION",
      name: "Prenómina de turnos rotativos",
      holiday_ids: null,
      status: "BORRADOR",
      created_at: "2027-01-01T00:00:00Z",
      closed_at: null,
    } as PrenominaPeriod)
    expect(normalized.period_type).toBe("ROTATION")

    const preview = computeRotationEntryPreview({
      salaryScaleAmount: BASE_SCALE,
      tenureBaseAmount: 0,
      academicMonthlyAmount: 0,
      theoreticalHours: 175,
      theoreticalHolidayHours: 0,
      realHours: 175,
      realHolidayHours: 0,
    })
    expect(preview.hourlyRate).toBe(23.609654)
  })

  it("P2: 4/4 plazas sin exceso (175, 192, 192, 185)", () => {
    const cases = [
      { th: 175, expected: 4131.69 },
      { th: 192, expected: 4533.05 },
      { th: 192, expected: 4533.05 },
      { th: 185, expected: 4367.79 },
    ]
    for (const c of cases) {
      const r = computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: c.th,
        theoreticalHolidayHours: 0,
        realHours: c.th,
        realHolidayHours: 0,
      })
      expect(r.excessHours).toBe(0)
      expect(r.excessPayment).toBe(0)
      expect(r.scaleSalaryPayment).toBe(c.expected)
      expect(r.totalPayment).toBe(c.expected)
    }
  })

  it("P3: 3/4 plazas con exceso al 25%", () => {
    const cases = [
      { th: 175, rh: 247, normPay: 4131.69, excPay: 2124.87, total: 6256.56 },
      { th: 192, rh: 257, normPay: 4533.05, excPay: 1918.28, total: 6451.33 },
      { th: 192, rh: 240, normPay: 4533.05, excPay: 1416.58, total: 5949.63 },
    ]
    for (const c of cases) {
      const r = computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: c.th,
        theoreticalHolidayHours: 0,
        realHours: c.rh,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      })
      expect(r.scaleSalaryPayment).toBe(c.normPay)
      expect(r.excessPayment).toBe(c.excPay)
      expect(r.totalPayment).toBe(c.total)
    }
  })

  it("P4: exceso con override al 50%", () => {
    const r = computeRotationEntryPreview({
      salaryScaleAmount: BASE_SCALE,
      tenureBaseAmount: 0,
      academicMonthlyAmount: 0,
      theoreticalHours: 175,
      theoreticalHolidayHours: 0,
      realHours: 247,
      realHolidayHours: 0,
      excessPercentDefault: 25,
      excessPercentOverride: 50,
    })
    expect(r.excessPercentApplied).toBe(50)
    expect(r.excessPayment).toBe(2549.84)
    expect(r.totalPayment).toBe(6681.53)
  })

  it("P5: 2/4 plazas con exceso al 25%", () => {
    const cases = [
      { th: 175, rh: 367, expected: 9798.01 },
      { th: 192, rh: 377, expected: 9992.78 },
    ]
    for (const c of cases) {
      const r = computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: c.th,
        theoreticalHolidayHours: 0,
        realHours: c.rh,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      })
      expect(r.totalPayment).toBe(c.expected)
    }
  })

  it("P7: vacaciones en 3/4 plazas (175/175, 192/305, 192/264)", () => {
    const cases = [
      { th: 175, rh: 175, expected: 4131.69 },
      { th: 192, rh: 305, expected: 7867.91 },
      { th: 192, rh: 264, expected: 6657.92 },
    ]
    for (const c of cases) {
      const r = computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: c.th,
        theoreticalHolidayHours: 0,
        realHours: c.rh,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      })
      expect(r.totalPayment).toBe(c.expected)
    }
  })

  it("P8: ingreso a mitad de mes (4/4 plazas)", () => {
    const cases = [
      { th: 103, rh: 103, expected: 2431.79 },
      { th: 192, rh: 216, expected: 5241.34 },
      { th: 192, rh: 216, expected: 5241.34 },
      { th: 185, rh: 209, expected: 5076.08 },
    ]
    for (const c of cases) {
      const r = computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: c.th,
        theoreticalHolidayHours: 0,
        realHours: c.rh,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      })
      expect(r.totalPayment).toBe(c.expected)
    }
  })

  it("P9: baja a mitad de mes (4/4 plazas)", () => {
    expect(
      computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: 175,
        theoreticalHolidayHours: 0,
        realHours: 223,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      }).totalPayment
    ).toBe(5548.27)
    expect(
      computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: 192,
        theoreticalHolidayHours: 0,
        realHours: 216,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      }).totalPayment
    ).toBe(5241.34)
    expect(
      computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: 89,
        theoreticalHolidayHours: 0,
        realHours: 89,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      }).totalPayment
    ).toBe(2101.26)
  })

  it("P10: feriado 1ro de enero (7h P1 / 17h P2) descontado en ambos lados", () => {
    const p1 = computeRotationEntryPreview({
      salaryScaleAmount: BASE_SCALE,
      tenureBaseAmount: 0,
      academicMonthlyAmount: 0,
      theoreticalHours: 175,
      theoreticalHolidayHours: 7,
      realHours: 247,
      realHolidayHours: 7,
      excessPercentDefault: 25,
    })
    const p2 = computeRotationEntryPreview({
      salaryScaleAmount: BASE_SCALE,
      tenureBaseAmount: 0,
      academicMonthlyAmount: 0,
      theoreticalHours: 192,
      theoreticalHolidayHours: 17,
      realHours: 257,
      realHolidayHours: 17,
      excessPercentDefault: 25,
    })
    const p3 = computeRotationEntryPreview({
      salaryScaleAmount: BASE_SCALE,
      tenureBaseAmount: 0,
      academicMonthlyAmount: 0,
      theoreticalHours: 192,
      theoreticalHolidayHours: 0,
      realHours: 240,
      realHolidayHours: 0,
      excessPercentDefault: 25,
    })
    expect(p1.excessHours).toBe(72)
    expect(p1.totalPayment).toBe(6091.29)
    expect(p2.excessHours).toBe(65)
    expect(p2.totalPayment).toBe(6049.97)
    expect(p3.excessHours).toBe(48)
    expect(p3.totalPayment).toBe(5949.63)
  })

  it("P11: turno 19:00–19:00 (3/4 plazas)", () => {
    expect(
      computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: 187,
        theoreticalHolidayHours: 0,
        realHours: 259,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      }).totalPayment
    ).toBe(6539.88)
    expect(
      computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: 192,
        theoreticalHolidayHours: 0,
        realHours: 245,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      }).totalPayment
    ).toBe(6097.19)
    expect(
      computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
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

  it("P12: turno 19:00–07:00 (3/4 plazas)", () => {
    // Plaza 1: 7h del 1ro (turno del 31/12) + 7x12h = 91h teóricas; 7h + 10x12h = 127h reales
    expect(
      computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: 91,
        theoreticalHolidayHours: 0,
        realHours: 127,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      }).totalPayment
    ).toBe(3210.91)
    expect(
      computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: 96,
        theoreticalHolidayHours: 0,
        realHours: 125,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      }).totalPayment
    ).toBe(3122.38)
    expect(
      computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: 96,
        theoreticalHolidayHours: 0,
        realHours: 120,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      }).totalPayment
    ).toBe(2974.82)
  })

  it("P13: nocturnidad automática de P3 (124.05 / 119.55 / 116.00, suma 359.60)", () => {
    // P1: 1 tramo 00:00–07:00 (8.05) + 10 turnos 07:00–07:00 (116.00) = 124.05
    const p1 = computeRotationNightsFromShifts([
      { start_at: "2027-01-01T00:00:00-05:00", end_at: "2027-01-01T07:00:00-05:00" },
      ...Array.from({ length: 10 }, (_, i) => ({
        start_at: `2027-01-${String(i + 2).padStart(2, "0")}T07:00:00-05:00`,
        end_at: `2027-01-${String(i + 3).padStart(2, "0")}T07:00:00-05:00`,
      })),
    ])
    const p1Total = Math.round(p1.reduce((a, n) => a + n.preview.totalPayment, 0) * 100) / 100
    expect(p1Total).toBe(124.05)

    // P2: 10 turnos 07:00–07:00 (116.00) + 1 tramo 07:00–00:00 (3.55) = 119.55
    const p2 = computeRotationNightsFromShifts([
      ...Array.from({ length: 10 }, (_, i) => ({
        start_at: `2027-01-${String(i + 1).padStart(2, "0")}T07:00:00-05:00`,
        end_at: `2027-01-${String(i + 2).padStart(2, "0")}T07:00:00-05:00`,
      })),
      { start_at: "2027-01-31T07:00:00-05:00", end_at: "2027-02-01T00:00:00-05:00" },
    ])
    const p2Total = Math.round(p2.reduce((a, n) => a + n.preview.totalPayment, 0) * 100) / 100
    expect(p2Total).toBe(119.55)

    // P3: 10 turnos 07:00–07:00 = 116.00
    const p3 = computeNightPreview("07:00", "07:00", 10)
    expect(p3.totalPayment).toBe(116.0)

    expect(Math.round((p1Total + p2Total + p3.totalPayment) * 100) / 100).toBe(359.6)
  })

  it("P13b: divide turnos mayores de 24h en días de transición (07:00 -> 08:00 del día siguiente)", () => {
    const segs = splitRotationShiftSegments(
      "2027-01-15T07:00:00-05:00",
      "2027-01-16T08:00:00-05:00"
    )
    expect(segs).toEqual([
      { start: "07:00", end: "07:00" },
      { start: "07:00", end: "08:00" },
    ])
  })

  it("P15/P17/P24: ponderación salarial intrames, validación de overrides y aviso de falta de período", () => {
    // Cambio de salario dentro del mes (15 días a 4000, 16 días a 4500)
    expect(
      computeWeightedScaleSalary([
        { days: 15, amount: 4000 },
        { days: 16, amount: 4500 },
      ])
    ).toBe(4258.06)

    // Validación de overrides negativos
    expect(
      validateRotationOverrides({ excessPercentOverride: -1, realNetHoursOverride: null })
    ).toBe("El porcentaje de exceso no puede ser negativo")
    expect(
      validateRotationOverrides({ excessPercentOverride: null, realNetHoursOverride: -5 })
    ).toBe("Las horas reales no pueden ser negativas")
    expect(
      validateRotationOverrides({ excessPercentOverride: 0, realNetHoursOverride: 0 })
    ).toBeNull()

    // Aviso no bloqueante cuando hay puestos rotativos sin período ROTATION
    expect(formatMissingRotationPrenominaWarning(true, false)).toContain("turnos rotativos")
    expect(formatMissingRotationPrenominaWarning(true, true)).toBeNull()
    expect(formatMissingRotationPrenominaWarning(false, false)).toBeNull()
  })

  it("P20: antigüedad (200) y categoría académica (440) solo sobre horas normales (175h)", () => {
    const r = computeRotationEntryPreview({
      salaryScaleAmount: BASE_SCALE,
      tenureBaseAmount: 200,
      academicMonthlyAmount: 440,
      theoreticalHours: 175,
      theoreticalHolidayHours: 0,
      realHours: 247,
      realHolidayHours: 0,
      excessPercentDefault: 25,
    })
    expect(r.tenurePayment).toBe(183.63)
    expect(r.academicPayment).toBe(403.99)
    expect(r.totalPayment).toBe(6844.18)
  })

  it("P22: tabla del Punto 3 (1298.53 / 2266.53 / 5241.34 / 4533.05 / 4367.79)", () => {
    const rows = [
      { th: 55, rh: 55, expected: 1298.53 },
      { th: 96, rh: 96, expected: 2266.53 },
      { th: 192, rh: 216, expected: 5241.34 },
      { th: 192, rh: 192, expected: 4533.05 },
      { th: 185, rh: 185, expected: 4367.79 },
    ]
    for (const row of rows) {
      const r = computeRotationEntryPreview({
        salaryScaleAmount: BASE_SCALE,
        tenureBaseAmount: 0,
        academicMonthlyAmount: 0,
        theoreticalHours: row.th,
        theoreticalHolidayHours: 0,
        realHours: row.rh,
        realHolidayHours: 0,
        excessPercentDefault: 25,
      })
      expect(r.totalPayment).toBe(row.expected)
    }
  })

  it("P23: ajuste manual de horas reales netas (override = 200 sobre 175 teóricas)", () => {
    const r = computeRotationEntryPreview({
      salaryScaleAmount: BASE_SCALE,
      tenureBaseAmount: 0,
      academicMonthlyAmount: 0,
      theoreticalHours: 175,
      theoreticalHolidayHours: 0,
      realHours: 175,
      realHolidayHours: 0,
      realNetHoursOverride: 200,
      excessPercentDefault: 25,
    })
    expect(r.excessHours).toBe(25)
    expect(r.totalPayment).toBe(4869.49)
  })

  it("Normalización de campos rotativos y filas de plazas vacantes", () => {
    const entry = normalizeWorkerEntry({
      id: "e1",
      period_id: "p1",
      organization_entity_id: "org1",
      worker_id: "w1",
      worker_name_snapshot: "Ana",
      plaza_number_snapshot: 2,
      theoretical_shifts: 8,
      theoretical_hours: 192,
      theoretical_holiday_hours: 17,
      real_hours: 257,
      real_holiday_hours: 17,
      net_theoretical_hours: 175,
      net_real_hours: 240,
      normal_hours: 175,
      excess_hours: 65,
      excess_percent_default: 25,
      excess_percent_override: 50,
      excess_percent_applied: 50,
      excess_payment: 2301.94,
      night_manual_override: true,
    } as PrenominaWorkerEntry)
    expect(entry.plaza_number_snapshot).toBe(2)
    expect(entry.excess_percent_override).toBe(50)
    expect(entry.night_manual_override).toBe(true)

    const seat = normalizeRotationSeat({
      id: "s1",
      period_id: "p1",
      organization_entity_id: "org1",
      position_id: "pos1",
      position_name_snapshot: "Guardia",
      plaza_number: 4,
      worker_entry_id: null,
      assignment_id: null,
      worker_id: null,
      worker_name_snapshot: null,
      is_vacant: true,
      theoretical_shifts: 7,
      theoretical_hours: 168,
      theoretical_holiday_hours: 0,
      real_hours: 0,
      real_holiday_hours: 0,
      net_theoretical_hours: 168,
      net_real_hours: 0,
      excess_hours: 0,
      difference_hours: -168,
    } as PrenominaRotationSeat)
    expect(seat.is_vacant).toBe(true)
    expect(seat.difference_hours).toBe(-168)
  })
})

describe("Fase C — Contrato SQL y paridad de migración 20261226000001", () => {
  const migrationPath = "supabase/migrations/20261226000001_rotation_prenomina.sql"
  const migrationCopyPath = "src/db/migrations/20261226000001_rotation_prenomina.sql"
  const rollbackPath = "supabase/migrations/20261226000001_rotation_prenomina.rollback.sql"
  const rollbackCopyPath = "src/db/migrations/20261226000001_rotation_prenomina.rollback.sql"

  it("mantiene paridad exacta entre supabase/migrations y src/db/migrations", () => {
    expect(readSql(migrationPath)).toBe(readSql(migrationCopyPath))
    expect(readSql(rollbackPath)).toBe(readSql(rollbackCopyPath))
  })

  it("envuelve migración y rollback en BEGIN / COMMIT", () => {
    const sql = readSql(migrationPath)
    const rb = readSql(rollbackPath)
    expect(sql).toMatch(/^BEGIN;/m)
    expect(sql.trim().endsWith("COMMIT;")).toBe(true)
    expect(rb).toMatch(/^BEGIN;/m)
    expect(rb.trim().endsWith("COMMIT;")).toBe(true)
  })

  it("cumple requisitos clave C1–C9 y mantiene el interruptor apagado", () => {
    const sql = readSql(migrationPath)
    expect(sql).toContain("CHECK (period_type IN ('REGULAR', 'HOLIDAY', 'ROTATION'))")
    expect(sql).toContain("prenomina_periods_rotation_unique")
    expect(sql).toContain("is_rotativo_schedule_enabled()")
    expect(sql).toContain("compute_position_month_hours")
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.prenomina_rotation_seats")
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY")
    expect(sql).toContain("REVOKE ALL ON TABLE public.prenomina_rotation_seats FROM PUBLIC, anon, authenticated;")
    expect(sql).toContain("prenomina_save_rotation_overrides")
    expect(sql).toContain("prenomina_reset_rotation_nights")
    expect(sql).toContain("trg_position_shifts_refresh_prenomina")
    expect(sql).toContain("app.in_rotation_recalc")
    expect(sql).toContain("app.in_rotation_ensure_horizon")
    expect(sql).toContain("prenomina_rotation_ensure_horizon")
    expect(sql).toContain("La prenómina está cerrada y no puede actualizarse")
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.prenomina_refresh_workers_internal(uuid) FROM PUBLIC, anon, authenticated;")
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.prenomina_sync_rotation_nights(uuid) FROM PUBLIC, anon, authenticated;")
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.prenomina_rotation_weighted_scale_salary(")
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.refresh_draft_rotation_prenominas_for_position(")
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.trg_refresh_draft_rotation_on_manual_shift() FROM PUBLIC, anon, authenticated;")
    // Corrección 1: firma y comportamiento exactos de Fase B en recalculate_position_shifts_from
    expect(sql).toContain("p_position_id uuid,\n  p_from_date date DEFAULT NULL,\n  p_actor_reason text DEFAULT NULL,\n  p_min_end date DEFAULT NULL")
    expect(sql).toContain("pg_advisory_xact_lock(hashtextextended('position_shifts:' || p_position_id::text, 0))")
    expect(sql).toContain("MIN(rv.effective_from)")
    expect(sql).toContain("MIN(wpa.first_shift_date)")
    // Corrección 2: rama REGULAR/HOLIDAY conserva reglas previas (backfill, vacaciones por worker_id, calc.proposed_days)
    const regBranch = sql.split("-- Ramas REGULAR y HOLIDAY")[1].split("REVOKE ALL ON FUNCTION public.prenomina_refresh_workers_internal")[0]
    expect(regBranch).toContain("-- Enlazar filas sin assignment_id")
    expect(regBranch).not.toContain("vv.assignment_id")
    expect(regBranch.match(/COALESCE\((p|p0|vp)\.schedule_mode, 'REGULAR'\) <> 'ROTATIVO'/g)?.length).toBe(5)
    expect(regBranch.match(/prenomina_prorated_scale_salary\([\s\S]*?\)/g)?.every((c) => c.includes("calc.proposed_days"))).toBe(true)
    // Corrección 3: trigger de feriados mantiene chequeo can_manage_prenomina para REGULAR/HOLIDAY
    const holTrig = sql.split("CREATE OR REPLACE FUNCTION public.entity_annual_holidays_refresh_drafts()")[1].split("REVOKE ALL ON FUNCTION public.entity_annual_holidays_refresh_drafts()")[0]
    expect(holTrig).toContain("public.can_manage_prenomina(v_entity_id)")
    expect(holTrig).toContain("= 'ROTATION'")
    // Corrección 6: sin comentarios de borrador
    expect(sql).not.toContain("Mejor:")
    expect(sql).not.toContain("Actually:")
  })

  it("el rollback restaura todas las funciones modificadas antes de eliminar helpers internos", () => {
    const rb = readSql(rollbackPath)
    for (const fn of [
      "prenomina_recalc_entry",
      "prenomina_refresh_workers",
      "prenomina_create_period",
      "prenomina_upsert_inputs",
      "prenomina_save_night",
      "prenomina_delete_night",
      "prenomina_close_period",
      "prenomina_reopen_period",
      "prenomina_delete_period",
      "handle_worker_prenomina_auto_refresh",
      "entity_annual_holidays_refresh_drafts",
      "recalculate_position_shifts_from",
    ]) {
      expect(rb).toContain(`CREATE OR REPLACE FUNCTION public.${fn}(`)
    }
    expect(rb).toContain("p_position_id uuid,\n  p_from_date date DEFAULT NULL,\n  p_actor_reason text DEFAULT NULL,\n  p_min_end date DEFAULT NULL")
    expect(rb).toContain("pg_advisory_xact_lock(hashtextextended('position_shifts:' || p_position_id::text, 0))")
    const restoredPart = rb.split("-- 4. Eliminar funciones nuevas")[0]
    expect(restoredPart).not.toContain("prenomina_refresh_workers_internal")
    expect(restoredPart).not.toContain("prenomina_sync_rotation_nights")
    expect(restoredPart).not.toContain("prenomina_rotation_seats")
    expect(rb).toContain("DROP TABLE IF EXISTS public.prenomina_rotation_seats;")
    expect(rb).not.toContain("DELETE FROM public.prenomina_periods WHERE period_type = 'ROTATION';")
    expect(rb).toContain("RAISE EXCEPTION 'No se puede revertir 20261226000001 porque existen períodos de prenómina de tipo ROTATION")
    expect(rb).toContain("CHECK (period_type IN ('REGULAR', 'HOLIDAY'));")
  })
})
