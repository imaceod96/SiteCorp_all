import { supabase } from "@/lib/supabase"
import type {
  CalendarWarning,
  RotationCalendarResponse,
} from "../domain/rotation-calendar.rules"

function throwRpcError(error: { message: string }): never {
  throw new Error(error.message || "Error al operar el calendario de turnos")
}

/** Obtiene el calendario mensual teórico + real de un puesto ROTATIVO. */
export async function fetchPositionRotationCalendar(
  positionId: string,
  year: number,
  month: number
): Promise<RotationCalendarResponse> {
  const { data, error } = await supabase.rpc("get_position_rotation_calendar", {
    p_position_id: positionId,
    p_year: year,
    p_month: month,
  })
  if (error) throwRpcError(error)
  return data as RotationCalendarResponse
}

/** Asigna manualmente un trabajador a un turno (con confirmación si hay avisos). */
export async function assignPositionShiftManual(params: {
  positionId: string
  shiftDate: string
  assignmentId: string
  startAt?: string | null
  endAt?: string | null
  notes?: string | null
  confirmWarnings?: boolean
}): Promise<{ status: "saved" | "warnings"; shift_id?: string; warnings: CalendarWarning[] }> {
  const { data, error } = await supabase.rpc("assign_position_shift_manual", {
    p_position_id: params.positionId,
    p_shift_date: params.shiftDate,
    p_assignment_id: params.assignmentId,
    p_start_at: params.startAt ?? null,
    p_end_at: params.endAt ?? null,
    p_notes: params.notes ?? null,
    p_confirm_warnings: params.confirmWarnings ?? false,
  })
  if (error) throwRpcError(error)
  return data as { status: "saved" | "warnings"; shift_id?: string; warnings: CalendarWarning[] }
}

/** Intercambia dos turnos del mismo puesto (ambos quedan MANUAL). */
export async function swapPositionShifts(params: {
  shiftIdA: string
  shiftIdB: string
  notes?: string | null
  confirmWarnings?: boolean
}): Promise<{ status: "swapped" | "warnings"; warnings: CalendarWarning[] }> {
  const { data, error } = await supabase.rpc("swap_position_shifts", {
    p_shift_id_a: params.shiftIdA,
    p_shift_id_b: params.shiftIdB,
    p_notes: params.notes ?? null,
    p_confirm_warnings: params.confirmWarnings ?? false,
  })
  if (error) throwRpcError(error)
  return data as { status: "swapped" | "warnings"; warnings: CalendarWarning[] }
}

/** Devuelve un día con cambios manuales al cálculo automático. */
export async function revertPositionShiftToAuto(
  positionId: string,
  shiftDate: string
): Promise<{ status: "reverted"; manual_deleted: number }> {
  const { data, error } = await supabase.rpc("revert_position_shift_to_auto", {
    p_position_id: positionId,
    p_shift_date: shiftDate,
  })
  if (error) throwRpcError(error)
  return data as { status: "reverted"; manual_deleted: number }
}
