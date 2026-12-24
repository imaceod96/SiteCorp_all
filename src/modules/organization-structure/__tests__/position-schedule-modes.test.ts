import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  computeShiftDurationHours,
  getScheduleWeeklyHoursWarning,
  validatePositionInput,
} from "../domain/positions.rules"
import {
  formatPositionScheduleSummary,
  formatScheduleSummary,
  formatShiftScheduleText,
  hasWorkInfo,
} from "../domain/formatters"

describe("Fase 1 — Modalidades de horario del puesto (REGULAR, ROTATIVO, IRREGULAR)", () => {
  const baseInput = {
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

  describe("validatePositionInput", () => {
    it("mantiene exactamente la validación de REGULAR (exige segmentos o notas)", () => {
      const invalid = validatePositionInput({
        ...baseInput,
        scheduleMode: "REGULAR",
      })
      expect(invalid.error).toBe(
        "El horario es obligatorio: añade segmentos de horario o una descripción"
      )

      const validWithSegments = validatePositionInput({
        ...baseInput,
        scheduleMode: "REGULAR",
        segmentsCount: 5,
      })
      expect(validWithSegments.error).toBeNull()
      expect(validWithSegments.scheduleMode).toBe("REGULAR")
      expect(validWithSegments.shiftHours).toBeNull()
    })

    it("en ROTATIVO relaja segmentos/notas y exige inicio, fin, horas del turno y fecha de rotación", () => {
      const missingHours = validatePositionInput({
        ...baseInput,
        scheduleMode: "ROTATIVO",
        shiftStartTime: "19:00",
        shiftEndTime: "19:00",
        rotationStartDate: "2026-05-01",
      })
      expect(missingHours.error).toBe(
        "Las horas del turno son obligatorias y deben ser mayores que 0"
      )

      const missingTimes = validatePositionInput({
        ...baseInput,
        scheduleMode: "ROTATIVO",
        shiftHours: "24",
        rotationStartDate: "2026-05-01",
      })
      expect(missingTimes.error).toBe(
        "La hora de inicio y la hora de fin del turno son obligatorias"
      )

      const missingRotationDate = validatePositionInput({
        ...baseInput,
        scheduleMode: "ROTATIVO",
        shiftHours: "24",
        shiftStartTime: "19:00",
        shiftEndTime: "19:00",
      })
      expect(missingRotationDate.error).toBe(
        "La fecha de inicio de rotación es obligatoria para turnos rotativos"
      )

      const valid = validatePositionInput({
        ...baseInput,
        scheduleMode: "ROTATIVO",
        shiftHours: "24",
        shiftStartTime: "19:00",
        shiftEndTime: "19:00",
        rotationStartDate: "2026-05-01",
      })
      expect(valid.error).toBeNull()
      expect(valid.scheduleMode).toBe("ROTATIVO")
      expect(valid.shiftHours).toBe(24)
      expect(valid.weeklyHours).toBe(44)
      expect(valid.breakMinutes).toBe(0)
    })

    it("en IRREGULAR exige inicio, fin y horas del turno, sin fecha de inicio de rotación", () => {
      const valid = validatePositionInput({
        ...baseInput,
        scheduleMode: "IRREGULAR",
        shiftHours: "12",
        shiftStartTime: "07:00",
        shiftEndTime: "19:00",
      })
      expect(valid.error).toBeNull()
      expect(valid.scheduleMode).toBe("IRREGULAR")
      expect(valid.shiftHours).toBe(12)
    })
  })

  describe("computeShiftDurationHours", () => {
    it("calcula turnos diurnos, nocturnos que cruzan medianoche y de 24 horas", () => {
      expect(computeShiftDurationHours("19:00", "19:00")).toBe(24)
      expect(computeShiftDurationHours("20:00", "08:00")).toBe(12)
      expect(computeShiftDurationHours("08:00", "16:30")).toBe(8.5)
      expect(computeShiftDurationHours("", "16:00")).toBeNull()
    })
  })

  describe("formatShiftScheduleText y formatPositionScheduleSummary", () => {
    it("genera el texto contractual esperado para ROTATIVO de 24h", () => {
      expect(
        formatShiftScheduleText({
          schedule_mode: "ROTATIVO",
          shift_hours: 24,
          shift_start_time: "19:00:00",
          shift_end_time: "19:00:00",
        })
      ).toBe(
        "Turno rotativo de 24 horas, de 19:00 a 19:00 del día siguiente, según calendario de turnos"
      )
    })

    it("genera el texto contractual esperado para IRREGULAR diurno y singular de 1 hora", () => {
      expect(
        formatShiftScheduleText({
          schedule_mode: "IRREGULAR",
          shift_hours: 10,
          shift_start_time: "07:00",
          shift_end_time: "17:00",
        })
      ).toBe("Turno irregular de 10 horas, de 07:00 a 17:00, según calendario de turnos")

      expect(
        formatShiftScheduleText({
          schedule_mode: "ROTATIVO",
          shift_hours: 1,
          shift_start_time: "08:00",
          shift_end_time: "09:00",
        })
      ).toBe("Turno rotativo de 1 hora, de 08:00 a 09:00, según calendario de turnos")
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
    })
  })

  describe("getScheduleWeeklyHoursWarning", () => {
    it("no emite advertencia por diferencia de segmentos en ROTATIVO ni IRREGULAR", () => {
      expect(
        getScheduleWeeklyHoursWarning({
          segments: [{ start_time: "08:00", end_time: "16:00" }],
          weeklyHours: 44,
          breakMinutes: 0,
          scheduleMode: "ROTATIVO",
        })
      ).toBeNull()

      expect(
        getScheduleWeeklyHoursWarning({
          segments: [{ start_time: "08:00", end_time: "16:00" }],
          weeklyHours: 44,
          breakMinutes: 0,
          scheduleMode: "IRREGULAR",
        })
      ).toBeNull()
    })
  })

  describe("Migración 20261223000002_position_schedule_modes.sql", () => {
    it("mantiene copia idéntica en supabase/migrations y src/db/migrations con funciones versionadas", () => {
      const root = process.cwd()
      const supaSql = readFileSync(
        resolve(root, "supabase/migrations/20261223000002_position_schedule_modes.sql"),
        "utf8"
      )
      const srcSql = readFileSync(
        resolve(root, "src/db/migrations/20261223000002_position_schedule_modes.sql"),
        "utf8"
      )
      expect(supaSql).toBe(srcSql)
      expect(supaSql).toContain("CREATE OR REPLACE FUNCTION public.position_working_weekdays")
      expect(supaSql).toContain("CREATE OR REPLACE FUNCTION public.prenomina_night_overlap")
      expect(supaSql).toContain("CREATE OR REPLACE FUNCTION public.prenomina_save_night")
      expect(supaSql).toContain("CREATE OR REPLACE FUNCTION public.format_position_schedule_text")
      expect(supaSql).toContain("CREATE OR REPLACE FUNCTION public.save_position_with_schedule")
      expect(supaSql).toContain("CREATE OR REPLACE FUNCTION public.validate_position_contract_readiness")
    })
  })
})
