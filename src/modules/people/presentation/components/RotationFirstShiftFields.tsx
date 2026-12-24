import * as React from "react"
import { Label } from "@/shared/components/ui/label"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import {
  computeNextShiftDates,
  computeShiftDurationHours,
  formatHoursValue,
  isTimeWithinShiftWindow,
  normalizeScheduleTime,
  proposeFirstFreePlaza,
} from "@/modules/organization-structure"
import { formatIsoDateToDisplay } from "@/utils/cuba-date"
import { fetchPositionRotationOccupancy } from "../../infrastructure/staffing.repository"
import type {
  RotationFirstShiftValue,
  RotationPositionMeta,
} from "./rotation-first-shift.utils"

interface RotationFirstShiftFieldsProps {
  position: RotationPositionMeta | null | undefined
  assignmentStartDate: string | null | undefined
  value: RotationFirstShiftValue
  onChange: (next: RotationFirstShiftValue) => void
  disabled?: boolean
}

/**
 * Campos de plaza y primer turno para puestos ROTATIVO (A6 / A9).
 * Sólo se renderiza cuando el puesto seleccionado tiene modalidad `ROTATIVO`.
 */
export const RotationFirstShiftFields: React.FC<RotationFirstShiftFieldsProps> = ({
  position,
  assignmentStartDate,
  value,
  onChange,
  disabled = false,
}) => {
  const isRotativo = position?.schedule_mode === "ROTATIVO"
  const positionId = position?.id ?? ""
  const maxPlaza = position?.authorized_quantity ?? 1
  const shiftStart = position?.shift_start_time ? normalizeScheduleTime(position.shift_start_time) : ""
  const shiftEnd = position?.shift_end_time ? normalizeScheduleTime(position.shift_end_time) : ""
  const shiftDuration =
    shiftStart && shiftEnd ? computeShiftDurationHours(shiftStart, shiftEnd) : null

  const [occupiedPlazas, setOccupiedPlazas] = React.useState<number[]>([])
  const [takenDates, setTakenDates] = React.useState<string[]>([])

  React.useEffect(() => {
    if (!isRotativo || !positionId) {
      setOccupiedPlazas([])
      setTakenDates([])
      return
    }
    let cancelled = false
    fetchPositionRotationOccupancy(positionId)
      .then((occ) => {
        if (cancelled) return
        setOccupiedPlazas(occ.occupiedPlazas)
        setTakenDates(occ.takenFirstShiftDates)

        const proposed = proposeFirstFreePlaza(maxPlaza, occ.occupiedPlazas)
        if (!value.plazaNumber && proposed !== null) {
          onChange({
            plazaNumber: String(proposed),
            firstShiftDate: value.firstShiftDate || (assignmentStartDate ?? "").slice(0, 10),
            firstShiftTime: value.firstShiftTime || shiftStart,
          })
        } else if (!value.firstShiftTime && shiftStart) {
          onChange({
            ...value,
            firstShiftTime: shiftStart,
          })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOccupiedPlazas([])
          setTakenDates([])
        }
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRotativo, positionId, maxPlaza, shiftStart])

  const previewDates = React.useMemo(
    () =>
      isRotativo && value.firstShiftDate
        ? computeNextShiftDates(value.firstShiftDate, maxPlaza, 5)
        : [],
    [isRotativo, value.firstShiftDate, maxPlaza]
  )

  if (!isRotativo) return null

  const plazaNum = Number(value.plazaNumber)
  const plazaConflict =
    Number.isInteger(plazaNum) && plazaNum > 0 && occupiedPlazas.includes(plazaNum)
  const dateConflict =
    !!value.firstShiftDate && takenDates.includes(value.firstShiftDate.slice(0, 10))
  const timeOutsideWindow =
    !!value.firstShiftTime &&
    !!shiftStart &&
    !!shiftEnd &&
    !isTimeWithinShiftWindow(value.firstShiftTime, shiftStart, shiftEnd)

  return (
    <div className="space-y-3 rounded-xl border border-sitecorp-primary/30 bg-sitecorp-primary/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-sitecorp-primary">
          Turno rotativo: plaza y primer turno
        </p>
        {shiftStart && shiftEnd && (
          <span className="text-xs text-muted-foreground">
            Ventana {shiftStart}–{shiftEnd}
            {shiftDuration !== null ? ` (${formatHoursValue(shiftDuration)} h)` : ""}
          </span>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label className="text-xs">Plaza asignada *</Label>
          <SiteCorpInput
            type="number"
            min={1}
            max={maxPlaza}
            value={value.plazaNumber}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, plazaNumber: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">De 1 a {maxPlaza}</p>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Fecha primer turno *</Label>
          <SiteCorpInput
            type="date"
            min={assignmentStartDate ? assignmentStartDate.slice(0, 10) : undefined}
            value={value.firstShiftDate}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, firstShiftDate: e.target.value })}
          />
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Hora primer turno *</Label>
          <SiteCorpInput
            type="time"
            value={value.firstShiftTime}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, firstShiftTime: e.target.value })}
          />
        </div>
      </div>

      {plazaConflict && (
        <SiteCorpAlert type="warning">
          La plaza {plazaNum} ya está ocupada por otro trabajador en este puesto.
        </SiteCorpAlert>
      )}
      {dateConflict && (
        <SiteCorpAlert type="warning">
          Ya existe otro trabajador con el mismo día de primer turno (
          {formatIsoDateToDisplay(value.firstShiftDate)}).
        </SiteCorpAlert>
      )}
      {timeOutsideWindow && (
        <SiteCorpAlert type="danger">
          La hora debe estar dentro de la ventana del turno ({shiftStart}–{shiftEnd}).
        </SiteCorpAlert>
      )}

      {previewDates.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Próximos 5 turnos teóricos: {previewDates.map((date) => formatIsoDateToDisplay(date)).join(" · ")}
        </p>
      )}
    </div>
  )
}
