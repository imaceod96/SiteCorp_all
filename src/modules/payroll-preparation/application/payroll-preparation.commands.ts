import {
  deleteEntityAnnualHoliday,
  insertEntityAnnualHoliday,
  rpcClosePrenominaPeriod,
  rpcCreatePrenominaPeriod,
  rpcDeletePrenominaNight,
  rpcDeletePrenominaPeriod,
  rpcRefreshPrenominaWorkers,
  rpcReopenPrenominaPeriod,
  rpcResetPrenominaRotationNights,
  rpcSavePrenominaCla,
  rpcSavePrenominaHolidayEntries,
  rpcSavePrenominaInputs,
  rpcSavePrenominaNight,
  rpcSavePrenominaRotationOverrides,
  updateEntityAnnualHoliday,
} from "../infrastructure/payroll-preparation.repository"
import type {
  EntityAnnualHoliday,
  EntityAnnualHolidayInput,
  PrenominaHolidayConfigInput,
  PrenominaPeriodType,
} from "../domain/entities"

/**
 * Prenómina — Casos de uso de ESCRITURA (Application).
 */

/** Abre (o crea) un período de prenómina (ordinario o adicional de feriados). */
export const createPrenominaPeriod = (
  entityId: string,
  year: number,
  month: number,
  options?: {
    periodType?: PrenominaPeriodType
    name?: string
    holidayIds?: string[] | null
  }
): Promise<string> => rpcCreatePrenominaPeriod(entityId, year, month, options)

/** Añade los trabajadores activos que falten y refresca los snapshots del período. */
export const refreshPrenominaWorkers = (periodId: string): Promise<number> =>
  rpcRefreshPrenominaWorkers(periodId)

/** Guarda los días trabajados y los datos base capturados del trabajador. */
export const savePrenominaInputs = (
  entryId: string,
  workedDays: number,
  salaryScaleAmount: number | null,
  workdayHours: number | null
): Promise<void> => rpcSavePrenominaInputs(entryId, workedDays, salaryScaleAmount, workdayHours)

/** Guarda los ajustes de días feriados de un trabajador en una prenómina adicional. */
export const savePrenominaHolidayEntries = (
  entryId: string,
  items: Array<{
    id: string
    worked: boolean
    pay_if_not_worked: boolean
    payment_multiplier: 1 | 2
    pay_tenure: boolean
    tenure_multiplier: 1 | 2
    daily_hours?: number
  }>
): Promise<void> => rpcSavePrenominaHolidayEntries(entryId, items)

/** Crea un día feriado en el calendario anual de la entidad. */
export const createEntityAnnualHoliday = (
  entityId: string,
  input: EntityAnnualHolidayInput
): Promise<EntityAnnualHoliday> => insertEntityAnnualHoliday(entityId, input)

/** Actualiza un día feriado del calendario anual de la entidad. */
export const editEntityAnnualHoliday = (
  holidayId: string,
  input: EntityAnnualHolidayInput
): Promise<EntityAnnualHoliday> => updateEntityAnnualHoliday(holidayId, input)

/** Elimina un día feriado del calendario anual de la entidad. */
export const removeEntityAnnualHoliday = (holidayId: string): Promise<void> =>
  deleteEntityAnnualHoliday(holidayId)

/** Guarda la captura CLA (minutos por modalidad del Cargo). */
export const savePrenominaCla = (
  entryId: string,
  applied: boolean,
  dayUsed: boolean,
  dayMinutes: number,
  nightUsed: boolean,
  night1Minutes: number,
  night2Minutes: number
): Promise<void> =>
  rpcSavePrenominaCla(
    entryId,
    applied,
    dayUsed,
    dayMinutes,
    nightUsed,
    night1Minutes,
    night2Minutes
  )

/** Crea o actualiza un horario nocturno del trabajador. */
export const savePrenominaNight = (
  entryId: string,
  nightId: string | null,
  start: string,
  end: string,
  nights: number
): Promise<string> => rpcSavePrenominaNight(entryId, nightId, start, end, nights)

/** Elimina un horario nocturno del trabajador. */
export const deletePrenominaNight = (nightId: string): Promise<void> =>
  rpcDeletePrenominaNight(nightId)

/** Cierra el período: pasa a CERRADA y congela la captura. */
export const closePrenominaPeriod = (periodId: string): Promise<void> =>
  rpcClosePrenominaPeriod(periodId)

/** Reabre el período: vuelve a BORRADOR. */
export const reopenPrenominaPeriod = (periodId: string): Promise<void> =>
  rpcReopenPrenominaPeriod(periodId)

/** Elimina el período completo de prenómina (exclusivo para superadministrador). */
export const deletePrenominaPeriod = (periodId: string): Promise<void> =>
  rpcDeletePrenominaPeriod(periodId)

/** Guarda ajustes manuales (% exceso y/o horas reales netas) de una fila ROTATION. */
export const savePrenominaRotationOverrides = (
  entryId: string,
  excessPercentOverride: number | null,
  realNetHoursOverride: number | null
): Promise<void> =>
  rpcSavePrenominaRotationOverrides(entryId, excessPercentOverride, realNetHoursOverride)

/** Restaura la nocturnidad automática calculada desde los turnos reales del mes (ROTATION). */
export const resetPrenominaRotationNights = (entryId: string): Promise<void> =>
  rpcResetPrenominaRotationNights(entryId)
