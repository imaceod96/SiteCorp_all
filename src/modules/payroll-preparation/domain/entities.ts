/**
 * Prenómina — Entidades y contratos de datos (Domain).
 *
 * PRENÓMINA es la preparación MENSUAL del pago de los trabajadores activos de una entidad.
 * Es un módulo INDEPENDIENTE de los Movimientos de Nómina (`@/domains/payroll-movements`):
 * aquí no se registran altas/bajas/reubicaciones, sino la captura y el cálculo del mes.
 *
 * Conceptos del período: Salario Escala + Antigüedad + Categoría académica + Nocturnidad + CLA.
 *   · Nocturnidad → tramos fijos 19:00–23:00 / 23:00–07:00 (`prenomina_night_entries`).
 *   · CLA         → tarifas por hora del Cargo (diurno + dos tramos nocturnos configurables)
 *                   × minutos capturados por trabajador.
 *
 * Estas interfaces describen EXACTAMENTE las columnas y los contratos actuales de la base de
 * datos y de las RPC `prenomina_*`: no se añade, renombra ni elimina ningún campo.
 */

/** Estado del período mensual. Sólo dos estados posibles, como en la base de datos. */
export type PrenominaStatus = "BORRADOR" | "CERRADA"

/** Tipo de prenómina: ordinaria mensual, adicional de días feriados o turnos rotativos. */
export type PrenominaPeriodType = "REGULAR" | "HOLIDAY" | "ROTATION"

/** Período de prenómina de una entidad (ordinario o adicional de feriados). */
export interface PrenominaPeriod {
  id: string
  organization_entity_id: string
  period_year: number
  period_month: number
  period_type: PrenominaPeriodType
  name: string
  holiday_ids: string[] | null
  status: PrenominaStatus
  created_at: string
  closed_at: string | null
}

/** Día feriado configurado en Ajustes -> Calendario anual de la entidad. */
export interface EntityAnnualHoliday {
  id: string
  company_client_id: string
  organization_entity_id: string
  holiday_year: number
  holiday_date: string
  name: string
  notes: string | null
  created_at: string
  updated_at: string
}

/** Datos para crear o editar un día feriado del calendario anual. */
export interface EntityAnnualHolidayInput {
  holiday_date: string
  name: string
  notes?: string | null
}

/** Desglose calculado por día feriado dentro de una prenómina adicional. */
export interface PrenominaHolidayEntry {
  id: string
  period_id: string
  worker_entry_id: string
  organization_entity_id: string
  holiday_id: string | null
  holiday_date: string
  holiday_name_snapshot: string
  worked: boolean
  pay_if_not_worked: boolean
  payment_multiplier: 1 | 2
  pay_tenure: boolean
  tenure_multiplier: 1 | 2
  day_weight: number
  daily_hours: number
  daily_hours_manual?: boolean
  payable_days: number
  payable_hours: number
  scale_salary_payment: number
  tenure_hours: number
  tenure_payment: number
  total_payment: number
}

/** Ajuste general de días feriados por trabajador dentro de una prenómina adicional. */
export interface PrenominaHolidayConfigInput {
  worked: boolean
  payIfNotWorked: boolean
  paymentMultiplier: 1 | 2
  payTenure: boolean
  tenureMultiplier: 1 | 2
}

/** Registro de un trabajador en el período, con sus snapshots y sus importes congelados. */
export interface PrenominaWorkerEntry {
  id: string
  period_id: string
  organization_entity_id: string
  worker_id: string
  worker_name_snapshot: string
  identification_snapshot: string | null
  area_name_snapshot: string | null
  job_name_snapshot: string | null
  position_name_snapshot: string | null
  salary_group_id: string | null
  salary_group_sequence: number | null
  salary_scale_id: string | null
  salary_scale_amount: number | null
  salary_currency: string | null
  workday_hours: number | null
  worked_days: number
  period_active_start?: string | null
  period_active_end?: string | null
  max_worked_days?: number | null
  absence_days_in_period?: number
  proposed_worked_days?: number
  worked_days_manual?: boolean
  assignment_id?: string | null
  worked_hours: number
  hourly_scale_rate: number
  scale_salary_payment: number
  // Antigüedad
  employment_start_date_snapshot: string | null
  tenure_reference_date: string | null
  tenure_years: number | null
  tenure_months: number | null
  tenure_total_months: number | null
  tenure_band_id: string | null
  tenure_band_label: string | null
  tenure_base_amount: number | null
  tenure_hourly_rate: number
  tenure_payment: number
  tenure_status: string
  // Pago por categoría académica (Máster / Doctor) — snapshot del período
  has_masters_degree_snapshot: boolean
  has_doctorate_degree_snapshot: boolean
  academic_category: "MASTER" | "DOCTOR" | null
  academic_status: string
  academic_monthly_amount: number | null
  academic_hourly_rate: number
  academic_payment: number
  // CLA — Condiciones Laborales Anormales (snapshot por trabajador del período)
  cla_applied: boolean
  cla_day_enabled: boolean
  cla_day_used: boolean
  cla_day_hourly_rate: number | null
  cla_day_minutes: number
  cla_day_hours: number
  cla_day_payment: number
  cla_night_enabled: boolean
  cla_night_used: boolean
  cla_night1_start: string | null
  cla_night1_end: string | null
  cla_night1_hourly_rate: number | null
  cla_night1_minutes: number
  cla_night1_hours: number
  cla_night1_payment: number
  cla_night2_start: string | null
  cla_night2_end: string | null
  cla_night2_hourly_rate: number | null
  cla_night2_minutes: number
  cla_night2_hours: number
  cla_night2_payment: number
  cla_total_payment: number
  night_payment_19_23: number
  night_payment_23_07: number
  total_night_payment: number
  total_payment: number
  // Ajuste general en prenómina de días feriados
  holiday_worked?: boolean
  holiday_pay_if_not_worked?: boolean
  holiday_payment_multiplier?: 1 | 2
  holiday_pay_tenure?: boolean
  holiday_tenure_multiplier?: 1 | 2
  // Campos de prenómina de turnos rotativos (period_type = 'ROTATION')
  plaza_number_snapshot?: number | null
  theoretical_shifts?: number
  theoretical_hours?: number
  theoretical_holiday_hours?: number
  real_hours?: number
  real_holiday_hours?: number
  real_net_hours_override?: number | null
  net_theoretical_hours?: number
  net_real_hours?: number
  normal_hours?: number
  excess_hours?: number
  excess_percent_default?: number
  excess_percent_override?: number | null
  excess_percent_applied?: number
  excess_payment?: number
  night_manual_override?: boolean
  /** Modalidad del puesto (enriquecida en memoria para prenómina de feriados). */
  position_schedule_mode?: "REGULAR" | "ROTATIVO" | null
}

