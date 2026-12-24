import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { ROTATIVO_SCHEDULE_ENABLED } from "../domain/rules"
import {
  addDaysIso,
  computePositionMonthHours,
  simulatePositionRotation,
  type RotationAssignmentSpec,
  type RotationVersionSpec,
} from "../domain/rotation-calendar.rules"

function mkWorkers(count: number, firstShiftTime: string | null = null): RotationAssignmentSpec[] {
  return Array.from({ length: count }, (_, idx) => {
    const plaza = idx + 1
    return {
      id: `asg-${plaza}`,
      worker_id: `w-${plaza}`,
      worker_name: `Trabajador ${plaza}`,
      plaza_number: plaza,
      first_shift_date: addDaysIso("2026-12-30", plaza), // 31/12, 01/01, 02/01, 03/01
      first_shift_time: firstShiftTime,
      end_date: null,
    }
  })
}

function mkVersion(start = "07:00", end = "07:00", qty = 4): RotationVersionSpec[] {
  return [
    {
      effective_from: "2026-12-31",
      effective_to: null,
      authorized_quantity: qty,
      shift_start_time: start,
      shift_end_time: end,
      initial_plaza: 1,
    },
  ]
}

function janDayWorkers(shifts: ReturnType<typeof simulatePositionRotation>["shifts"]): (number | null)[] {
  const byDate = new Map(shifts.map((s) => [s.shift_date, s.plaza_number]))
  return Array.from({ length: 31 }, (_, i) => {
    const d = `2027-01-${String(i + 1).padStart(2, "0")}`
    return byDate.get(d) ?? null
  })
}

