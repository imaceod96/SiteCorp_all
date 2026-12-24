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
  getScheduleWeeklyHoursWarning,
  isTimeWithinShiftWindow,
  proposeFirstFreePlaza,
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

    it("mantiene el interruptor global ROTATIVO_SCHEDULE_ENABLED apagado por defecto", () => {
      expect(ROTATIVO_SCHEDULE_ENABLED).toBe(false)
      expect(getAvailableScheduleModes().map((m) => m.value)).toEqual(["REGULAR"])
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
