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
  proposePlazaForFirstShiftDate,
  resolveOvernightShiftRealDate,
  type RotationVersionEntry,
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
  /** Al corregir una asignación existente, excluye la propia fila del chequeo de conflictos. */
  excludeAssignmentId?: string | null
  /** Si es true, conserva la plaza inicial mientras no cambie la fecha del primer turno. */
  preserveInitialPlaza?: boolean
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
  excludeAssignmentId = null,
  preserveInitialPlaza = false,
}) => {
  const isRotativo = position?.schedule_mode === "ROTATIVO"
  const positionId = position?.id ?? ""
  const maxPlaza = position?.authorized_quantity ?? 1
  const shiftStart = position?.shift_start_time ? normalizeScheduleTime(position.shift_start_time) : ""
  const shiftEnd = position?.shift_end_time ? normalizeScheduleTime(position.shift_end_time) : ""
  const shiftDuration =
    shiftStart && shiftEnd ? computeShiftDurationHours(shiftStart, shiftEnd) : null
  const isOvernightShift = Boolean(shiftStart && shiftEnd && shiftEnd < shiftStart)

  const [occupancyLoaded, setOccupancyLoaded] = React.useState(false)
  const [occupiedPlazas, setOccupiedPlazas] = React.useState<number[]>([])
  const [takenDates, setTakenDates] = React.useState<string[]>([])
  const [versions, setVersions] = React.useState<RotationVersionEntry[]>([])
  const [proposalWarning, setProposalWarning] = React.useState<string | null>(null)

  const plazaTouchedRef = React.useRef(false)
  const preservedDateRef = React.useRef<string | null>(
    preserveInitialPlaza && value.plazaNumber ? (value.firstShiftDate || "").slice(0, 10) : null
  )
  const valueRef = React.useRef(value)
  valueRef.current = value
  const onChangeRef = React.useRef(onChange)
  onChangeRef.current = onChange

  React.useEffect(() => {
    plazaTouchedRef.current = false
    preservedDateRef.current =
      preserveInitialPlaza && valueRef.current.plazaNumber
        ? (valueRef.current.firstShiftDate || "").slice(0, 10)
        : null
    setProposalWarning(null)
  }, [positionId, excludeAssignmentId, preserveInitialPlaza])

  React.useEffect(() => {
    if (!isRotativo || !positionId) {
      setOccupancyLoaded(false)
      setOccupiedPlazas([])
      setTakenDates([])
      setVersions([])
      setProposalWarning(null)
      return
    }
    let cancelled = false
    setOccupancyLoaded(false)
    fetchPositionRotationOccupancy(positionId, excludeAssignmentId)
      .then((occ) => {
        if (cancelled) return
        setOccupiedPlazas(occ.occupiedPlazas)
        setTakenDates(occ.takenFirstShiftDates)
        setVersions(occ.versions)
        setOccupancyLoaded(true)

        if (!valueRef.current.firstShiftTime && shiftStart) {
          onChangeRef.current({
            ...valueRef.current,
            firstShiftTime: shiftStart,
          })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOccupiedPlazas([])
          setTakenDates([])
          setVersions([])
          setOccupancyLoaded(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [isRotativo, positionId, shiftStart, excludeAssignmentId])

  // Propone la plaza teórica únicamente cuando ya hay `firstShiftDate` y RRHH no la ha editado a mano.
  React.useEffect(() => {
    if (!isRotativo || !occupancyLoaded) return
    const normalizedDate = value.firstShiftDate.trim().slice(0, 10)
    if (!normalizedDate) {
      setProposalWarning(null)
      return
    }
    if (plazaTouchedRef.current) return
    if (preservedDateRef.current !== null && normalizedDate === preservedDateRef.current) {
      return
    }
    // Si la fecha cambió respecto a la guardada originalmente, liberamos la preservación inicial.
    if (preservedDateRef.current !== null && normalizedDate !== preservedDateRef.current) {
      preservedDateRef.current = null
    }

    const proposal = proposePlazaForFirstShiftDate({
      authorizedQuantity: maxPlaza,
      versions,
      firstShiftDate: normalizedDate,
      occupiedPlazas,
    })
    setProposalWarning(proposal.fallbackWarning)
    const nextPlazaStr = proposal.plaza !== null ? String(proposal.plaza) : ""
    if (valueRef.current.plazaNumber !== nextPlazaStr) {
      onChangeRef.current({
        ...valueRef.current,
        plazaNumber: nextPlazaStr,
      })
    }
  }, [isRotativo, occupancyLoaded, value.firstShiftDate, maxPlaza, versions, occupiedPlazas])

  const previewDates = React.useMemo(
    () =>
      isRotativo && value.firstShiftDate
        ? computeNextShiftDates(value.firstShiftDate, maxPlaza, 5)
        : [],
    [isRotativo, value.firstShiftDate, maxPlaza]
  )

  const overnightRealDate = React.useMemo(
    () =>
      isRotativo
        ? resolveOvernightShiftRealDate(
            value.firstShiftDate,
            value.firstShiftTime,
            shiftStart,
            shiftEnd
          )
        : null,
    [isRotativo, value.firstShiftDate, value.firstShiftTime, shiftStart, shiftEnd]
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
          <Label className="text-xs">Fecha primer turno *</Label>
          <SiteCorpInput
            type="date"
            min={assignmentStartDate ? assignmentStartDate.slice(0, 10) : undefined}
            value={value.firstShiftDate}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, firstShiftDate: e.target.value })}
          />
          {!value.firstShiftDate && (
            <p className="text-xs text-muted-foreground">Elige la fecha para proponer la plaza.</p>
          )}
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Plaza asignada *</Label>
          <SiteCorpInput
            type="number"
            min={1}
            max={maxPlaza}
            value={value.plazaNumber}
            disabled={disabled}
            placeholder="—"
            onChange={(e) => {
              plazaTouchedRef.current = true
              setProposalWarning(null)
              onChange({ ...value, plazaNumber: e.target.value })
            }}
          />
          <p className="text-xs text-muted-foreground">De 1 a {maxPlaza}</p>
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

      {isOvernightShift && (
        <p className="text-xs text-muted-foreground">
          En turnos que cruzan la medianoche, la fecha es siempre el día en que empieza el turno
          del puesto.
        </p>
      )}
      {overnightRealDate && (
        <SiteCorpAlert type="info">
          La hora elegida ({normalizeScheduleTime(value.firstShiftTime)}) corresponde a la madrugada
          del {formatIsoDateToDisplay(overnightRealDate)}.
        </SiteCorpAlert>
      )}
      {proposalWarning && !plazaConflict && (
        <SiteCorpAlert type="warning">{proposalWarning}</SiteCorpAlert>
      )}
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
