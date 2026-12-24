import {
  isTimeWithinShiftWindow,
  normalizeScheduleTime,
} from "@/modules/organization-structure"
import { formatIsoDateToDisplay } from "@/utils/cuba-date"

export interface RotationPositionMeta {
  id: string
  schedule_mode?: "REGULAR" | "ROTATIVO" | null
  authorized_quantity?: number | null
  shift_start_time?: string | null
  shift_end_time?: string | null
}

export interface RotationFirstShiftValue {
  plazaNumber: string
  firstShiftDate: string
  firstShiftTime: string
}

export const EMPTY_ROTATION_FIRST_SHIFT: RotationFirstShiftValue = {
  plazaNumber: "",
  firstShiftDate: "",
  firstShiftTime: "",
}

export interface RotationFirstShiftValidationResult {
  error: string | null
  plazaNumber: number | null
  firstShiftDate: string | null
  firstShiftTime: string | null
}

/**
 * Validación de cliente (espejo de `validate_rotation_assignment_fields` en SQL).
 */
export function validateRotationFirstShiftDraft(
  position: RotationPositionMeta | null | undefined,
  assignmentStartDate: string | null | undefined,
  value: RotationFirstShiftValue
): RotationFirstShiftValidationResult {
  if (!position || position.schedule_mode !== "ROTATIVO") {
    return {
      error: null,
      plazaNumber: null,
      firstShiftDate: null,
      firstShiftTime: null,
    }
  }

  const maxPlaza = position.authorized_quantity ?? 1
  const plazaNum = Number(value.plazaNumber)
  if (!value.plazaNumber.trim() || !Number.isInteger(plazaNum) || plazaNum < 1 || plazaNum > maxPlaza) {
    return {
      error: `Indica un número de plaza válido (entre 1 y ${maxPlaza}).`,
      plazaNumber: null,
      firstShiftDate: null,
      firstShiftTime: null,
    }
  }

  const dateStr = value.firstShiftDate.trim()
  if (!dateStr) {
    return {
      error: "Indica la fecha del primer turno del trabajador.",
      plazaNumber: null,
      firstShiftDate: null,
      firstShiftTime: null,
    }
  }
  const minStart = (assignmentStartDate ?? "").trim().slice(0, 10)
  if (minStart && dateStr < minStart) {
    return {
      error: `El primer turno no puede ser anterior a la fecha de inicio de la asignación (${formatIsoDateToDisplay(minStart)}).`,
      plazaNumber: null,
      firstShiftDate: null,
      firstShiftTime: null,
    }
  }

  const timeNorm = normalizeScheduleTime(value.firstShiftTime)
  if (!timeNorm) {
    return {
      error: "Indica la hora de inicio del primer turno.",
      plazaNumber: null,
      firstShiftDate: null,
      firstShiftTime: null,
    }
  }
  if (
    position.shift_start_time &&
    position.shift_end_time &&
    !isTimeWithinShiftWindow(timeNorm, position.shift_start_time, position.shift_end_time)
  ) {
    return {
      error: `La hora del primer turno debe estar dentro de la ventana del turno (${normalizeScheduleTime(position.shift_start_time)}–${normalizeScheduleTime(position.shift_end_time)}).`,
      plazaNumber: null,
      firstShiftDate: null,
      firstShiftTime: null,
    }
  }

  return {
    error: null,
    plazaNumber: plazaNum,
    firstShiftDate: dateStr,
    firstShiftTime: timeNorm,
  }
}
