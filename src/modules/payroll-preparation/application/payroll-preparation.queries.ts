import {
  rpcPrenominaClaConfig,
  selectAssignmentScheduleModes,
  selectEntityAnnualHolidays,
  selectEntityHasRotativoPositions,
  selectPrenominaEntries,
  selectPrenominaHolidayEntries,
  selectPrenominaNights,
  selectPrenominaPeriod,
  selectPrenominaPeriodTotals,
  selectPrenominaPeriods,
  selectPrenominaRotationSeats,
  selectRotationExportContext,
} from "../infrastructure/payroll-preparation.repository"
import { claConfigFromEntry } from "../domain/rules"
import type {
  EntityAnnualHoliday,
  PrenominaClaConfig,
  PrenominaHolidayEntry,
  PrenominaNightEntry,
  PrenominaPeriod,
  PrenominaRotationSeat,
  PrenominaStatus,
  PrenominaWorkerEntry,
  RotationExportDayRow,
  RotationExportPositionMeta,
} from "../domain/entities"

/**
 * Prenómina — Casos de uso de CONSULTA (Application).
 */

/** Períodos de la entidad, del más reciente al más antiguo. */
export const fetchPrenominaPeriods = (entityId: string): Promise<PrenominaPeriod[]> =>
  selectPrenominaPeriods(entityId)

/** Total por período (histórico) ya sumado por la base de datos. */
export const fetchPrenominaPeriodTotals = (entityId: string): Promise<Record<string, number>> =>
  selectPrenominaPeriodTotals(entityId)

/** Un período concreto, o nulo si no existe. */
export const fetchPrenominaPeriod = (periodId: string): Promise<PrenominaPeriod | null> =>
  selectPrenominaPeriod(periodId)

/** Registros de trabajador del período (snapshot del mes). */
export const fetchPrenominaEntries = (periodId: string): Promise<PrenominaWorkerEntry[]> =>
  selectPrenominaEntries(periodId)

/** Nocturnidad de los registros indicados, agrupada por registro del período. */
export const fetchPrenominaNights = (
  entryIds: string[]
): Promise<Record<string, PrenominaNightEntry[]>> => selectPrenominaNights(entryIds)

/** Feriados configurados en el Calendario anual de la entidad. */
export const fetchEntityAnnualHolidays = (
  entityId: string,
  year?: number
): Promise<EntityAnnualHoliday[]> => selectEntityAnnualHolidays(entityId, year)

/** Desglose por feriado de los trabajadores en una prenómina adicional. */
export const fetchPrenominaHolidayEntries = (
  periodId: string
): Promise<Record<string, PrenominaHolidayEntry[]>> => selectPrenominaHolidayEntries(periodId)

/**
 * Configuración CLA del Cargo actual del trabajador (Assignment vigente).
 * Autorizada con prenomina.view/manage, no requiere permisos de Plantilla.
 */
export const fetchPrenominaClaConfig = (entryId: string): Promise<PrenominaClaConfig> =>
  rpcPrenominaClaConfig(entryId)

/**
 * Configuración CLA que se muestra al abrir la captura mensual de un trabajador.
 */
export const resolveEntryClaConfig = async (
  entry: PrenominaWorkerEntry,
  periodStatus: PrenominaStatus | null | undefined
): Promise<PrenominaClaConfig> => {
  if (periodStatus === "CERRADA") return claConfigFromEntry(entry)
  try {
    return await rpcPrenominaClaConfig(entry.id)
  } catch {
    return claConfigFromEntry(entry)
  }
}

/** Resumen por plaza (incluye vacantes) de una prenómina de turnos rotativos. */
export const fetchPrenominaRotationSeats = (
  periodId: string
): Promise<PrenominaRotationSeat[]> => selectPrenominaRotationSeats(periodId)

/** Indica si la entidad tiene puestos configurados en modo ROTATIVO. */
export const fetchEntityHasRotativoPositions = (entityId: string): Promise<boolean> =>
  selectEntityHasRotativoPositions(entityId)

/** Modalidad (REGULAR/ROTATIVO) del puesto asociado a cada asignación. */
export const fetchAssignmentScheduleModes = (
  assignmentIds: string[]
): Promise<Record<string, "REGULAR" | "ROTATIVO">> => selectAssignmentScheduleModes(assignmentIds)

/** Metadatos de puestos ROTATIVO y calendario diario («Rotación») para el Excel de Fase E. */
export const fetchRotationExportContext = (
  entityId: string,
  year: number,
  month: number,
  positionIds: string[],
  holidayDates: string[]
): Promise<{
  positions: RotationExportPositionMeta[]
  days: RotationExportDayRow[]
}> => selectRotationExportContext(entityId, year, month, positionIds, holidayDates)

