import type {
  EntityAnnualHoliday,
  PrenominaClaConfig,
  PrenominaHolidayEntry,
  PrenominaNightEntry,
  PrenominaPeriod,
  PrenominaRotationSeat,
  PrenominaWorkerEntry,
} from "./entities"

/**
 * Prenómina — Normalización de filas y respuestas de RPC (Domain, puro).
 */

const toNumberOrNull = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value)

export const normalizePrenominaPeriod = (row: PrenominaPeriod): PrenominaPeriod => ({
  ...row,
  period_type:
    row.period_type === "HOLIDAY"
      ? "HOLIDAY"
      : row.period_type === "ROTATION"
        ? "ROTATION"
        : "REGULAR",
  name: row.name?.trim() || "Prenómina mensual",
  holiday_ids: Array.isArray(row.holiday_ids) ? row.holiday_ids : null,
})

export const normalizeAnnualHoliday = (row: EntityAnnualHoliday): EntityAnnualHoliday => ({
  ...row,
  holiday_year: Number(row.holiday_year),
  notes: row.notes ?? null,
})

export const normalizeHolidayEntry = (row: PrenominaHolidayEntry): PrenominaHolidayEntry => {
  const dailyHours = Number(row.daily_hours ?? 0)
  const dayWeight =
    row.day_weight !== null && row.day_weight !== undefined
      ? Number(row.day_weight)
      : dailyHours <= 0
        ? 0
        : dailyHours <= 4.5
          ? 0.5
          : 1
  return {
    ...row,
    worked: !!row.worked,
    pay_if_not_worked: row.pay_if_not_worked !== false,
    payment_multiplier: Number(row.payment_multiplier) === 2 ? 2 : 1,
    pay_tenure: !!row.pay_tenure,
    tenure_multiplier: Number(row.tenure_multiplier) === 2 ? 2 : 1,
    day_weight: dayWeight,
    daily_hours: dailyHours,
    daily_hours_manual: !!row.daily_hours_manual,
    payable_days: Number(row.payable_days || 0),
    payable_hours: Number(row.payable_hours || 0),
    scale_salary_payment: Number(row.scale_salary_payment || 0),
    tenure_hours: Number(row.tenure_hours || 0),
    tenure_payment: Number(row.tenure_payment || 0),
    total_payment: Number(row.total_payment || 0),
  }
}

