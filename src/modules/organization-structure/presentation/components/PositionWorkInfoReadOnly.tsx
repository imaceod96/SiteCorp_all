import * as React from "react"
import { cn } from "@/lib/utils"
import type {
  PositionScheduleMode,
  PositionScheduleSegment,
} from "@/modules/organization-structure/domain/entities"
import {
  NO_WORK_INFO_LABEL,
  SCHEDULE_MODE_LABELS,
} from "@/modules/organization-structure/domain/rules"
import { computeShiftDurationHours } from "@/modules/organization-structure/domain/positions.rules"
import {
  formatBreak,
  formatHoursValue,
  formatJornada,
  formatScheduleByDay,
  formatShiftScheduleText,
} from "@/modules/organization-structure/domain/formatters"

interface PositionWorkInfoReadOnlyProps {
  workLocation?: string | null
  dailyHours?: number | null
  weeklyHours?: number | null
  monthlyHours?: number | null
  breakMinutes?: number | null
  scheduleNotes?: string | null
  scheduleMode?: PositionScheduleMode | null
  shiftStartTime?: string | null
  shiftEndTime?: string | null
  excessPercent?: number | null
  segments?: PositionScheduleSegment[]
  title?: string
  className?: string
}

/**
 * Información laboral del Puesto en modo solo lectura (Fase 11A.3).
 */
export const PositionWorkInfoReadOnly = ({
  workLocation,
  dailyHours,
  weeklyHours,
  monthlyHours,
  breakMinutes,
  scheduleNotes,
  scheduleMode,
  shiftStartTime,
  shiftEndTime,
  excessPercent,
  segments,
  title = "Información del puesto (solo lectura)",
  className,
}: PositionWorkInfoReadOnlyProps) => {
  const mode: PositionScheduleMode = scheduleMode ?? "REGULAR"
  const isRotativo = mode === "ROTATIVO"

  const jornada = formatJornada({
    schedule_mode: mode,
    daily_hours: dailyHours ?? null,
    weekly_hours: weeklyHours ?? null,
    monthly_hours: monthlyHours ?? null,
  })
  const descanso = formatBreak(breakMinutes ?? null)
  const byDay = React.useMemo(() => formatScheduleByDay(segments), [segments])
  const computedShiftHours = React.useMemo(
    () => (isRotativo ? computeShiftDurationHours(shiftStartTime, shiftEndTime) : null),
    [isRotativo, shiftStartTime, shiftEndTime]
  )
  const shiftSummary = React.useMemo(
    () =>
      isRotativo
        ? formatShiftScheduleText({
            schedule_mode: mode,
            shift_start_time: shiftStartTime ?? null,
            shift_end_time: shiftEndTime ?? null,
          })
        : null,
    [isRotativo, mode, shiftStartTime, shiftEndTime]
  )

  return (
    <div className={cn("rounded-xl border border-border bg-muted/30 p-3", className)}>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </p>
      <dl className="grid gap-3 sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted-foreground">Lugar de trabajo</dt>
          <dd className="text-sm text-ink">{workLocation || NO_WORK_INFO_LABEL}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Jornada</dt>
          <dd className="text-sm text-ink">{jornada || NO_WORK_INFO_LABEL}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Descanso</dt>
          <dd className="text-sm text-ink">{descanso || NO_WORK_INFO_LABEL}</dd>
        </div>
        {isRotativo && (
          <>
            <div>
              <dt className="text-xs text-muted-foreground">Modalidad</dt>
              <dd className="text-sm font-medium text-ink">
                {SCHEDULE_MODE_LABELS[mode]}
                {computedShiftHours !== null ? ` (${formatHoursValue(computedShiftHours)} h/turno)` : ""}
              </dd>
            </div>
            {excessPercent != null && (
              <div>
                <dt className="text-xs text-muted-foreground">% por exceso</dt>
                <dd className="text-sm text-ink">{formatHoursValue(excessPercent)}%</dd>
              </div>
            )}
          </>
        )}
        <div className="sm:col-span-3">
          <dt className="text-xs text-muted-foreground">
            {isRotativo ? "Horario del turno" : "Horario habitual"}
          </dt>
          <dd className="text-sm text-ink">
            {isRotativo ? (
              shiftSummary || scheduleNotes || NO_WORK_INFO_LABEL
            ) : byDay.length === 0 ? (
              NO_WORK_INFO_LABEL
            ) : (
              <ul className="space-y-0.5">
                {byDay.map((row) => (
                  <li key={row.day}>
                    <span className="font-medium">{row.day}</span>{" "}
                    <span className="text-muted-foreground">{row.ranges}</span>
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        {scheduleNotes && (
          <div className="sm:col-span-3">
            <dt className="text-xs text-muted-foreground">Observaciones del horario</dt>
            <dd className="text-sm text-ink">{scheduleNotes}</dd>
          </div>
        )}
      </dl>
    </div>
  )
}

export default PositionWorkInfoReadOnly
