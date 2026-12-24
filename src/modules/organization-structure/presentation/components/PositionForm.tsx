import * as React from "react"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { SiteCorpSelect } from "@/shared/components/ui/sitecorp-select"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { SiteCorpStatusBadge } from "@/shared/components/ui/sitecorp-status-badge"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { Label } from "@/shared/components/ui/label"
import { Textarea } from "@/shared/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog"
import { cn } from "@/lib/utils"
import { toRomanNumeral } from "@/utils/roman-numerals"
import { formatIsoDateToDisplay } from "@/utils/cuba-date"
import {
  DEFAULT_EXCESS_PERCENT,
  MAX_AUTHORIZED_QUANTITY,
  NO_OCCUPATIONAL_CATEGORY_LABEL,
  NO_PREPARATION_LEVEL_LABEL,
  ROTATIVO_SCHEDULE_ENABLED,
  WEEK_DAYS,
  addDraftScheduleSegments,
  computeNextShiftDates,
  computeShiftDurationHours,
  fetchPositionModeTransitionImpact,
  fetchPositionRotationGuardData,
  formatHoursValue,
  formatShiftScheduleText,
  formatTime,
  getAvailableScheduleModes,
  getScheduleWeeklyHoursWarning,
  isTimeWithinShiftWindow,
  normalizeScheduleTime,
  parseNullableNumber,
  positionSaveErrorMessage,
  positionSchedulePayload,
  proposePlazaForFirstShiftDate,
  removeScheduleSegment,
  resolveOvernightShiftRealDate,
  savePosition,
  sortScheduleSegments,
  validatePositionInput,
  weekDayLabel,
  type PositionEditingData,
  type PositionJobOption,
  type PositionModeTransitionImpact,
  type PositionModeTransitionWorker,
  type PositionRotationOccupiedWorker,
  type PositionScheduleMode,
  type PositionScheduleSegment,
  type WorkerFirstShiftInput,
} from "@/modules/organization-structure"
import { AlertTriangle, CalendarClock, Plus, X } from "lucide-react"

export type { PositionJobOption, PositionEditingData } from "@/modules/organization-structure"

/**
 * Puesto de la plantilla: alta y edición.
 *
 * El formulario no compone consultas ni habla con Supabase: valida con las reglas puras del
 * dominio y guarda con su caso de uso, que delega en la RPC atómica
 * `save_position_with_schedule`.
 */
interface PositionFormProps {
  entityId: string
  jobs: PositionJobOption[]
  applicableScaleId: string | null
  salaryValuesByGroup: Record<string, { amount: number; currency_code: string } | null>
  editingPosition?: PositionEditingData | null
  onSuccess: () => void
  onCancel: () => void
}

const formatSalary = (value: { amount: number; currency_code: string }) =>
  `${value.amount.toLocaleString("es-CU", { minimumFractionDigits: 2 })} ${value.currency_code}`

const MONTH_NAMES_ES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
]

const formatDraftPeriodLabel = (year: number, month: number): string =>
  `${MONTH_NAMES_ES[month - 1] ?? String(month)} ${year}`

