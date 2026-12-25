import { describe, expect, it } from "vitest"
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  DEFAULT_EXCESS_PERCENT,
  POSITION_SCHEDULE_MODES,
  ROTATIVO_HOURS_LABEL,
  ROTATIVO_SCHEDULE_ENABLED,
  getAvailableScheduleModes,
} from "../domain/rules"
import {
  computeNextShiftDates,
  computeShiftDurationHours,
  computeTheoreticalPlazaForDate,
  getScheduleWeeklyHoursWarning,
  isTimeWithinShiftWindow,
  proposeFirstFreePlaza,
  proposePlazaForFirstShiftDate,
  resolveOvernightShiftRealDate,
  validatePositionInput,
} from "../domain/positions.rules"
import {
  formatJornada,
  formatPositionScheduleSummary,
  formatScheduleSummary,
  formatShiftScheduleText,
  hasWorkInfo,
} from "../domain/formatters"
import { resolveDocumentVariable } from "../../../../supabase/functions/_shared/document-resolution.rules"
import type { ContractDocumentData } from "../../../../supabase/functions/_shared/document-data"

describe("Fase A — Modalidades REGULAR y ROTATIVO (A1–A9 + Regla 10)", () => {
  const baseRegularInput = {
    jobId: "job-1",
    jobExists: true,
    name: "Custodio",
    authorizedQuantity: "4",
    workLocation: "Garita Principal",
    dailyHours: "8",
    weeklyHours: "44",
    monthlyHours: "190.6",
    breakMinutes: "0",
    segmentsCount: 0,
    scheduleNotes: "",
  }

  describe("A1 & Regla 10 — Modalidades permitidas y feature flag", () => {
    it("sólo declara REGULAR y ROTATIVO (IRREGULAR eliminado)", () => {
      const modeValues = POSITION_SCHEDULE_MODES.map((m) => m.value)
      expect(modeValues).toEqual(["REGULAR", "ROTATIVO"])
    })

    it("mantiene el interruptor global ROTATIVO_SCHEDULE_ENABLED encendido", () => {
      expect(ROTATIVO_SCHEDULE_ENABLED).toBe(true)
      expect(getAvailableScheduleModes().map((m) => m.value)).toEqual([
        "REGULAR",
        "ROTATIVO",
      ])
      expect(getAvailableScheduleModes(false).map((m) => m.value)).toEqual(["REGULAR"])
      expect(getAvailableScheduleModes(true).map((m) => m.value)).toEqual([
        "REGULAR",
        "ROTATIVO",
      ])
    })

    it("rechaza ROTATIVO cuando el interruptor está apagado y lo acepta cuando se habilita", () => {
      const disabledResult = validatePositionInput({
        ...baseRegularInput,
        scheduleMode: "ROTATIVO",
        shiftStartTime: "07:00",
        shiftEndTime: "07:00",
        rotativoEnabled: false,
      })
      expect(disabledResult.error).not.toBeNull()

      const enabledResult = validatePositionInput({
        ...baseRegularInput,
        scheduleMode: "ROTATIVO",
        dailyHours: "",
        weeklyHours: "",
        monthlyHours: "",
        shiftStartTime: "07:00",
        shiftEndTime: "07:00",
        rotativoEnabled: true,
      })
      expect(enabledResult.error).toBeNull()
    })

    it("rechaza IRREGULAR si llega como valor desconocido", () => {
      const result = validatePositionInput({
        ...baseRegularInput,
        scheduleMode: "IRREGULAR" as "REGULAR",
        rotativoEnabled: true,
      })
      expect(result.error).not.toBeNull()
    })
  })

  describe("A2 — Duración calculada del turno", () => {
    it("calcula turnos diurnos, nocturnos que cruzan medianoche y de 24 horas", () => {
      expect(computeShiftDurationHours("19:00", "19:00")).toBe(24)
      expect(computeShiftDurationHours("07:00", "07:00")).toBe(24)
      expect(computeShiftDurationHours("20:00", "08:00")).toBe(12)
      expect(computeShiftDurationHours("08:00", "16:30")).toBe(8.5)
      expect(computeShiftDurationHours("", "16:00")).toBeNull()
    })

    it("formatShiftScheduleText calcula las horas sin shift_hours", () => {
      expect(
        formatShiftScheduleText({
          schedule_mode: "ROTATIVO",
          shift_start_time: "19:00:00",
          shift_end_time: "19:00:00",
        })
      ).toBe(
        "Turno rotativo de 24 horas, de 19:00 a 19:00 del día siguiente, según calendario de turnos"
      )

      expect(
        formatShiftScheduleText({
          schedule_mode: "ROTATIVO",
          shift_start_time: "08:00",
          shift_end_time: "09:00",
        })
      ).toBe("Turno rotativo de 1 hora, de 08:00 a 09:00, según calendario de turnos")
    })
  })

  describe("A3 & A4 — Horas nulas y % exceso en ROTATIVO", () => {
    it("mantiene exactamente la validación de REGULAR (exige horas y segmentos/notas)", () => {
      const invalid = validatePositionInput({
        ...baseRegularInput,
        scheduleMode: "REGULAR",
      })
      expect(invalid.error).toBe(
        "El horario es obligatorio: añade segmentos de horario o una descripción"
      )

      const validWithSegments = validatePositionInput({
        ...baseRegularInput,
        scheduleMode: "REGULAR",
        segmentsCount: 5,
      })
      expect(validWithSegments.error).toBeNull()
      expect(validWithSegments.scheduleMode).toBe("REGULAR")
      expect(validWithSegments.dailyHours).toBe(8)
      expect(validWithSegments.weeklyHours).toBe(44)
      expect(validWithSegments.monthlyHours).toBe(190.6)
      expect(validWithSegments.excessPercent).toBe(DEFAULT_EXCESS_PERCENT)
    })

    it("en ROTATIVO guarda daily/weekly/monthly en null y exige inicio, fin y % exceso >= 0", () => {
      const missingTimes = validatePositionInput({
        ...baseRegularInput,
        scheduleMode: "ROTATIVO",
        dailyHours: "",
        weeklyHours: "",
        monthlyHours: "",
        rotativoEnabled: true,
      })
      expect(missingTimes.error).toBe(
        "La hora de inicio y la hora de fin del turno son obligatorias"
      )

      const negativeExcess = validatePositionInput({
        ...baseRegularInput,
        scheduleMode: "ROTATIVO",
        dailyHours: "",
        weeklyHours: "",
        monthlyHours: "",
        shiftStartTime: "07:00",
        shiftEndTime: "07:00",
        excessPercent: "-5",
        rotativoEnabled: true,
      })
      expect(negativeExcess.error).not.toBeNull()

      const valid = validatePositionInput({
        ...baseRegularInput,
        scheduleMode: "ROTATIVO",
        dailyHours: "8",
        weeklyHours: "44",
        monthlyHours: "190.6",
        shiftStartTime: "07:00",
        shiftEndTime: "07:00",
        excessPercent: "30",
        rotativoEnabled: true,
      })
      expect(valid.error).toBeNull()
      expect(valid.scheduleMode).toBe("ROTATIVO")
      expect(valid.dailyHours).toBeNull()
      expect(valid.weeklyHours).toBeNull()
      expect(valid.monthlyHours).toBeNull()
      expect(valid.breakMinutes).toBe(0)
      expect(valid.excessPercent).toBe(30)
    })
  })

  describe("A5 — Documentos y pantallas sin null / 0 h", () => {
    it("formatJornada devuelve 'Según calendario de turnos' en ROTATIVO y mantiene REGULAR intacto", () => {
      expect(
        formatJornada({
          schedule_mode: "ROTATIVO",
          daily_hours: null,
          weekly_hours: null,
          monthly_hours: null,
        })
      ).toBe(ROTATIVO_HOURS_LABEL)

      expect(
        formatJornada({
          schedule_mode: "REGULAR",
          daily_hours: 8,
          weekly_hours: 44,
          monthly_hours: 190.6,
        })
      ).toBe("8 h/día · 44 h/semana · 190.6 h/mes")
    })

    it("resuelve c.horas_dia, c.horas_sem, c.horas_mes y schedule.*_hours como texto en ROTATIVO", () => {
      const rotativoDoc: ContractDocumentData = {
        document_type: "CONTRACT",
        contract_id: "c-1",
        contract_type_code: "INDETERMINADO",
        contract_type_name: "Por tiempo indeterminado",
        entity: {
          name: "Entidad Demo",
          organism: null,
          branch: null,
          labor_code: null,
          address: null,
          province: null,
          municipality: null,
          revolution_year: null,
        },
        representative: { name: "Rep", position: "Dir" },
        worker: {
          full_name: "Juan Pérez",
          identification: "90010112345",
          birth_date: null,
          profession: null,
          address: null,
          province: null,
          municipality: null,
        },
        job: { name: "Custodio", occupational_category: null, salary_group_sequence: 1 },
        position: { name: "Garita", code: "P-1", work_location: "Entrada" },
        schedule: {
          mode: "ROTATIVO",
          daily_hours: null,
          weekly_hours: null,
          monthly_hours: null,
          break_minutes: 0,
          text: "Turno rotativo de 24 horas, de 07:00 a 07:00 del día siguiente, según calendario de turnos",
        },
        contract: {
          type_name: "Por tiempo indeterminado",
          type_code: "INDETERMINADO",
          start_date: "2026-01-01",
          end_date: null,
          signature_date: "2026-01-01",
          signature_place: "La Habana",
          payment_method: "Efectivo",
          payment_schedule: "Mensual",
        },
        compensation: {
          base_salary: 3500,
          additional_payments: null,
          abnormal_conditions_payments: null,
          other_payments: null,
          total: 3500,
          currency: "CUP",
        },
        formalized_addendums: [],
      }

      for (const key of [
        "c.horas_dia",
        "c.horas_sem",
        "c.horas_mes",
        "schedule.daily_hours",
        "schedule.weekly_hours",
        "schedule.monthly_hours",
      ]) {
        const res = resolveDocumentVariable(rotativoDoc, key)
        expect(res).toEqual({ status: "value", value: ROTATIVO_HOURS_LABEL })
      }
      expect(resolveDocumentVariable(rotativoDoc, "c.horario")).toEqual({
        status: "value",
        value:
          "Turno rotativo de 24 horas, de 07:00 a 07:00 del día siguiente, según calendario de turnos",
      })
    })

    it("mantiene REGULAR intacto y usa segmentos en formatPositionScheduleSummary", () => {
      const segments = [
        { day_of_week: 1, start_time: "08:00", end_time: "16:30" },
        { day_of_week: 2, start_time: "08:00", end_time: "16:30" },
      ]
      expect(formatShiftScheduleText({ schedule_mode: "REGULAR" })).toBeNull()
      expect(formatPositionScheduleSummary({ schedule_mode: "REGULAR" }, segments)).toBe(
        formatScheduleSummary(segments)
      )
      expect(
        hasWorkInfo({
          work_location: null,
          daily_hours: null,
          weekly_hours: null,
          monthly_hours: null,
          break_minutes: null,
          schedule_notes: null,
          schedule_mode: "ROTATIVO",
        })
      ).toBe(true)
      expect(
        getScheduleWeeklyHoursWarning({
          segments: [{ start_time: "08:00", end_time: "16:00" }],
          weeklyHours: 44,
          breakMinutes: 0,
          scheduleMode: "ROTATIVO",
        })
      ).toBeNull()
    })
  })

  describe("A6 & A9 — Plaza y primer turno", () => {
    it("propone la primera plaza libre dentro del total autorizado", () => {
      expect(proposeFirstFreePlaza(4, [1, 3])).toBe(2)
      expect(proposeFirstFreePlaza(3, [1, 2, 3])).toBeNull()
      expect(proposeFirstFreePlaza(4, [])).toBe(1)
    })

    it("valida la hora dentro de ventanas diurnas, nocturnas y de 24 horas", () => {
      expect(isTimeWithinShiftWindow("10:00", "07:00", "19:00")).toBe(true)
      expect(isTimeWithinShiftWindow("20:00", "07:00", "19:00")).toBe(false)
      expect(isTimeWithinShiftWindow("02:00", "19:00", "07:00")).toBe(true)
      expect(isTimeWithinShiftWindow("12:00", "19:00", "07:00")).toBe(false)
      expect(isTimeWithinShiftWindow("03:45", "07:00", "07:00")).toBe(true)
    })

    it("calcula los próximos 5 turnos teóricos con cadencia por plazas autorizadas", () => {
      expect(computeNextShiftDates("2026-05-01", 4, 5)).toEqual([
        "2026-05-01",
        "2026-05-05",
        "2026-05-09",
        "2026-05-13",
        "2026-05-17",
      ])
    })

    it("calcula la plaza teórica por fecha, extiende hacia atrás antes del inicio y devuelve null en huecos cerrados (Puntos 3 y 5)", () => {
      const v1 = {
        effective_from: "2026-12-31",
        effective_to: null,
        authorized_quantity: 4,
        shift_start_time: "07:00",
        shift_end_time: "07:00",
        initial_plaza: 1,
      }
      // Hacia atrás antes del inicio (31/12 = 1, 30/12 = 4, 29/12 = 3, 27/12 = 1)
      expect(computeTheoreticalPlazaForDate([v1], "2026-12-30")).toBe(4)
      expect(computeTheoreticalPlazaForDate([v1], "2026-12-29")).toBe(3)
      expect(computeTheoreticalPlazaForDate([v1], "2026-12-27")).toBe(1)
      expect(computeTheoreticalPlazaForDate([v1], "2026-12-31")).toBe(1)
      expect(computeTheoreticalPlazaForDate([v1], "2027-01-01")).toBe(2)
      expect(computeTheoreticalPlazaForDate([v1], "2027-01-03")).toBe(4)
      expect(computeTheoreticalPlazaForDate([v1], "2027-01-04")).toBe(1)

      // Cambio de versión el 2027-01-03 (día anterior 2027-01-02 fue plaza 3 -> initial_plaza 3)
      const v1Closed = { ...v1, effective_to: "2027-01-02" }
      const v2 = {
        effective_from: "2027-01-03",
        effective_to: null,
        authorized_quantity: 3,
        shift_start_time: "08:00",
        shift_end_time: "08:00",
        initial_plaza: 3,
      }
      expect(computeTheoreticalPlazaForDate([v1Closed, v2], "2027-01-02")).toBe(3)
      expect(computeTheoreticalPlazaForDate([v1Closed, v2], "2027-01-03")).toBe(3)
      expect(computeTheoreticalPlazaForDate([v1Closed, v2], "2027-01-04")).toBe(1)

      // Hueco entre versión cerrada (31/05) y nueva rotación (15/06): NULL
      const closedOld = {
        effective_from: "2026-01-01",
        effective_to: "2026-05-31",
        authorized_quantity: 9,
        shift_start_time: "07:00",
        shift_end_time: "07:00",
        initial_plaza: 1,
      }
      const reopened = {
        effective_from: "2026-06-15",
        effective_to: null,
        authorized_quantity: 5,
        shift_start_time: "19:00",
        shift_end_time: "07:00",
        initial_plaza: 1,
      }
      expect(computeTheoreticalPlazaForDate([closedOld, reopened], "2026-05-31")).toBeGreaterThanOrEqual(1)
      expect(computeTheoreticalPlazaForDate([closedOld, reopened], "2026-06-01")).toBeNull()
      expect(computeTheoreticalPlazaForDate([closedOld, reopened], "2026-06-14")).toBeNull()
      expect(computeTheoreticalPlazaForDate([closedOld, reopened], "2026-06-15")).toBe(1)
    })

    it("propone plaza según la fecha del primer turno y avisa si la teórica está ocupada (Punto 4)", () => {
      // Sin versión: propone plaza 1
      expect(
        proposePlazaForFirstShiftDate({
          authorizedQuantity: 4,
          versions: [],
          firstShiftDate: "2026-12-31",
          occupiedPlazas: [],
        })
      ).toEqual({ plaza: 1, theoreticalPlaza: null, fallbackWarning: null })

      const v1 = [
        {
          effective_from: "2026-12-31",
          authorized_quantity: 4,
          shift_start_time: "07:00",
          shift_end_time: "07:00",
          initial_plaza: 1,
        },
      ]
      // Con versión y plaza teórica libre
      expect(
        proposePlazaForFirstShiftDate({
          authorizedQuantity: 4,
          versions: v1,
          firstShiftDate: "2027-01-02",
          occupiedPlazas: [1],
        })
      ).toEqual({ plaza: 3, theoreticalPlaza: 3, fallbackWarning: null })

      // Con plaza teórica ocupada: propone la libre más baja con aviso
      const fallback = proposePlazaForFirstShiftDate({
        authorizedQuantity: 4,
        versions: v1,
        firstShiftDate: "2027-01-02",
        occupiedPlazas: [1, 3],
      })
      expect(fallback.plaza).toBe(2)
      expect(fallback.theoreticalPlaza).toBe(3)
      expect(fallback.fallbackWarning).toContain("3")
      expect(fallback.fallbackWarning).toContain("2")
    })

    it("detecta horas de madrugada del día siguiente en turnos que cruzan medianoche (Punto 6)", () => {
      expect(resolveOvernightShiftRealDate("2026-12-31", "03:00", "19:00", "07:00")).toBe(
        "2027-01-01"
      )
      expect(resolveOvernightShiftRealDate("2026-12-31", "22:00", "19:00", "07:00")).toBeNull()
      expect(resolveOvernightShiftRealDate("2026-12-31", "08:00", "07:00", "19:00")).toBeNull()
      expect(resolveOvernightShiftRealDate("2026-12-31", "03:00", "07:00", "07:00")).toBeNull()
    })
  })

  describe("Migración 20261224000001_position_schedule_modes_v2.sql, rollback y 20261223000002 intacta", () => {
    it("mantiene copias idénticas en supabase/migrations y src/db/migrations", () => {
      const root = process.cwd()
      const supaV2 = readFileSync(
        resolve(root, "supabase/migrations/20261224000001_position_schedule_modes_v2.sql"),
        "utf8"
      )
      const srcV2 = readFileSync(
        resolve(root, "src/db/migrations/20261224000001_position_schedule_modes_v2.sql"),
        "utf8"
      )
      expect(supaV2).toBe(srcV2)
      expect(supaV2).toContain("BEGIN;")
      expect(supaV2).toContain("COMMIT;")
      expect(supaV2).not.toContain("SET schedule_mode = 'ROTATIVO'")
      expect(supaV2).toContain("existen puestos con schedule_mode = IRREGULAR")
      expect(supaV2).toContain("DROP FUNCTION IF EXISTS public.save_position_with_schedule(")
      expect(supaV2).toContain("v_old_mode = 'ROTATIVO' AND NOT public.is_rotativo_schedule_enabled()")
      expect(supaV2).toContain("CREATE OR REPLACE FUNCTION public.is_rotativo_schedule_enabled")
      expect(supaV2).toContain("CREATE OR REPLACE FUNCTION public.compute_shift_duration_hours")
      expect(supaV2).toContain("CREATE OR REPLACE FUNCTION public.is_time_within_shift_window")
      expect(supaV2).toContain("CREATE TABLE IF NOT EXISTS public.position_rotation_versions")
      expect(supaV2).toContain("CREATE OR REPLACE FUNCTION public.get_position_mode_transition_impact")
      expect(supaV2).toContain("CREATE OR REPLACE FUNCTION public.validate_rotation_assignment_fields")
      expect(supaV2).toContain("CREATE OR REPLACE FUNCTION public.format_position_schedule_text")
      expect(supaV2).toContain("CREATE OR REPLACE FUNCTION public.save_position_with_schedule")
      expect(supaV2).toContain("CREATE OR REPLACE FUNCTION public.validate_position_contract_readiness")
      expect(supaV2).toContain("CREATE OR REPLACE FUNCTION public.create_contract_addendum")
      expect(supaV2).toContain("GRANT EXECUTE ON FUNCTION public.create_contract_addendum(")
      expect(supaV2).toContain("GRANT EXECUTE ON FUNCTION public.migration_create_worker(")

      // Punto 1: no se crea versión automática al guardar el puesto; se crea con el primer turno
      expect(supaV2).toContain("CREATE OR REPLACE FUNCTION public.compute_theoretical_plaza")
      expect(supaV2).toContain(
        "CREATE OR REPLACE FUNCTION public.ensure_position_rotation_version_on_first_shift"
      )
      expect(supaV2).not.toContain("effective_from = v_today")
      const ensureCalls = supaV2.match(/PERFORM public\.ensure_position_rotation_version_on_first_shift\(/g) ?? []
      expect(ensureCalls.length).toBeGreaterThanOrEqual(11)

      // Punto 2: p_rotation_effective_from y rechazo al reducir plazas por debajo de ocupadas
      expect(supaV2).toContain("p_rotation_effective_from date DEFAULT NULL")
      expect(supaV2).toContain("Se aplica desde")
      expect(supaV2).toContain("hay trabajadores asignados en plazas mayores")

      // Punto 3: update_assignment_first_shift con auditoría en servidor
      expect(supaV2).toContain("CREATE OR REPLACE FUNCTION public.update_assignment_first_shift")
      expect(supaV2).toContain("INSERT INTO public.audit_events")
      expect(supaV2).toContain("'update_assignment_first_shift'")
      expect(supaV2).toContain("'workers'")

      // Punto 5: period_year / period_month y rechazo de assignment_id duplicado
      expect(supaV2).toContain("p.period_year")
      expect(supaV2).toContain("p.period_month")
      expect(supaV2).toContain("ORDER BY p.period_year DESC, p.period_month DESC")
      expect(supaV2).toContain("está repetida en p_worker_first_shifts")

      // Punto 6: COMMENT ON COLUMN first_shift_date
      expect(supaV2).toContain("COMMENT ON COLUMN public.worker_position_assignments.first_shift_date")

      // Commit 1 / Revisión 2 — Seguridad, effective_from >= última versión, effective_to, inactivos y ciclo hacia atrás
      expect(supaV2).toContain(
        "REVOKE ALL ON FUNCTION public.compute_theoretical_plaza(uuid, date) FROM PUBLIC, anon, authenticated;"
      )
      expect(supaV2).toContain(
        "REVOKE ALL ON FUNCTION public.ensure_position_rotation_version_on_first_shift(uuid, date, integer) FROM PUBLIC, anon, authenticated;"
      )
      expect(supaV2).toContain(
        "REVOKE ALL ON FUNCTION public.validate_rotation_assignment_fields(uuid, date, integer, date, time without time zone, uuid, boolean, date) FROM PUBLIC, anon, authenticated;"
      )
      expect(supaV2).not.toContain(
        "GRANT EXECUTE ON FUNCTION public.compute_theoretical_plaza(uuid, date) TO authenticated"
      )
      expect(supaV2).not.toContain(
        "GRANT EXECUTE ON FUNCTION public.ensure_position_rotation_version_on_first_shift(uuid, date, integer) TO authenticated"
      )
      expect(supaV2).not.toContain(
        "GRANT EXECUTE ON FUNCTION public.validate_rotation_assignment_fields(uuid, date, integer, date, time without time zone, uuid, boolean, date) TO authenticated"
      )
      expect(supaV2).toContain("ADD COLUMN IF NOT EXISTS effective_to date")
      expect(supaV2).toContain("no puede ser anterior a la última versión de rotación")
      expect(supaV2).toContain("AND rv.effective_to IS NULL")
      expect(supaV2).toContain("v_offset := v_first_ver.initial_plaza - 1 + (p_date - v_first_ver.effective_from)")
      const updateFnStart = supaV2.indexOf("CREATE OR REPLACE FUNCTION public.update_assignment_first_shift")
      const updateFnBlock = supaV2.slice(updateFnStart)
      expect(updateFnBlock).not.toContain("AND w.employment_status = 'active'\n    AND a.first_shift_date IS NOT NULL")

      // Punto 7: RLS con staffing.view / staffing.manage y sin prenomina.manage en escritura
      const rlsBlockStart = supaV2.indexOf("position_rotation_versions_select")
      expect(rlsBlockStart).toBeGreaterThan(-1)
      const rlsBlock = supaV2.slice(rlsBlockStart, rlsBlockStart + 2500)
      expect(rlsBlock).toContain("'staffing.view'")
      expect(rlsBlock).toContain("'staffing.manage'")
      const writeBlockStart = rlsBlock.indexOf("position_rotation_versions_insert")
      expect(writeBlockStart).toBeGreaterThan(-1)
      const writeBlock = rlsBlock.slice(writeBlockStart)
      expect(writeBlock).not.toContain("'prenomina.manage'")

      const supaRollback = readFileSync(
        resolve(root, "supabase/migrations/20261224000001_position_schedule_modes_v2.rollback.sql"),
        "utf8"
      )
      const srcRollback = readFileSync(
        resolve(root, "src/db/migrations/20261224000001_position_schedule_modes_v2.rollback.sql"),
        "utf8"
      )
      expect(supaRollback).toBe(srcRollback)
      expect(supaRollback).toContain("BEGIN;")
      expect(supaRollback).toContain("COMMIT;")
      expect(supaRollback).toContain("CHECK (schedule_mode IN ('REGULAR', 'ROTATIVO', 'IRREGULAR'))")
      expect(supaRollback).toContain(
        "DROP FUNCTION IF EXISTS public.update_assignment_first_shift(uuid, integer, date, time without time zone) CASCADE;"
      )
      expect(supaRollback).toContain(
        "DROP FUNCTION IF EXISTS public.ensure_position_rotation_version_on_first_shift(uuid, date, integer) CASCADE;"
      )
      expect(supaRollback).toContain(
        "DROP FUNCTION IF EXISTS public.compute_theoretical_plaza(uuid, date) CASCADE;"
      )
      expect(supaRollback).toContain(
        "DROP FUNCTION IF EXISTS public.save_position_with_schedule(uuid, uuid, uuid, text, text, integer, text, numeric, numeric, numeric, integer, text, jsonb, text, text, time without time zone, time without time zone, numeric, boolean, jsonb, date);"
      )

      // 20261223000002 restaurada sin rollback propio
      const supaOld = readFileSync(
        resolve(root, "supabase/migrations/20261223000002_position_schedule_modes.sql"),
        "utf8"
      )
      const srcOld = readFileSync(
        resolve(root, "src/db/migrations/20261223000002_position_schedule_modes.sql"),
        "utf8"
      )
      expect(supaOld).toBe(srcOld)
      expect(
        existsSync(resolve(root, "supabase/migrations/20261223000002_position_schedule_modes.rollback.sql"))
      ).toBe(false)
      expect(
        existsSync(resolve(root, "src/db/migrations/20261223000002_position_schedule_modes.rollback.sql"))
      ).toBe(false)
    })
  })
})