export const normalizeWorkerEntry = (row: PrenominaWorkerEntry): PrenominaWorkerEntry => ({
  ...row,
  salary_group_sequence: toNumberOrNull(row.salary_group_sequence),
  salary_scale_amount: toNumberOrNull(row.salary_scale_amount),
  workday_hours: toNumberOrNull(row.workday_hours),
  worked_days: Number(row.worked_days || 0),
  period_active_start: row.period_active_start ?? null,
  period_active_end: row.period_active_end ?? null,
  max_worked_days: toNumberOrNull(row.max_worked_days),
  absence_days_in_period: Number(row.absence_days_in_period || 0),
  proposed_worked_days: Number(row.proposed_worked_days ?? row.worked_days ?? 0),
  worked_days_manual: !!row.worked_days_manual,
  assignment_id: row.assignment_id ?? null,
  worked_hours: Number(row.worked_hours || 0),
  hourly_scale_rate: Number(row.hourly_scale_rate || 0),
  scale_salary_payment: Number(row.scale_salary_payment || 0),
  tenure_years: toNumberOrNull(row.tenure_years),
  tenure_months: toNumberOrNull(row.tenure_months),
  tenure_total_months: toNumberOrNull(row.tenure_total_months),
  tenure_base_amount: toNumberOrNull(row.tenure_base_amount),
  tenure_hourly_rate: Number(row.tenure_hourly_rate || 0),
  tenure_payment: Number(row.tenure_payment || 0),
  has_masters_degree_snapshot: !!row.has_masters_degree_snapshot,
  has_doctorate_degree_snapshot: !!row.has_doctorate_degree_snapshot,
  academic_category:
    row.academic_category === "MASTER" || row.academic_category === "DOCTOR"
      ? row.academic_category
      : null,
  academic_status: row.academic_status || "OK",
  academic_monthly_amount: toNumberOrNull(row.academic_monthly_amount),
  academic_hourly_rate: Number(row.academic_hourly_rate || 0),
  academic_payment: Number(row.academic_payment || 0),
  cla_applied: !!row.cla_applied,
  cla_day_enabled: !!row.cla_day_enabled,
  cla_day_used: !!row.cla_day_used,
  cla_day_hourly_rate: toNumberOrNull(row.cla_day_hourly_rate),
  cla_day_minutes: Number(row.cla_day_minutes || 0),
  cla_day_hours: Number(row.cla_day_hours || 0),
  cla_day_payment: Number(row.cla_day_payment || 0),
  cla_night_enabled: !!row.cla_night_enabled,
  cla_night_used: !!row.cla_night_used,
  cla_night1_start: row.cla_night1_start ?? null,
  cla_night1_end: row.cla_night1_end ?? null,
  cla_night1_hourly_rate: toNumberOrNull(row.cla_night1_hourly_rate),
  cla_night1_minutes: Number(row.cla_night1_minutes || 0),
  cla_night1_hours: Number(row.cla_night1_hours || 0),
  cla_night1_payment: Number(row.cla_night1_payment || 0),
  cla_night2_start: row.cla_night2_start ?? null,
  cla_night2_end: row.cla_night2_end ?? null,
  cla_night2_hourly_rate: toNumberOrNull(row.cla_night2_hourly_rate),
  cla_night2_minutes: Number(row.cla_night2_minutes || 0),
  cla_night2_hours: Number(row.cla_night2_hours || 0),
  cla_night2_payment: Number(row.cla_night2_payment || 0),
  cla_total_payment: Number(row.cla_total_payment || 0),
  night_payment_19_23: Number(row.night_payment_19_23 || 0),
  night_payment_23_07: Number(row.night_payment_23_07 || 0),
  total_night_payment: Number(row.total_night_payment || 0),
  total_payment: Number(row.total_payment || 0),
  holiday_worked: !!row.holiday_worked,
  holiday_pay_if_not_worked: row.holiday_pay_if_not_worked !== false,
  holiday_payment_multiplier: Number(row.holiday_payment_multiplier) === 2 ? 2 : 1,
  holiday_pay_tenure: !!row.holiday_pay_tenure,
  holiday_tenure_multiplier: Number(row.holiday_tenure_multiplier) === 2 ? 2 : 1,
  plaza_number_snapshot: toNumberOrNull(row.plaza_number_snapshot),
  theoretical_shifts: Number(row.theoretical_shifts || 0),
  theoretical_hours: Number(row.theoretical_hours || 0),
  theoretical_holiday_hours: Number(row.theoretical_holiday_hours || 0),
  real_hours: Number(row.real_hours || 0),
  real_holiday_hours: Number(row.real_holiday_hours || 0),
  real_net_hours_override: toNumberOrNull(row.real_net_hours_override),
  net_theoretical_hours: Number(row.net_theoretical_hours || 0),
  net_real_hours: Number(row.net_real_hours || 0),
  normal_hours: Number(row.normal_hours || 0),
  excess_hours: Number(row.excess_hours || 0),
  excess_percent_default:
    row.excess_percent_default !== null && row.excess_percent_default !== undefined
      ? Number(row.excess_percent_default)
      : 25,
  excess_percent_override: toNumberOrNull(row.excess_percent_override),
  excess_percent_applied:
    row.excess_percent_applied !== null && row.excess_percent_applied !== undefined
      ? Number(row.excess_percent_applied)
      : 25,
  excess_payment: Number(row.excess_payment || 0),
  night_manual_override: !!row.night_manual_override,
})

export const normalizeRotationSeat = (row: PrenominaRotationSeat): PrenominaRotationSeat => ({
  ...row,
  plaza_number: Number(row.plaza_number || 0),
  is_vacant: !!row.is_vacant,
  theoretical_shifts: Number(row.theoretical_shifts || 0),
  theoretical_hours: Number(row.theoretical_hours || 0),
  theoretical_holiday_hours: Number(row.theoretical_holiday_hours || 0),
  real_hours: Number(row.real_hours || 0),
  real_holiday_hours: Number(row.real_holiday_hours || 0),
  net_theoretical_hours: Number(row.net_theoretical_hours || 0),
  net_real_hours: Number(row.net_real_hours || 0),
  excess_hours: Number(row.excess_hours || 0),
  difference_hours: Number(row.difference_hours || 0),
})

export const normalizeNightEntry = (row: PrenominaNightEntry): PrenominaNightEntry => ({
  ...row,
  nights_worked: Number(row.nights_worked || 0),
  hours_19_23_per_night: Number(row.hours_19_23_per_night || 0),
  hours_23_07_per_night: Number(row.hours_23_07_per_night || 0),
  payment_19_23: Number(row.payment_19_23 || 0),
  payment_23_07: Number(row.payment_23_07 || 0),
  total_payment: Number(row.total_payment || 0),
})

/** Respuesta de la RPC `prenomina_cla_config` (configuración CLA del Cargo vigente). */
export const normalizeClaConfig = (raw: Record<string, unknown> | null): PrenominaClaConfig => {
  const data = raw || {}
  const num = (value: unknown): number | null =>
    value === null || value === undefined ? null : Number(value)
  return {
    applicable: !!data.applicable,
    day_enabled: !!data.day_enabled,
    day_rate: num(data.day_rate),
    night_enabled: !!data.night_enabled,
    night1_start: (data.night1_start as string) ?? null,
    night1_end: (data.night1_end as string) ?? null,
    night1_rate: num(data.night1_rate),
    night2_start: (data.night2_start as string) ?? null,
    night2_end: (data.night2_end as string) ?? null,
    night2_rate: num(data.night2_rate),
  }
}