describe("Fase B — Calendarios de turnos rotativos (P2, P3, P5, P6, P7, P8, P9, P11, P12, P14, P18, P19)", () => {
  it("mantiene el interruptor ROTATIVO_SCHEDULE_ENABLED en false", () => {
    expect(ROTATIVO_SCHEDULE_ENABLED).toBe(false)
  })

  it("P2: 4/4 plazas 07:00–07:00 en enero 2027", () => {
    const versions = mkVersion("07:00", "07:00", 4)
    const assignments = mkWorkers(4)
    const sim = simulatePositionRotation({
      versions,
      assignments,
      from: "2026-12-31",
      to: "2027-02-28",
    })
    const jan = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2027, month: 1 })
    expect(jan.map((p) => p.horas_teoricas)).toEqual([175, 192, 192, 185])
    expect(jan.map((p) => p.horas_reales)).toEqual([175, 192, 192, 185])
    expect(jan.map((p) => p.exceso)).toEqual([0, 0, 0, 0])
    expect(jan.reduce((acc, p) => acc + p.horas_reales, 0)).toBe(744)
  })

  it("P3: 3/4 plazas (sin trabajador 4) en enero y febrero 2027", () => {
    const versions = mkVersion("07:00", "07:00", 4)
    const assignments = mkWorkers(3)
    const sim = simulatePositionRotation({
      versions,
      assignments,
      from: "2026-12-31",
      to: "2027-02-28",
    })
    const dec = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2026, month: 12 })
    expect(dec[0].horas_teoricas).toBe(17)
    expect(dec[0].horas_reales).toBe(17)

    const jan = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2027, month: 1 })
    expect(jan.map((p) => p.horas_teoricas)).toEqual([175, 192, 192, 185])
    expect(jan[3].is_vacant).toBe(true)
    expect(jan.map((p) => p.horas_reales)).toEqual([247, 257, 240, 0])
    expect(jan.map((p) => p.exceso)).toEqual([72, 65, 48, 0])
    expect(jan.reduce((acc, p) => acc + p.horas_reales, 0)).toBe(744)

    const feb = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2027, month: 2 })
    expect(feb.map((p) => p.horas_teoricas)).toEqual([168, 168, 168, 168])
    expect(feb.map((p) => p.horas_reales)).toEqual([216, 223, 233, 0])
  })

  it("P5: 2/4 plazas (W1 y W2)", () => {
    const versions = mkVersion("07:00", "07:00", 4)
    const assignments = mkWorkers(2)
    const sim = simulatePositionRotation({ versions, assignments, from: "2026-12-31", to: "2027-01-31" })
    const jan = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2027, month: 1 })
    expect(jan.slice(0, 2).map((p) => p.horas_reales)).toEqual([367, 377])
    expect(jan.slice(0, 2).map((p) => p.exceso)).toEqual([192, 185])
    expect(jan.reduce((acc, p) => acc + p.horas_reales, 0)).toBe(744)
  })

  it("P6: 1/4 plaza (alterna un día sí y un día no, 16 días sin cubrir en enero)", () => {
    const versions = mkVersion("07:00", "07:00", 4)
    const assignments = mkWorkers(1)
    const sim = simulatePositionRotation({ versions, assignments, from: "2026-12-31", to: "2027-01-31" })
    const jan = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2027, month: 1 })
    expect(jan[0].horas_reales).toBe(367)
    expect(jan[0].exceso).toBe(192)
    expect(janDayWorkers(sim.shifts).filter((w) => w === null)).toHaveLength(16)
  })

  it("P7: 3/4 con vacaciones de P1 del 11 al 20 de enero (cancelar vuelve a P3; cert 11–21 da igual)", () => {
    const versions = mkVersion("07:00", "07:00", 4)
    const assignments = mkWorkers(3)
    const vac = { worker_id: "w-1", start_date: "2027-01-11", end_date: "2027-01-20", status: "SCHEDULED" }

    const simVac = simulatePositionRotation({
      versions,
      assignments,
      from: "2026-12-31",
      to: "2027-01-31",
      vacations: [vac],
    })
    const janVac = computePositionMonthHours({ versions, assignments, shifts: simVac.shifts, year: 2027, month: 1 })
    expect(janVac.slice(0, 3).map((p) => p.horas_reales)).toEqual([175, 305, 264])
    expect(janVac.slice(0, 3).map((p) => p.exceso)).toEqual([0, 113, 72])
    expect(janVac.reduce((acc, p) => acc + p.horas_reales, 0)).toBe(744)
    expect(janDayWorkers(simVac.shifts)).toEqual([
      2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3, 2, 3, 2, 3, 2, 3, 2, 3, 2, 1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2,
    ])

    // Cancelar vacaciones restaura exactamente P3
    const simCancel = simulatePositionRotation({
      versions,
      assignments,
      from: "2026-12-31",
      to: "2027-01-31",
      vacations: [{ ...vac, status: "CANCELLED" }],
    })
    const janCancel = computePositionMonthHours({ versions, assignments, shifts: simCancel.shifts, year: 2027, month: 1 })
    expect(janCancel.slice(0, 3).map((p) => p.horas_reales)).toEqual([247, 257, 240])

    // Certificado médico 11–21 produce el mismo resultado y los días 1–10 no cambian
    const simCert = simulatePositionRotation({
      versions,
      assignments,
      from: "2026-12-31",
      to: "2027-01-31",
      medicalCertificates: [{ worker_id: "w-1", start_date: "2027-01-11", return_date: "2027-01-21" }],
    })
    expect(janDayWorkers(simCert.shifts)).toEqual(janDayWorkers(simVac.shifts))
    expect(janDayWorkers(simCert.shifts).slice(0, 10)).toEqual(janDayWorkers(simCancel.shifts).slice(0, 10))
  })

  it("P8: 4/4 con vacaciones de P1 del 11 al 20 de enero y retorno normal en febrero", () => {
    const versions = mkVersion("07:00", "07:00", 4)
    const assignments = mkWorkers(4)
    const sim = simulatePositionRotation({
      versions,
      assignments,
      from: "2026-12-31",
      to: "2027-02-28",
      vacations: [{ worker_id: "w-1", start_date: "2027-01-11", end_date: "2027-01-20", status: "SCHEDULED" }],
    })
    const jan = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2027, month: 1 })
    expect(jan.map((p) => p.horas_reales)).toEqual([103, 216, 216, 209])
    expect(jan.map((p) => p.exceso)).toEqual([0, 24, 24, 24])
    expect(jan.reduce((acc, p) => acc + p.horas_reales, 0)).toBe(744)
    expect(janDayWorkers(sim.shifts)).toEqual([
      2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4, 2, 3, 4, 2, 3, 4, 2, 3, 4, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4,
    ])

    const feb = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2027, month: 2 })
    expect(feb.map((p) => p.horas_teoricas)).toEqual([168, 168, 168, 168])
    expect(feb.map((p) => p.horas_reales)).toEqual([168, 168, 168, 168])
  })

  it("P9: 3/4 y alta de W4 el 16/01 con primer turno el 19/01 (plaza 4)", () => {
    const versions = mkVersion("07:00", "07:00", 4)
    const assignments: RotationAssignmentSpec[] = [
      ...mkWorkers(3),
      {
        id: "asg-4",
        worker_id: "w-4",
        worker_name: "Trabajador 4",
        plaza_number: 4,
        start_date: "2027-01-16",
        first_shift_date: "2027-01-19",
        first_shift_time: null,
        end_date: null,
      },
    ]
    const sim = simulatePositionRotation({ versions, assignments, from: "2026-12-31", to: "2027-01-31" })
    const jan = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2027, month: 1 })
    expect(jan.map((p) => p.horas_teoricas)).toEqual([175, 192, 192, 89])
    expect(jan.map((p) => p.horas_reales)).toEqual([223, 216, 216, 89])
    expect(jan.map((p) => p.exceso)).toEqual([48, 24, 24, 0])
    const w4Days = janDayWorkers(sim.shifts)
      .map((w, idx) => (w === 4 ? idx + 1 : null))
      .filter((d): d is number => d !== null)
    expect(w4Days).toEqual([19, 23, 27, 31])
  })

  it("P11: 19:00–19:00 con 3/4 plazas", () => {
    const versions = mkVersion("19:00", "19:00", 4)
    const assignments = mkWorkers(3)
    const sim = simulatePositionRotation({ versions, assignments, from: "2026-12-31", to: "2027-01-31" })
    const jan = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2027, month: 1 })
    expect(jan.map((p) => p.horas_teoricas)).toEqual([187, 192, 192, 173])
    expect(jan.slice(0, 3).map((p) => p.horas_reales)).toEqual([259, 245, 240])
    expect(jan.reduce((acc, p) => acc + p.horas_reales, 0)).toBe(744)
  })

  it("P12: 19:00–07:00 con 3/4 plazas", () => {
    const versions = mkVersion("19:00", "07:00", 4)
    const assignments = mkWorkers(3)
    const sim = simulatePositionRotation({ versions, assignments, from: "2026-12-31", to: "2027-01-31" })
    const jan = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2027, month: 1 })
    expect(jan.map((p) => p.horas_teoricas)).toEqual([91, 96, 96, 89])
    expect(jan.slice(0, 3).map((p) => p.horas_reales)).toEqual([127, 125, 120])
  })

  it("P14: dos puestos ROTATIVO del mismo cargo mantienen calendarios y horas independientes", () => {
    const vA = mkVersion("07:00", "07:00", 4)
    const vB = mkVersion("19:00", "07:00", 4)
    const wA = mkWorkers(3)
    const wB = mkWorkers(3).map((w) => ({ ...w, id: `b-${w.id}`, worker_id: `b-${w.worker_id}` }))
    const sA = simulatePositionRotation({ versions: vA, assignments: wA, from: "2026-12-31", to: "2027-01-31" })
    const sB = simulatePositionRotation({ versions: vB, assignments: wB, from: "2026-12-31", to: "2027-01-31" })
    const hA = computePositionMonthHours({ versions: vA, assignments: wA, shifts: sA.shifts, year: 2027, month: 1 })
    const hB = computePositionMonthHours({ versions: vB, assignments: wB, shifts: sB.shifts, year: 2027, month: 1 })
    expect(hA.reduce((acc, p) => acc + p.horas_reales, 0)).toBe(744)
    expect(hB.reduce((acc, p) => acc + p.horas_reales, 0)).toBe(372)
  })

  it("P18: 4/4 con vacaciones simultáneas de P1 (11–20) y P3 (15–24)", () => {
    const versions = mkVersion("07:00", "07:00", 4)
    const assignments = mkWorkers(4)
    const sim = simulatePositionRotation({
      versions,
      assignments,
      from: "2026-12-31",
      to: "2027-01-31",
      vacations: [
        { worker_id: "w-1", start_date: "2027-01-11", end_date: "2027-01-20", status: "SCHEDULED" },
        { worker_id: "w-3", start_date: "2027-01-15", end_date: "2027-01-24", status: "SCHEDULED" },
      ],
    })
    const jan = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2027, month: 1 })
    expect(jan.map((p) => p.horas_reales)).toEqual([127, 240, 144, 233])
    expect(jan.map((p) => p.exceso)).toEqual([0, 48, 0, 48])
    expect(jan.reduce((acc, p) => acc + p.horas_reales, 0)).toBe(744)
    expect(janDayWorkers(sim.shifts)).toEqual([
      2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4, 2, 3, 4, 2, 4, 2, 4, 2, 4, 1, 2, 4, 1, 2, 3, 4, 1, 2, 3, 4,
    ])
  })

  it("P19: 3/4 con primer turno de W1 el 31/12 a las 19:00", () => {
    const versions = mkVersion("07:00", "07:00", 4)
    const assignments = mkWorkers(3)
    assignments[0].first_shift_time = "19:00"
    const sim = simulatePositionRotation({ versions, assignments, from: "2026-12-31", to: "2027-01-31" })
    const dec = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2026, month: 12 })
    expect(dec[0].horas_teoricas).toBe(5)
    expect(dec[0].horas_reales).toBe(5)

    const jan = computePositionMonthHours({ versions, assignments, shifts: sim.shifts, year: 2027, month: 1 })
    expect(jan.slice(0, 3).map((p) => p.horas_reales)).toEqual([247, 257, 240])
    expect(sim.shifts.find((s) => s.shift_date === "2027-01-03")?.worker_id).toBe("w-1")
    expect(sim.shifts.find((s) => s.shift_date === "2027-01-03")?.start_at).toBe("2027-01-03T07:00")
  })

  it("revierte turno MANUAL con aviso cuando el trabajador pasa a estar ausente", () => {
    const versions = mkVersion("07:00", "07:00", 4)
    const assignments = mkWorkers(3)
    const sim = simulatePositionRotation({
      versions,
      assignments,
      from: "2026-12-31",
      to: "2027-01-15",
      vacations: [{ worker_id: "w-1", start_date: "2027-01-11", end_date: "2027-01-14", status: "SCHEDULED" }],
      manualShifts: [{ shift_date: "2027-01-12", assignment_id: "asg-1", worker_id: "w-1" }],
    })
    expect(sim.revertedManual).toHaveLength(1)
    expect(sim.revertedManual[0].shift_date).toBe("2027-01-12")
    expect(sim.shifts.find((s) => s.shift_date === "2027-01-12")?.worker_id).not.toBe("w-1")
  })
})