/** Resumen congelado o en borrador por plaza (incluye plazas VACANTE) en prenómina de turnos rotativos. */
export interface PrenominaRotationSeat {
  id: string
  period_id: string
  organization_entity_id: string
  position_id: string
  position_name_snapshot: string | null
  plaza_number: number
  worker_entry_id: string | null
  assignment_id: string | null
  worker_id: string | null
  worker_name_snapshot: string | null
  is_vacant: boolean
  theoretical_shifts: number
  theoretical_hours: number
  theoretical_holiday_hours: number
  real_hours: number
  real_holiday_hours: number
  net_theoretical_hours: number
  net_real_hours: number
  excess_hours: number
  difference_hours: number
  created_at?: string
  updated_at?: string
}

/** Registro de nocturnidad de un trabajador en el período. */
export interface PrenominaNightEntry {
  id: string
  worker_entry_id: string
  start_time: string
  end_time: string
  nights_worked: number
  hours_19_23_per_night: number
  hours_23_07_per_night: number
  payment_19_23: number
  payment_23_07: number
  total_payment: number
}

/**
 * Configuración CLA del Cargo ACTUAL del trabajador (para la captura mensual).
 * Se resuelve desde el Assignment/Puesto vigente (RPC `prenomina_cla_config`) o,
 * en períodos CERRADOS, desde el snapshot del propio registro.
 */
export interface PrenominaClaConfig {
  applicable: boolean
  day_enabled: boolean
  day_rate: number | null
  night_enabled: boolean
  night1_start: string | null
  night1_end: string | null
  night1_rate: number | null
  night2_start: string | null
  night2_end: string | null
  night2_rate: number | null
}

/** Tramo de versión de rotación vigente dentro del mes exportado (Fase E). */
export interface RotationExportVersionSegment {
  from_date: string
  to_date: string
  shift_start_time: string | null
  shift_end_time: string | null
  authorized_quantity: number
}

/** Metadatos de cabecera de un bloque de puesto ROTATIVO en el Excel de prenómina de turnos (Fase E). */
export interface RotationExportPositionMeta {
  position_id: string
  position_name: string
  job_name: string | null
  area_name: string | null
  shift_start_time: string | null
  shift_end_time: string | null
  authorized_quantity: number
  covered_count: number
  month_shift_hours?: number | null
  version_segments?: RotationExportVersionSegment[]
}

/** Fila diaria de la hoja «Rotación» en el Excel de prenómina de turnos (Fase E). */
export interface RotationExportDayRow {
  position_id: string
  position_name: string
  shift_date: string
  start_time: string | null
  end_time: string | null
  theoretical_plaza: number | null
  worker_name: string | null
  hours_in_month: number
  is_manual: boolean
  is_holiday: boolean
  is_uncovered: boolean
}

/** Metadatos de la exportación a Excel del período. */
export interface PrenominaExportMeta {
  entityName: string
  year: number
  month: number
  status: string
  generatedAt: Date
  periodType?: PrenominaPeriodType
  periodName?: string
  holidaysByEntry?: Record<string, PrenominaHolidayEntry[]>
  rotationSeats?: PrenominaRotationSeat[]
  rotationPositions?: RotationExportPositionMeta[]
  rotationDays?: RotationExportDayRow[]
}

/** Horario nocturno tal y como se captura en el diálogo (aún sin normalizar). */
export interface PrenominaNightInput {
  id: string | null
  start: string
  end: string
  nights: number
}

/** Captura CLA de un trabajador (minutos enteros por modalidad). */
export interface PrenominaClaInput {
  applied: boolean
  dayUsed: boolean
  dayMinutes: number
  nightUsed: boolean
  night1Minutes: number
  night2Minutes: number
}
