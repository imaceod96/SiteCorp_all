/**
 * PRENÓMINA — Punto de entrada del dominio (Application / Domain / Infrastructure).
 *
 * Preparación MENSUAL del pago de los trabajadores activos: períodos, captura por trabajador,
 * Nocturnidad, CLA, antigüedad, categoría académica y exportación a Excel.
 *
 * Es un dominio INDEPENDIENTE de los Movimientos de Nómina (`@/domains/payroll-movements`):
 *   · Movimientos de Nómina → hechos laborales (alta, baja, reubicación) y su documento.
 *   · Prenómina           → captura y cálculo del mes, con sus propios períodos y estados.
 *
 * Los nombres públicos se conservan respecto de la etapa anterior (`@/lib/prenomina`), así que
 * las pantallas y el diálogo sólo cambian la ruta de importación.
 *
 * El cálculo DEFINITIVO vive en la base de datos (RPC `prenomina_*`); las reglas de
 * `domain/rules.ts` son su espejo exacto para previsualizar y exportar.
 */

// ---------------------------------------------------------------------------
// Domain — reglas, cálculos, formato y validaciones puras
// ---------------------------------------------------------------------------

export {
  MONTHLY_SALARY_HOURS_DIVISOR,
  NIGHT_RATE_19_23,
  NIGHT_RATE_23_07,
  PRENOMINA_STATUS_LABELS,
  PRENOMINA_TYPE_LABELS,
  MONTH_LABELS,
  isPeriodClosed,
  canViewPrenomina,
  canManagePrenomina,
  canDeletePrenominaPeriod,
  claConfigFromEntry,
  computeNightOverlapHours,
  computeNightPreview,
  computeClaPreview,
  computeEntryPreview,
  getDaysInMonth,
  computeMaxWorkedDaysInPeriod,
  validateWorkedDays,
  validateNightInput,
  validateClaMinutes,
  deletedNightIds,
  isEntryExcludedByExpiredContract,
  getHolidaysInMonth,
  canCreateHolidayPrenominaInMonth,
  countUncoveredHolidaysInMonth,
  formatMissingHolidayPrenominaWarning,
  isHolidayEntryPayable,
  isWorkerIncludedInHolidayExcel,
  computeHolidayConfigPreview,
  buildStandardCubaHolidaysForYear,
  computeRotationEntryPreview,
  splitRotationShiftSegments,
  computeRotationNightsFromShifts,
  validateRotationOverrides,
  computeWeightedScaleSalary,
  formatMissingRotationPrenominaWarning,
  ROTATION_HOLIDAY_DAYS_LABEL,
  formatRotationMissingHolidayWarning,
} from "./domain/rules"

export {
  formatMoney,
  formatMoneyWithCurrency,
  formatHours,
  formatMinutes,
  formatMinutesToHours,
  formatDecimalInput,
  parseDecimalInput,
  parseIntegerInput,
  formatTenureLabel,
  formatDateDMY,
} from "./domain/formatters"

export type {
  NightOverlapHours,
  NightPreview,
  ClaPreviewInput,
  ClaPreview,
  EntryPreview,
  ExpiredContractAlertRef,
  HolidayConfigPreview,
  RotationEntryPreviewInput,
  RotationEntryPreview,
  RotationShiftSegment,
} from "./domain/rules"

export type {
  PrenominaStatus,
  PrenominaPeriodType,
  PrenominaPeriod,
  EntityAnnualHoliday,
  EntityAnnualHolidayInput,
  PrenominaHolidayEntry,
  PrenominaHolidayConfigInput,
  PrenominaWorkerEntry,
  PrenominaRotationSeat,
  PrenominaNightEntry,
  PrenominaClaConfig,
  PrenominaExportMeta,
  PrenominaNightInput,
  PrenominaClaInput,
  RotationExportPositionMeta,
  RotationExportVersionSegment,
  RotationExportDayRow,
} from "./domain/entities"

// ---------------------------------------------------------------------------
// Application — casos de uso
// ---------------------------------------------------------------------------

export {
  fetchPrenominaPeriods,
  fetchPrenominaPeriodTotals,
  fetchPrenominaPeriod,
  fetchPrenominaEntries,
  fetchPrenominaNights,
  fetchEntityAnnualHolidays,
  fetchPrenominaHolidayEntries,
  fetchPrenominaClaConfig,
  resolveEntryClaConfig,
  fetchPrenominaRotationSeats,
  fetchEntityHasRotativoPositions,
  fetchAssignmentScheduleModes,
  fetchRotationExportContext,
} from "./application/payroll-preparation.queries"

export {
  createPrenominaPeriod,
  refreshPrenominaWorkers,
  savePrenominaInputs,
  savePrenominaHolidayEntries,
  createEntityAnnualHoliday,
  editEntityAnnualHoliday,
  removeEntityAnnualHoliday,
  savePrenominaCla,
  savePrenominaNight,
  deletePrenominaNight,
  closePrenominaPeriod,
  reopenPrenominaPeriod,
  deletePrenominaPeriod,
  savePrenominaRotationOverrides,
  resetPrenominaRotationNights,
} from "./application/payroll-preparation.commands"

// ---------------------------------------------------------------------------
// Infrastructure — exportación a Excel (mismo libro y mismos importes)
// ---------------------------------------------------------------------------

export {
  PRENOMINA_EXPORT_HEADERS,
  HOLIDAY_PRENOMINA_EXPORT_HEADERS,
  ROTATION_PRENOMINA_EXPORT_HEADERS,
  ROTATION_SHEET_HEADERS,
  buildPrenominaFileName,
  buildPrenominaWorkbookBlob,
  savePrenominaExcelBlob,
} from "./infrastructure/payroll-preparation.workbook"