describe("Fase B — Contrato SQL de 20261225000001_rotation_shift_calendars", () => {
  const supaMig = readFileSync(
    resolve("supabase/migrations/20261225000001_rotation_shift_calendars.sql"),
    "utf8"
  )
  const dbMig = readFileSync(
    resolve("src/db/migrations/20261225000001_rotation_shift_calendars.sql"),
    "utf8"
  )
  const supaRb = readFileSync(
    resolve("supabase/migrations/20261225000001_rotation_shift_calendars.rollback.sql"),
    "utf8"
  )
  const dbRb = readFileSync(
    resolve("src/db/migrations/20261225000001_rotation_shift_calendars.rollback.sql"),
    "utf8"
  )

  it("mantiene copias idénticas en supabase/migrations y src/db/migrations", () => {
    expect(supaMig).toBe(dbMig)
    expect(supaRb).toBe(dbRb)
  })

  it("envuelve migración y rollback en BEGIN/COMMIT y usa la tabla position_shifts con no-solapamiento", () => {
    expect(supaMig).toContain("BEGIN;")
    expect(supaMig.trim().endsWith("COMMIT;")).toBe(true)
    expect(supaRb).toContain("BEGIN;")
    expect(supaRb.trim().endsWith("COMMIT;")).toBe(true)
    expect(supaMig).toContain("CREATE TABLE IF NOT EXISTS public.position_shifts")
    expect(supaMig).toContain("USING errcode = '23P01'")
  })

  it("incluye la función única is_rotation_shift_locked comprobando período ROTATION cerrado", () => {
    expect(supaMig).toContain("CREATE OR REPLACE FUNCTION public.is_rotation_shift_locked(")
    expect(supaMig).toContain("= 'ROTATION'")
    expect(supaMig).toContain("= 'CERRADA'")
  })

  it("revoca EXECUTE a PUBLIC, anon y authenticated en todas las funciones internas", () => {
    const internalFns = [
      "position_shifts_before_write",
      "is_rotation_shift_locked",
      "write_rotation_audit_event",
      "get_rotation_version_on",
      "rotation_shift_bounds",
      "is_worker_absent_for_shift",
      "compute_rotation_horizon",
      "generate_position_shifts",
      "recalculate_position_shifts_from",
      "compute_position_month_hours",
      "trg_recalc_shifts_on_rotation_version",
      "trg_recalc_shifts_on_assignment",
      "trg_recalc_shifts_on_vacation",
      "trg_recalc_shifts_on_medical_certificate",
    ]
    for (const fn of internalFns) {
      expect(supaMig).toMatch(
        new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon, authenticated;`)
      )
      expect(supaMig).not.toMatch(
        new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO authenticated`)
      )
    }
  })

  it("exige permisos de staffing en las RPCs del calendario y mantiene el resumen en register_worker_vacation", () => {
    expect(supaMig).toContain("public.can_access_entity(v_pos.organization_entity_id, 'staffing.view')")
    expect(supaMig).toContain("public.can_access_entity(v_pos.organization_entity_id, 'staffing.manage')")
    expect(supaMig).toContain("'rotation_impact', v_rotation_impact")
    expect(supaMig).not.toContain("SELECT true;")
  })
})