export const PositionForm: React.FC<PositionFormProps> = ({
  entityId,
  jobs,
  applicableScaleId,
  salaryValuesByGroup,
  editingPosition,
  onSuccess,
  onCancel,
}) => {
  const isEditing = !!editingPosition
  const originalMode: PositionScheduleMode = editingPosition?.schedule_mode ?? "REGULAR"
  const isRotativoLocked =
    isEditing && originalMode === "ROTATIVO" && !ROTATIVO_SCHEDULE_ENABLED

  const availableScheduleModes = React.useMemo(
    () => getAvailableScheduleModes(),
    []
  )

  const [selectedJobId, setSelectedJobId] = React.useState<string>(
    editingPosition?.job_id || ""
  )
  const [baseName, setBaseName] = React.useState<string>(editingPosition?.name || "")
  const [authorizedQuantity, setAuthorizedQuantity] = React.useState<string>(
    editingPosition?.authorized_quantity?.toString() || "1"
  )
  const [description, setDescription] = React.useState<string>(
    editingPosition?.description || ""
  )
  const [workLocation, setWorkLocation] = React.useState<string>(
    editingPosition?.work_location || ""
  )
  const [dailyHours, setDailyHours] = React.useState<string>(
    editingPosition?.daily_hours !== null && editingPosition?.daily_hours !== undefined
      ? String(editingPosition.daily_hours)
      : ""
  )
  const [weeklyHours, setWeeklyHours] = React.useState<string>(
    editingPosition?.weekly_hours !== null && editingPosition?.weekly_hours !== undefined
      ? String(editingPosition.weekly_hours)
      : ""
  )
  const [monthlyHours, setMonthlyHours] = React.useState<string>(
    editingPosition?.monthly_hours !== null && editingPosition?.monthly_hours !== undefined
      ? String(editingPosition.monthly_hours)
      : ""
  )
  const [breakMinutes, setBreakMinutes] = React.useState<string>(
    editingPosition?.break_minutes !== null && editingPosition?.break_minutes !== undefined
      ? String(editingPosition.break_minutes)
      : ""
  )
  const [scheduleNotes, setScheduleNotes] = React.useState<string>(
    editingPosition?.schedule_notes || ""
  )
  const [scheduleMode, setScheduleMode] = React.useState<PositionScheduleMode>(originalMode)
  const [shiftStartTime, setShiftStartTime] = React.useState<string>(
    editingPosition?.shift_start_time ? normalizeScheduleTime(editingPosition.shift_start_time) : ""
  )
  const [shiftEndTime, setShiftEndTime] = React.useState<string>(
    editingPosition?.shift_end_time ? normalizeScheduleTime(editingPosition.shift_end_time) : ""
  )
  const [excessPercent, setExcessPercent] = React.useState<string>(
    editingPosition?.excess_percent !== null && editingPosition?.excess_percent !== undefined
      ? String(editingPosition.excess_percent)
      : String(DEFAULT_EXCESS_PERCENT)
  )
  const [segments, setSegments] = React.useState<PositionScheduleSegment[]>(
    (editingPosition?.schedule_segments || []).map((segment) => ({
      day_of_week: segment.day_of_week,
      start_time: normalizeScheduleTime(segment.start_time),
      end_time: normalizeScheduleTime(segment.end_time),
    }))
  )
  const [draftDays, setDraftDays] = React.useState<number[]>([1])
  const [draftStart, setDraftStart] = React.useState<string>("08:00")
  const [draftEnd, setDraftEnd] = React.useState<string>("16:30")
  const [submitting, setSubmitting] = React.useState(false)
  const [formError, setFormError] = React.useState<string | null>(null)
  const [submittedAttempt, setSubmittedAttempt] = React.useState(false)
  const errorAlertRef = React.useRef<HTMLDivElement | null>(null)

  // A8: Confirmación de transición de modalidad con trabajadores activos
  const [transitionOpen, setTransitionOpen] = React.useState(false)
  const [transitionImpact, setTransitionImpact] = React.useState<PositionModeTransitionImpact | null>(null)
  const [transitionWorkers, setTransitionWorkers] = React.useState<Record<string, WorkerFirstShiftInput>>({})
  const [transitionWarnings, setTransitionWarnings] = React.useState<Record<string, string | null>>({})
  const [transitionError, setTransitionError] = React.useState<string | null>(null)
  const touchedPlazasRef = React.useRef<Set<string>>(new Set())
  const pendingPayloadRef = React.useRef<{
    quantity: number
    dailyHours: number | null
    weeklyHours: number | null
    monthlyHours: number | null
    breakMinutes: number
    excessPercent: number
  } | null>(null)

  // A7: Control de versiones de rotación y plazas ocupadas en puestos ROTATIVO existentes
  const [hasRotationVersion, setHasRotationVersion] = React.useState(false)
  const [latestRotationEffectiveFrom, setLatestRotationEffectiveFrom] = React.useState<string | null>(null)
  const [occupiedRotationWorkers, setOccupiedRotationWorkers] = React.useState<PositionRotationOccupiedWorker[]>([])
  const [rotationEffectiveFrom, setRotationEffectiveFrom] = React.useState<string>("")

  React.useEffect(() => {
    if (!isEditing || !editingPosition?.id || originalMode !== "ROTATIVO") {
      setHasRotationVersion(false)
      setLatestRotationEffectiveFrom(null)
      setOccupiedRotationWorkers([])
      setRotationEffectiveFrom("")
      return
    }
    let cancelled = false
    fetchPositionRotationGuardData(editingPosition.id)
      .then((guard) => {
        if (cancelled) return
        setHasRotationVersion(guard.hasVersions)
        setLatestRotationEffectiveFrom(guard.latestEffectiveFrom)
        setOccupiedRotationWorkers(guard.occupiedWorkers)
      })
      .catch(() => {
        if (!cancelled) {
          setHasRotationVersion(false)
          setLatestRotationEffectiveFrom(null)
          setOccupiedRotationWorkers([])
        }
      })
    return () => {
      cancelled = true
    }
  }, [isEditing, editingPosition?.id, originalMode])

  const isRotativo = scheduleMode === "ROTATIVO"
  const normShiftStart = normalizeScheduleTime(shiftStartTime)
  const normShiftEnd = normalizeScheduleTime(shiftEndTime)
  const isOvernightRotativo = Boolean(isRotativo && normShiftStart && normShiftEnd && normShiftEnd < normShiftStart)
  const parsedAuthorizedQty = parseInt(authorizedQuantity, 10)
  const overPlazaWorkers = React.useMemo(
    () =>
      isEditing && originalMode === "ROTATIVO" && scheduleMode === "ROTATIVO" && !Number.isNaN(parsedAuthorizedQty)
        ? occupiedRotationWorkers.filter((w) => w.plazaNumber > parsedAuthorizedQty)
        : [],
    [isEditing, originalMode, scheduleMode, parsedAuthorizedQty, occupiedRotationWorkers]
  )
  const rotationConfigChanged = React.useMemo(() => {
    if (!isEditing || !editingPosition || originalMode !== "ROTATIVO" || scheduleMode !== "ROTATIVO") {
      return false
    }
    const qtyChanged =
      !Number.isNaN(parsedAuthorizedQty) && parsedAuthorizedQty !== editingPosition.authorized_quantity
    const startChanged =
      normShiftStart !== normalizeScheduleTime(editingPosition.shift_start_time ?? "")
    const endChanged =
      normShiftEnd !== normalizeScheduleTime(editingPosition.shift_end_time ?? "")
    return qtyChanged || startChanged || endChanged
  }, [isEditing, editingPosition, originalMode, scheduleMode, parsedAuthorizedQty, normShiftStart, normShiftEnd])
  const requiresEffectiveFrom = hasRotationVersion && rotationConfigChanged

  const computedShiftHours = React.useMemo(
    () => (isRotativo && shiftStartTime && shiftEndTime ? computeShiftDurationHours(shiftStartTime, shiftEndTime) : null),
    [isRotativo, shiftStartTime, shiftEndTime]
  )

  const recomputeTransitionProposals = React.useCallback(
    (
      nextMap: Record<string, WorkerFirstShiftInput>,
      activeWorkers: PositionModeTransitionWorker[],
      maxQty: number,
      shiftStart: string,
      shiftEnd: string
    ) => {
      const result: Record<string, WorkerFirstShiftInput> = { ...nextMap }
      const warnings: Record<string, string | null> = {}

      const datedWorkers = activeWorkers
        .map((worker) => ({
          worker,
          date: (result[worker.assignment_id]?.first_shift_date ?? "").trim().slice(0, 10),
        }))
        .filter((item) => item.date.length > 0)
        .sort((a, b) => a.date.localeCompare(b.date) || a.worker.assignment_id.localeCompare(b.worker.assignment_id))

      const earliestDate = datedWorkers.length > 0 ? datedWorkers[0].date : null
      const provisionalVersions = earliestDate
        ? [
            {
              effective_from: earliestDate,
              authorized_quantity: maxQty,
              shift_start_time: shiftStart,
              shift_end_time: shiftEnd,
              initial_plaza: 1,
            },
          ]
        : []

      const used = new Set<number>()
      for (const worker of activeWorkers) {
        if (touchedPlazasRef.current.has(worker.assignment_id)) {
          const manualPlaza = result[worker.assignment_id]?.plaza_number ?? 0
          if (Number.isInteger(manualPlaza) && manualPlaza >= 1) {
            used.add(manualPlaza)
          }
        }
      }

      for (const worker of activeWorkers) {
        if (touchedPlazasRef.current.has(worker.assignment_id)) continue
        const entry = result[worker.assignment_id]
        if (!entry || !entry.first_shift_date.trim()) {
          if (entry) {
            result[worker.assignment_id] = { ...entry, plaza_number: 0 }
          }
          warnings[worker.assignment_id] = null
        }
      }

      for (const { worker, date } of datedWorkers) {
        if (touchedPlazasRef.current.has(worker.assignment_id)) continue
        const entry = result[worker.assignment_id]
        if (!entry) continue
        const proposal = proposePlazaForFirstShiftDate({
          authorizedQuantity: maxQty,
          versions: provisionalVersions,
          firstShiftDate: date,
          occupiedPlazas: Array.from(used),
        })
        const proposedPlaza = proposal.plaza ?? 0
        if (proposedPlaza >= 1) used.add(proposedPlaza)
        result[worker.assignment_id] = {
          ...entry,
          plaza_number: proposedPlaza,
        }
        warnings[worker.assignment_id] = proposal.fallbackWarning
      }

      setTransitionWarnings(warnings)
      return result
    },
    []
  )

  const activeJobs = React.useMemo(() => jobs.filter(j => j.is_active), [jobs])

  const jobOptions = React.useMemo(() => {
    if (!isEditing) return activeJobs
    const current = jobs.find(j => j.id === editingPosition!.job_id)
    if (current && !activeJobs.some(j => j.id === current.id)) {
      return [current, ...activeJobs]
    }
    return activeJobs
  }, [jobs, activeJobs, isEditing, editingPosition])

  const selectedJob = React.useMemo(
    () => jobs.find(j => j.id === selectedJobId) || null,
    [jobs, selectedJobId]
  )

  const handleJobChange = (jobId: string) => {
    setSelectedJobId(jobId)
    const job = jobs.find(j => j.id === jobId)
    if (job && !isEditing && (!baseName.trim() || jobs.some(j => j.name === baseName.trim()))) {
      setBaseName(job.name)
    }
  }

  const derivedInfo = React.useMemo(() => {
    if (!selectedJob) return null
    const group = selectedJob.salary_group
    const area = selectedJob.area
    const groupLabel = group ? `Grupo ${toRomanNumeral(group.sequence_number)}` : "N/A"

    let salaryLabel: string | null = null
    if (!applicableScaleId) {
      salaryLabel = null
    } else if (group && group.salary_scale_id === applicableScaleId) {
      const value = salaryValuesByGroup[group.id]
      salaryLabel = value ? formatSalary(value) : null
    }

    const preparationLabel =
      selectedJob.preparation_levels.length > 0
        ? selectedJob.preparation_levels.map((level) => level.code).join(", ")
        : null

    return {
      areaLabel: area ? area.name : "N/A",
      groupLabel,
      salaryLabel,
      categoryLabel: selectedJob.occupational_category?.name || NO_OCCUPATIONAL_CATEGORY_LABEL,
      preparationLabel,
    }
  }, [selectedJob, applicableScaleId, salaryValuesByGroup])

  const sortedSegments = React.useMemo(() => sortScheduleSegments(segments), [segments])

  const weeklyHoursWarning = React.useMemo(
    () =>
      getScheduleWeeklyHoursWarning({
        segments: sortedSegments,
        weeklyHours: parseNullableNumber(weeklyHours),
        breakMinutes: parseNullableNumber(breakMinutes),
        scheduleMode,
      }),
    [sortedSegments, weeklyHours, breakMinutes, scheduleMode]
  )

  const shiftSchedulePreview = React.useMemo(
    () =>
      isRotativo
        ? formatShiftScheduleText({
            schedule_mode: "ROTATIVO",
            shift_start_time: shiftStartTime || null,
            shift_end_time: shiftEndTime || null,
          })
        : null,
    [isRotativo, shiftStartTime, shiftEndTime]
  )

  const toggleDraftDay = (day: number) => {
    setDraftDays(prev => (prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]))
  }

  const handleAddSegments = () => {
    setFormError(null)
    const result = addDraftScheduleSegments(segments, {
      days: draftDays,
      start: draftStart,
      end: draftEnd,
    })
    if (result.error) {
      setFormError(result.error)
      return
    }
    setSegments(result.segments)
  }

  const removeSegment = (segment: PositionScheduleSegment) => {
    setSegments(prev => removeScheduleSegment(prev, segment))
  }

  const executeSave = async (
    validated: {
      quantity: number
      dailyHours: number | null
      weeklyHours: number | null
      monthlyHours: number | null
      breakMinutes: number
      excessPercent: number
    },
    options?: {
      modeTransitionConfirmed?: boolean
      workerFirstShifts?: WorkerFirstShiftInput[]
    }
  ) => {
    const name = baseName.trim()
    await savePosition({
      entityId,
      positionId: isEditing ? editingPosition!.id : null,
      jobId: selectedJobId,
      name,
      description: description.trim() || null,
      workContent: editingPosition?.work_content ?? null,
      authorizedQuantity: validated.quantity,
      workLocation: workLocation.trim() || null,
      dailyHours: isRotativo ? null : validated.dailyHours,
      weeklyHours: isRotativo ? null : validated.weeklyHours,
      monthlyHours: isRotativo ? null : validated.monthlyHours,
      breakMinutes: validated.breakMinutes,
      scheduleNotes: scheduleNotes.trim() || null,
      scheduleMode,
      shiftStartTime: isRotativo ? normalizeScheduleTime(shiftStartTime) : null,
      shiftEndTime: isRotativo ? normalizeScheduleTime(shiftEndTime) : null,
      excessPercent: validated.excessPercent,
      segments: scheduleMode === "REGULAR" ? positionSchedulePayload(sortedSegments) : [],
      modeTransitionConfirmed: options?.modeTransitionConfirmed,
      workerFirstShifts: options?.workerFirstShifts,
      rotationEffectiveFrom: requiresEffectiveFrom ? rotationEffectiveFrom.trim() || null : null,
    })
    onSuccess()
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!entityId) return
    if (isRotativoLocked) {
      setFormError(
        "La modalidad de turnos ROTATIVO está deshabilitada temporalmente. Este puesto se muestra en solo lectura y no puede modificarse hasta que se reactive."
      )
      return
    }

    setFormError(null)

    const name = baseName.trim()
    const job = jobs.find(j => j.id === selectedJobId)

    const validation = validatePositionInput({
      jobId: selectedJobId,
      jobExists: !!job,
      name,
      authorizedQuantity,
      workLocation,
      dailyHours: isRotativo ? "" : dailyHours,
      weeklyHours: isRotativo ? "" : weeklyHours,
      monthlyHours: isRotativo ? "" : monthlyHours,
      breakMinutes,
      segmentsCount: sortedSegments.length,
      scheduleNotes,
      scheduleMode,
      shiftStartTime,
      shiftEndTime,
      excessPercent,
    })
    if (validation.error) {
      setSubmittedAttempt(true)
      setFormError(validation.error)
      requestAnimationFrame(() => {
        if (!selectedJobId) {
          document.getElementById("position-job")?.focus()
        } else if (!name) {
          document.getElementById("position-name")?.focus()
        } else if (!workLocation.trim()) {
          document.getElementById("position-work-location")?.focus()
        } else if (!isRotativo && !dailyHours.trim()) {
          document.getElementById("position-daily-hours")?.focus()
        } else if (!isRotativo && !weeklyHours.trim()) {
          document.getElementById("position-weekly-hours")?.focus()
        } else if (!isRotativo && !monthlyHours.trim()) {
          document.getElementById("position-monthly-hours")?.focus()
        } else if (!breakMinutes.trim()) {
          document.getElementById("position-break")?.focus()
        } else if (isRotativo && !shiftStartTime.trim()) {
          document.getElementById("position-shift-start")?.focus()
        } else if (isRotativo && !shiftEndTime.trim()) {
          document.getElementById("position-shift-end")?.focus()
        } else if (isRotativo && !excessPercent.trim()) {
          document.getElementById("position-excess-percent")?.focus()
        }
        errorAlertRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      })
      return
    }

    if (overPlazaWorkers.length > 0) {
      setSubmittedAttempt(true)
      const list = overPlazaWorkers
        .map((w) => `${w.workerName} (plaza ${w.plazaNumber})`)
        .join(", ")
      setFormError(
        `No se puede reducir la cantidad autorizada a ${validation.quantity} porque hay trabajadores activos asignados a plazas superiores: ${list}.`
      )
      requestAnimationFrame(() => {
        document.getElementById("position-quantity")?.focus()
        errorAlertRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      })
      return
    }

    if (requiresEffectiveFrom && !rotationEffectiveFrom.trim()) {
      setSubmittedAttempt(true)
      setFormError(
        "Al cambiar las plazas o el horario de un puesto ROTATIVO con historial de rotación, debes indicar la fecha «Se aplica desde»."
      )
      requestAnimationFrame(() => {
        document.getElementById("position-rotation-effective-from")?.focus()
        errorAlertRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      })
      return
    }

    if (
      requiresEffectiveFrom &&
      latestRotationEffectiveFrom &&
      rotationEffectiveFrom.trim() < latestRotationEffectiveFrom
    ) {
      setSubmittedAttempt(true)
      setFormError(
        `La fecha «Se aplica desde» no puede ser anterior a la última versión de rotación (${formatIsoDateToDisplay(latestRotationEffectiveFrom)}).`
      )
      requestAnimationFrame(() => {
        document.getElementById("position-rotation-effective-from")?.focus()
        errorAlertRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      })
      return
    }

    const validatedPayload = {
      quantity: validation.quantity,
      dailyHours: validation.dailyHours,
      weeklyHours: validation.weeklyHours,
      monthlyHours: validation.monthlyHours,
      breakMinutes: validation.breakMinutes,
      excessPercent: validation.excessPercent,
    }

    setSubmitting(true)
    try {
      // A8: si cambia la modalidad de un puesto existente, comprobar impacto en trabajadores activos
      if (isEditing && scheduleMode !== originalMode) {
        const impact = await fetchPositionModeTransitionImpact(editingPosition!.id)
        if (originalMode === "ROTATIVO" && scheduleMode === "REGULAR" && impact.has_worked_shifts) {
          setFormError(
            "Este puesto ya tiene turnos trabajados. Crea un puesto regular y pasa a los trabajadores con Cambiar de puesto."
          )
          setSubmitting(false)
          requestAnimationFrame(() => {
            errorAlertRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
          })
          return
        }
        if (impact.active_workers.length > 0) {
          pendingPayloadRef.current = validatedPayload
          setTransitionImpact(impact)
          setTransitionError(null)
          setTransitionWarnings({})
          touchedPlazasRef.current = new Set()
          if (originalMode === "REGULAR" && scheduleMode === "ROTATIVO") {
            const initial: Record<string, WorkerFirstShiftInput> = {}
            const defaultTime = normalizeScheduleTime(shiftStartTime)
            const defaultEnd = normalizeScheduleTime(shiftEndTime)
            impact.active_workers.forEach((worker) => {
              if (worker.plaza_number && worker.plaza_number >= 1) {
                touchedPlazasRef.current.add(worker.assignment_id)
              }
              initial[worker.assignment_id] = {
                assignment_id: worker.assignment_id,
                plaza_number: worker.plaza_number ?? 0,
                first_shift_date: worker.first_shift_date ?? "",
                first_shift_time: worker.first_shift_time
                  ? normalizeScheduleTime(worker.first_shift_time)
                  : defaultTime,
              }
            })
            setTransitionWorkers(
              recomputeTransitionProposals(
                initial,
                impact.active_workers,
                validatedPayload.quantity,
                defaultTime,
                defaultEnd
              )
            )
          } else {
            setTransitionWorkers({})
          }
          setTransitionOpen(true)
          setSubmitting(false)
          return
        }
      }

      await executeSave(validatedPayload)
    } catch (err) {
      console.error("Error saving position:", err)
      setFormError(positionSaveErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const handleConfirmTransition = async () => {
    const validatedPayload = pendingPayloadRef.current
    if (!validatedPayload || !transitionImpact) return

    setTransitionError(null)
    let workerFirstShifts: WorkerFirstShiftInput[] | undefined

    if (originalMode === "REGULAR" && scheduleMode === "ROTATIVO") {
      const rows = transitionImpact.active_workers.map((worker) => transitionWorkers[worker.assignment_id])
      const usedPlazas = new Set<number>()
      const usedDates = new Set<string>()
      const normStart = normalizeScheduleTime(shiftStartTime)
      const normEnd = normalizeScheduleTime(shiftEndTime)

      for (let i = 0; i < transitionImpact.active_workers.length; i++) {
        const worker = transitionImpact.active_workers[i]
        const entry = rows[i]
        if (!entry || !Number.isInteger(entry.plaza_number) || entry.plaza_number < 1 || entry.plaza_number > validatedPayload.quantity) {
          setTransitionError(`La plaza de ${worker.worker_name} debe estar entre 1 y ${validatedPayload.quantity}.`)
          return
        }
        if (usedPlazas.has(entry.plaza_number)) {
          setTransitionError(`La plaza ${entry.plaza_number} está asignada a más de un trabajador.`)
          return
        }
        usedPlazas.add(entry.plaza_number)

        if (!entry.first_shift_date) {
          setTransitionError(`Indica la fecha del primer turno de ${worker.worker_name}.`)
          return
        }
        if (entry.first_shift_date < worker.start_date) {
          setTransitionError(
            `El primer turno de ${worker.worker_name} no puede ser anterior a su fecha de asignación (${formatIsoDateToDisplay(worker.start_date)}).`
          )
          return
        }
        if (usedDates.has(entry.first_shift_date)) {
          setTransitionError(`Dos trabajadores no pueden iniciar su primer turno el mismo día (${formatIsoDateToDisplay(entry.first_shift_date)}).`)
          return
        }
        usedDates.add(entry.first_shift_date)

        const normTime = normalizeScheduleTime(entry.first_shift_time)
        if (!normTime || !isTimeWithinShiftWindow(normTime, normStart, normEnd)) {
          setTransitionError(`La hora del primer turno de ${worker.worker_name} debe estar dentro de la ventana ${normStart}–${normEnd}.`)
          return
        }
      }

      workerFirstShifts = rows.map((entry) => ({
        assignment_id: entry.assignment_id,
        plaza_number: entry.plaza_number,
        first_shift_date: entry.first_shift_date,
        first_shift_time: normalizeScheduleTime(entry.first_shift_time),
      }))
    }

    setSubmitting(true)
    try {
      await executeSave(validatedPayload, {
        modeTransitionConfirmed: true,
        workerFirstShifts,
      })
      setTransitionOpen(false)
    } catch (err) {
      console.error("Error confirming position mode transition:", err)
      setTransitionError(positionSaveErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {isRotativoLocked && (
          <SiteCorpAlert type="warning" title="Modalidad ROTATIVO deshabilitada">
            Este puesto tiene modalidad de turnos rotativos y la función está deshabilitada
            temporalmente. Se muestra en solo lectura y no puede modificarse ni guardarse hasta que
            se reactive.
          </SiteCorpAlert>
        )}

        {formError && (
          <div ref={errorAlertRef}>
            <SiteCorpAlert type="danger">{formError}</SiteCorpAlert>
          </div>
        )}

        <fieldset disabled={isRotativoLocked} className="space-y-5 border-0 p-0 m-0 min-w-0">
        {/* INFORMACIÓN GENERAL */}
        <div className="space-y-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Información general
          </p>

          <div className="space-y-2">
            <Label htmlFor="position-job">Cargo *</Label>
            <SiteCorpSelect
              id="position-job"
              value={selectedJobId}
              onValueChange={handleJobChange}
              className={submittedAttempt && !selectedJobId ? "border-sitecorp-danger" : undefined}
            >
              <option value="">Seleccionar cargo</option>
              {jobOptions.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.name}{!job.is_active ? " — inactivo" : ""}
                </option>
              ))}
            </SiteCorpSelect>
            {submittedAttempt && !selectedJobId && (
              <p className="text-xs font-medium text-sitecorp-danger">Debes seleccionar un cargo.</p>
            )}
            <p className="text-xs text-muted-foreground">
              Solo cargos activos de esta entidad. El área y el grupo salarial se heredan del cargo.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="position-name">Nombre del puesto *</Label>
            <SiteCorpInput
              id="position-name"
              value={baseName}
              onChange={(e) => setBaseName(e.target.value)}
              placeholder="Ej.: Almacenero"
              aria-invalid={submittedAttempt && !baseName.trim()}
              className={submittedAttempt && !baseName.trim() ? "border-sitecorp-danger" : undefined}
              required
            />
            {submittedAttempt && !baseName.trim() && (
              <p className="text-xs font-medium text-sitecorp-danger">
                El nombre del puesto es obligatorio.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="position-description">Descripción</Label>
            <Textarea
              id="position-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descripción opcional del puesto"
              rows={2}
            />
          </div>
        </div>

        {/* CAPACIDAD */}
        <div className="space-y-4 border-t border-border pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Capacidad
          </p>
          <div className="space-y-2">
            <Label htmlFor="position-quantity">No. de puestos (cantidad autorizada) *</Label>
            <SiteCorpInput
              id="position-quantity"
              type="number"
              min={1}
              max={MAX_AUTHORIZED_QUANTITY}
              value={authorizedQuantity}
              onChange={(e) => setAuthorizedQuantity(e.target.value)}
              required
            />
            <p className="text-xs text-muted-foreground">
              Número máximo de trabajadores que pueden ocupar este puesto simultáneamente. Es un
              único puesto con N plazas autorizadas; las vacantes se calculan según las asignaciones
              activas.
            </p>
            {overPlazaWorkers.length > 0 && (
              <SiteCorpAlert type="danger" title="Plazas ocupadas por encima del nuevo límite">
                Reasigna o cambia de plaza primero a:{" "}
                {overPlazaWorkers
                  .map((w) => `${w.workerName} (plaza ${w.plazaNumber})`)
                  .join(", ")}
                .
              </SiteCorpAlert>
            )}
          </div>
        </div>

        {/* UBICACIÓN */}
        <div className="space-y-4 border-t border-border pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Ubicación
          </p>
          <div className="space-y-2">
            <Label htmlFor="position-work-location">Lugar de trabajo *</Label>
            <SiteCorpInput
              id="position-work-location"
              value={workLocation}
              onChange={(e) => setWorkLocation(e.target.value)}
              placeholder="Ej.: Almacén Central"
              aria-invalid={submittedAttempt && !workLocation.trim()}
              className={submittedAttempt && !workLocation.trim() ? "border-sitecorp-danger" : undefined}
              required
            />
            {submittedAttempt && !workLocation.trim() && (
              <p className="text-xs font-medium text-sitecorp-danger">
                El lugar de trabajo es obligatorio.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Ubicación habitual donde se ejecuta el trabajo. Es independiente del área
              organizativa del cargo.
            </p>
          </div>
        </div>

        {/* JORNADA */}
        <div className="space-y-4 border-t border-border pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Jornada
          </p>
          {isRotativo ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/30 p-3 text-xs text-muted-foreground">
              Los puestos en turno rotativo no tienen horas diarias, semanales ni mensuales fijas:
              se calculan automáticamente según el calendario de turnos.
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="position-daily-hours">Horas diarias *</Label>
                  <SiteCorpInput
                    id="position-daily-hours"
                    inputMode="decimal"
                    value={dailyHours}
                    onChange={(e) => setDailyHours(e.target.value)}
                    placeholder="Ej.: 8"
                    aria-invalid={submittedAttempt && !dailyHours.trim()}
                    className={submittedAttempt && !dailyHours.trim() ? "border-sitecorp-danger" : undefined}
                    required
                  />
                  {submittedAttempt && !dailyHours.trim() && (
                    <p className="text-xs font-medium text-sitecorp-danger">Obligatorio.</p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="position-weekly-hours">Horas semanales *</Label>
                  <SiteCorpInput
                    id="position-weekly-hours"
                    inputMode="decimal"
                    value={weeklyHours}
                    onChange={(e) => setWeeklyHours(e.target.value)}
                    placeholder="Ej.: 44"
                    aria-invalid={submittedAttempt && !weeklyHours.trim()}
                    className={submittedAttempt && !weeklyHours.trim() ? "border-sitecorp-danger" : undefined}
                    required
                  />
                  {submittedAttempt && !weeklyHours.trim() && (
                    <p className="text-xs font-medium text-sitecorp-danger">Obligatorio.</p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="position-monthly-hours">Horas mensuales *</Label>
                  <SiteCorpInput
                    id="position-monthly-hours"
                    inputMode="decimal"
                    value={monthlyHours}
                    onChange={(e) => setMonthlyHours(e.target.value)}
                    placeholder="Ej.: 190.6"
                    aria-invalid={submittedAttempt && !monthlyHours.trim()}
                    className={submittedAttempt && !monthlyHours.trim() ? "border-sitecorp-danger" : undefined}
                    required
                  />
                  {submittedAttempt && !monthlyHours.trim() && (
                    <p className="text-xs font-medium text-sitecorp-danger">Obligatorio.</p>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Se almacenan por separado: las horas mensuales no se calculan multiplicando las
                semanales.
              </p>
            </>
          )}
          <div className="space-y-2 sm:max-w-[240px]">
            <Label htmlFor="position-break">Descanso (minutos) *</Label>
            <SiteCorpInput
              id="position-break"
              inputMode="numeric"
              value={breakMinutes}
              onChange={(e) => setBreakMinutes(e.target.value)}
              placeholder="Ej.: 30"
              aria-invalid={submittedAttempt && !breakMinutes.trim()}
              className={submittedAttempt && !breakMinutes.trim() ? "border-sitecorp-danger" : undefined}
              required
            />
            {submittedAttempt && !breakMinutes.trim() && (
              <p className="text-xs font-medium text-sitecorp-danger">El descanso es obligatorio.</p>
            )}
            <p className="text-xs text-muted-foreground">
              {isRotativo
                ? "Se guarda como número de minutos (informativo; no se resta de la duración del turno)."
                : "Se guarda como número de minutos."}
            </p>
          </div>
        </div>

        {/* HORARIO HABITUAL Y MODALIDAD */}
        <div className="space-y-4 border-t border-border pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {availableScheduleModes.length > 1 ? "Modalidad y horario" : "Horario habitual"}
          </p>

          {availableScheduleModes.length > 1 && (
            <div className="space-y-2">
              <Label>Modalidad de horario *</Label>
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Modalidad de horario">
                {availableScheduleModes.map((option) => {
                  const active = scheduleMode === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setScheduleMode(option.value)
                        setFormError(null)
                      }}
                      className={cn(
                        "rounded-xl border p-3 text-left transition-colors",
                        active
                          ? "border-sitecorp-primary bg-sitecorp-primary/5 ring-1 ring-sitecorp-primary"
                          : "border-border bg-white hover:bg-muted/40"
                      )}
                    >
                      <p className={cn("text-sm font-semibold", active ? "text-sitecorp-primary" : "text-ink")}>
                        {option.label}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{option.description}</p>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {scheduleMode === "REGULAR" ? (
            <>
              <div className="rounded-xl border border-border bg-muted/30 p-3">
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Selecciona los días y el rango horario; se añadirá a cada día seleccionado.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {WEEK_DAYS.map((day) => {
                    const selected = draftDays.includes(day.value)
                    return (
                      <button
                        key={day.value}
                        type="button"
                        onClick={() => toggleDraftDay(day.value)}
                        title={day.label}
                        className={cn(
                          "h-8 w-8 rounded-lg border text-xs font-semibold transition-colors",
                          selected
                            ? "border-sitecorp-primary bg-sitecorp-primary text-white"
                            : "border-border bg-white text-muted-foreground hover:bg-muted"
                        )}
                      >
                        {day.short}
                      </button>
                    )
                  })}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
                  <div className="space-y-1">
                    <Label htmlFor="schedule-start" className="text-xs">
                      Desde
                    </Label>
                    <SiteCorpInput
                      id="schedule-start"
                      type="time"
                      value={draftStart}
                      onChange={(e) => setDraftStart(e.target.value)}
                      className="w-full sm:w-[120px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="schedule-end" className="text-xs">
                      Hasta
                    </Label>
                    <SiteCorpInput
                      id="schedule-end"
                      type="time"
                      value={draftEnd}
                      onChange={(e) => setDraftEnd(e.target.value)}
                      className="w-full sm:w-[120px]"
                    />
                  </div>
                  <SiteCorpButton type="button" variant="outline" onClick={handleAddSegments} className="col-span-2 sm:col-span-1">
                    <Plus className="mr-2 h-4 w-4" /> Añadir horario
                  </SiteCorpButton>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Si la hora final es anterior a la inicial, se interpreta como turno que cruza
                  medianoche (por ejemplo 20:00 → 04:00).
                </p>
              </div>

              {sortedSegments.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Sin configurar: no se ha definido ningún horario para este puesto.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {sortedSegments.map((segment) => (
                    <li
                      key={`${segment.day_of_week}-${segment.start_time}-${segment.end_time}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-white px-3 py-2"
                    >
                      <span className="flex flex-wrap items-center gap-2 text-sm text-ink">
                        <CalendarClock className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="font-medium">{weekDayLabel(segment.day_of_week)}</span>
                        <span className="text-muted-foreground">
                          {formatTime(segment.start_time)}–{formatTime(segment.end_time)}
                          {segment.end_time < segment.start_time ? " (+1 día)" : ""}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => removeSegment(segment)}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-sitecorp-danger"
                        aria-label="Eliminar horario"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {weeklyHoursWarning && (
                <SiteCorpAlert type="warning" title="Diferencia entre horario y horas semanales">
                  {weeklyHoursWarning}
                </SiteCorpAlert>
              )}
            </>
          ) : (
            <div className="space-y-4 rounded-xl border border-border bg-muted/30 p-3">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="position-shift-start">Hora de inicio del turno *</Label>
                  <SiteCorpInput
                    id="position-shift-start"
                    type="time"
                    value={shiftStartTime}
                    onChange={(e) => setShiftStartTime(e.target.value)}
                    aria-invalid={submittedAttempt && !shiftStartTime.trim()}
                    className={submittedAttempt && !shiftStartTime.trim() ? "border-sitecorp-danger" : undefined}
                    required
                  />
                  {submittedAttempt && !shiftStartTime.trim() && (
                    <p className="text-xs font-medium text-sitecorp-danger">Obligatoria.</p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="position-shift-end">Hora de fin del turno *</Label>
                  <SiteCorpInput
                    id="position-shift-end"
                    type="time"
                    value={shiftEndTime}
                    onChange={(e) => setShiftEndTime(e.target.value)}
                    aria-invalid={submittedAttempt && !shiftEndTime.trim()}
                    className={submittedAttempt && !shiftEndTime.trim() ? "border-sitecorp-danger" : undefined}
                    required
                  />
                  {submittedAttempt && !shiftEndTime.trim() && (
                    <p className="text-xs font-medium text-sitecorp-danger">Obligatoria.</p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="position-excess-percent">% por exceso *</Label>
                  <SiteCorpInput
                    id="position-excess-percent"
                    inputMode="decimal"
                    value={excessPercent}
                    onChange={(e) => setExcessPercent(e.target.value)}
                    placeholder="25"
                    aria-invalid={submittedAttempt && !excessPercent.trim()}
                    className={submittedAttempt && !excessPercent.trim() ? "border-sitecorp-danger" : undefined}
                    required
                  />
                  {submittedAttempt && !excessPercent.trim() && (
                    <p className="text-xs font-medium text-sitecorp-danger">Obligatorio.</p>
                  )}
                </div>
              </div>

              {computedShiftHours !== null && (
                <div className="rounded-lg border border-border bg-white px-3 py-2 text-xs text-ink">
                  <span className="font-medium text-muted-foreground">Duración calculada del turno: </span>
                  <span className="font-semibold">{formatHoursValue(computedShiftHours)} h</span>
                  {shiftStartTime && shiftEndTime && shiftEndTime <= shiftStartTime && (
                    <span className="ml-1 text-muted-foreground">
                      (finaliza al día siguiente)
                    </span>
                  )}
                </div>
              )}

              {shiftSchedulePreview && (
                <div className="rounded-lg border border-border bg-white px-3 py-2 text-xs text-ink">
                  <span className="font-medium text-muted-foreground">Texto en contrato: </span>
                  <span>{shiftSchedulePreview}</span>
                </div>
              )}

              {isOvernightRotativo && (
                <p className="text-xs text-muted-foreground">
                  En turnos que cruzan la medianoche, la fecha de cada turno es siempre el día en
                  que empieza el turno del puesto ({normShiftStart}).
                </p>
              )}

              {requiresEffectiveFrom && (
                <div className="space-y-2 rounded-lg border border-sitecorp-warning/40 bg-sitecorp-warning/5 p-3">
                  <Label htmlFor="position-rotation-effective-from">Se aplica desde *</Label>
                  <SiteCorpInput
                    id="position-rotation-effective-from"
                    type="date"
                    min={latestRotationEffectiveFrom || undefined}
                    value={rotationEffectiveFrom}
                    onChange={(e) => setRotationEffectiveFrom(e.target.value)}
                    aria-invalid={
                      submittedAttempt &&
                      (!rotationEffectiveFrom.trim() ||
                        (!!latestRotationEffectiveFrom &&
                          rotationEffectiveFrom.trim() < latestRotationEffectiveFrom))
                    }
                    className={
                      submittedAttempt &&
                      (!rotationEffectiveFrom.trim() ||
                        (!!latestRotationEffectiveFrom &&
                          rotationEffectiveFrom.trim() < latestRotationEffectiveFrom))
                        ? "border-sitecorp-danger sm:max-w-[220px]"
                        : "sm:max-w-[220px]"
                    }
                    required
                  />
                  <p className="text-xs text-muted-foreground">
                    Se creará una nueva versión del calendario de rotación a partir de esta fecha
                    conservando el historial anterior.
                    {latestRotationEffectiveFrom
                      ? ` Debe ser igual o posterior al ${formatIsoDateToDisplay(latestRotationEffectiveFrom)} (la misma fecha corrige esa versión).`
                      : ""}
                  </p>
                  {submittedAttempt && !rotationEffectiveFrom.trim() && (
                    <p className="text-xs font-medium text-sitecorp-danger">
                      Debes indicar desde qué fecha se aplica el cambio.
                    </p>
                  )}
                  {submittedAttempt &&
                    rotationEffectiveFrom.trim() &&
                    latestRotationEffectiveFrom &&
                    rotationEffectiveFrom.trim() < latestRotationEffectiveFrom && (
                      <p className="text-xs font-medium text-sitecorp-danger">
                        No puede ser anterior al {formatIsoDateToDisplay(latestRotationEffectiveFrom)}.
                      </p>
                    )}
                </div>
              )}

              <p className="text-xs text-muted-foreground">
                La duración del turno se calcula siempre a partir de las horas de inicio y fin. El
                primer turno y la plaza de cada trabajador se indican al asignarlo al puesto; la
                primera versión de rotación se crea al registrar el primer trabajador con turno.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="position-schedule-notes">Observaciones del horario</Label>
            <Textarea
              id="position-schedule-notes"
              value={scheduleNotes}
              onChange={(e) => setScheduleNotes(e.target.value)}
              placeholder={isRotativo ? "Ej.: cobertura continua por rotación" : "Observaciones adicionales"}
              rows={2}
            />
            <p className="text-xs text-muted-foreground">
              {isRotativo
                ? "Opcional. Notas complementarias sobre la cobertura de turnos."
                : "Sólo para información que no pueda representarse con los segmentos de horario."}
            </p>
          </div>
        </div>

        {/* CLASIFICACIÓN Y RETRIBUCIÓN (derivadas del cargo) */}
        {derivedInfo && (
          <div className="space-y-4 border-t border-border pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Clasificación y retribución (heredadas del cargo)
            </p>
            <div className="rounded-lg border border-border bg-muted/30 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-muted-foreground">
                  Información derivada del cargo (solo lectura)
                </p>
                <SiteCorpStatusBadge status="info">No editable aquí</SiteCorpStatusBadge>
              </div>
              <dl className="grid gap-2 sm:grid-cols-3">
                <div>
                  <dt className="text-xs text-muted-foreground">Categoría Ocupacional</dt>
                  <dd className="text-sm font-medium text-ink">{derivedInfo.categoryLabel}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Nivel de preparación</dt>
                  <dd className="text-sm font-medium text-ink">
                    {derivedInfo.preparationLabel || NO_PREPARATION_LEVEL_LABEL}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Grupo escala</dt>
                  <dd className="text-sm font-medium text-ink">{derivedInfo.groupLabel}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Área</dt>
                  <dd className="text-sm font-medium text-ink">{derivedInfo.areaLabel}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Salario actual</dt>
                  <dd className="text-sm font-medium text-ink">
                    {derivedInfo.salaryLabel ? (
                      derivedInfo.salaryLabel
                    ) : (
                      <span className="text-muted-foreground">
                        {applicableScaleId ? "Salario no configurado" : "Sin escala configurada"}
                      </span>
                    )}
                  </dd>
                </div>
              </dl>
              <p className="mt-2 text-xs text-muted-foreground">
                La categoría ocupacional, el nivel de preparación y el grupo escala se definen en el
                Cargo. El nombre del puesto y la cantidad autorizada («No. de puestos») son propios
                del Puesto.
              </p>
            </div>
          </div>
        )}
        </fieldset>

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <SiteCorpButton variant="outline" type="button" onClick={onCancel}>
            {isRotativoLocked ? "Cerrar" : "Cancelar"}
          </SiteCorpButton>
          <SiteCorpButton type="submit" disabled={submitting || isRotativoLocked}>
            {submitting
              ? "Guardando..."
              : isEditing
                ? "Guardar cambios"
                : "Crear puesto"}
          </SiteCorpButton>
        </div>
      </form>

      {/* A8: Diálogo de confirmación al cambiar de modalidad con trabajadores activos */}
      <Dialog open={transitionOpen} onOpenChange={setTransitionOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[720px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-sitecorp-warning" />
              Confirmar cambio de modalidad
            </DialogTitle>
            <DialogDescription>
              Este puesto tiene {transitionImpact?.active_workers.length ?? 0} trabajador(es)
              activo(s). Confirma el cambio de {originalMode} a {scheduleMode}.
            </DialogDescription>
          </DialogHeader>

          {transitionError && <SiteCorpAlert type="danger">{transitionError}</SiteCorpAlert>}

          {transitionImpact && transitionImpact.draft_periods.length > 0 && (
            <SiteCorpAlert type="warning" title="Prenóminas en borrador afectadas">
              <ul className="mt-1 list-disc pl-4 text-xs">
                {transitionImpact.draft_periods.map((period) => (
                  <li key={`${period.year}-${period.month}`}>
                    {formatDraftPeriodLabel(period.year, period.month)} ({period.status})
                  </li>
                ))}
              </ul>
            </SiteCorpAlert>
          )}

          {originalMode === "REGULAR" && scheduleMode === "ROTATIVO" && transitionImpact && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Indica el primer turno de cada trabajador activo; la plaza se propone
                automáticamente según la fecha elegida hasta que la edites a mano.
              </p>
              {isOvernightRotativo && (
                <SiteCorpAlert type="info">
                  En turnos que cruzan la medianoche ({normShiftStart}–{normShiftEnd}), la fecha es
                  siempre el día en que empieza el turno del puesto.
                </SiteCorpAlert>
              )}
              {transitionImpact.active_workers.map((worker) => {
                const entry = transitionWorkers[worker.assignment_id] ?? {
                  assignment_id: worker.assignment_id,
                  plaza_number: 0,
                  first_shift_date: "",
                  first_shift_time: normShiftStart,
                }
                const maxQty = pendingPayloadRef.current?.quantity ?? 1
                const previewDates = entry.first_shift_date
                  ? computeNextShiftDates(entry.first_shift_date, maxQty, 5)
                  : []
                const overnightRealDate = resolveOvernightShiftRealDate(
                  entry.first_shift_date,
                  entry.first_shift_time,
                  normShiftStart,
                  normShiftEnd
                )
                const workerWarning = transitionWarnings[worker.assignment_id]
                return (
                  <div
                    key={worker.assignment_id}
                    className="space-y-2 rounded-lg border border-border bg-muted/20 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-ink">{worker.worker_name}</p>
                      <span className="text-xs text-muted-foreground">
                        Asignado desde {formatIsoDateToDisplay(worker.start_date)}
                      </span>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Primer turno (fecha) *</Label>
                        <SiteCorpInput
                          type="date"
                          min={worker.start_date}
                          value={entry.first_shift_date}
                          onChange={(e) => {
                            const nextDate = e.target.value
                            setTransitionWorkers((prev) => {
                              const updated: Record<string, WorkerFirstShiftInput> = {
                                ...prev,
                                [worker.assignment_id]: { ...entry, first_shift_date: nextDate },
                              }
                              return recomputeTransitionProposals(
                                updated,
                                transitionImpact.active_workers,
                                maxQty,
                                normShiftStart,
                                normShiftEnd
                              )
                            })
                          }}
                        />
                        {!entry.first_shift_date && (
                          <p className="text-xs text-muted-foreground">
                            Elige la fecha para proponer la plaza.
                          </p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Plaza *</Label>
                        <SiteCorpInput
                          type="number"
                          min={1}
                          max={maxQty}
                          placeholder="—"
                          value={entry.plaza_number > 0 ? String(entry.plaza_number) : ""}
                          onChange={(e) => {
                            touchedPlazasRef.current.add(worker.assignment_id)
                            setTransitionWarnings((prev) => ({
                              ...prev,
                              [worker.assignment_id]: null,
                            }))
                            const raw = e.target.value.trim()
                            const val = raw ? Number(raw) : 0
                            setTransitionWorkers((prev) => ({
                              ...prev,
                              [worker.assignment_id]: {
                                ...entry,
                                plaza_number: Number.isFinite(val) ? val : 0,
                              },
                            }))
                          }}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Hora de inicio *</Label>
                        <SiteCorpInput
                          type="time"
                          value={entry.first_shift_time}
                          onChange={(e) => {
                            setTransitionWorkers((prev) => ({
                              ...prev,
                              [worker.assignment_id]: { ...entry, first_shift_time: e.target.value },
                            }))
                          }}
                        />
                      </div>
                    </div>
                    {overnightRealDate && (
                      <SiteCorpAlert type="info">
                        La hora elegida ({normalizeScheduleTime(entry.first_shift_time)}) corresponde
                        a la madrugada del {formatIsoDateToDisplay(overnightRealDate)}.
                      </SiteCorpAlert>
                    )}
                    {workerWarning && (
                      <SiteCorpAlert type="warning">{workerWarning}</SiteCorpAlert>
                    )}
                    {previewDates.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        Próximos turnos teóricos: {previewDates.map((date) => formatIsoDateToDisplay(date)).join(", ")}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          <DialogFooter>
            <SiteCorpButton
              variant="outline"
              type="button"
              onClick={() => setTransitionOpen(false)}
              disabled={submitting}
            >
              Cancelar
            </SiteCorpButton>
            <SiteCorpButton type="button" onClick={handleConfirmTransition} disabled={submitting}>
              {submitting ? "Aplicando…" : "Confirmar y guardar"}
            </SiteCorpButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
