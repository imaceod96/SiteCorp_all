import * as React from "react"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { SiteCorpSelect } from "@/shared/components/ui/sitecorp-select"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { SiteCorpStatusBadge } from "@/shared/components/ui/sitecorp-status-badge"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { Label } from "@/shared/components/ui/label"
import { Textarea } from "@/shared/components/ui/textarea"
import { cn } from "@/lib/utils"
import { toRomanNumeral } from "@/utils/roman-numerals"
import {
  MAX_AUTHORIZED_QUANTITY,
  POSITION_SCHEDULE_MODES,
  WEEK_DAYS,
  NO_OCCUPATIONAL_CATEGORY_LABEL,
  NO_PREPARATION_LEVEL_LABEL,
  addDraftScheduleSegments,
  computeShiftDurationHours,
  formatShiftScheduleText,
  formatTime,
  getScheduleWeeklyHoursWarning,
  normalizeScheduleTime,
  parseNullableNumber,
  positionSaveErrorMessage,
  positionSchedulePayload,
  removeScheduleSegment,
  savePosition,
  sortScheduleSegments,
  validatePositionInput,
  weekDayLabel,
  type PositionEditingData,
  type PositionJobOption,
  type PositionScheduleMode,
  type PositionScheduleSegment,
} from "@/modules/organization-structure"
import { CalendarClock, Plus, X } from "lucide-react"

export type { PositionJobOption, PositionEditingData } from "@/modules/organization-structure"

/**
 * Puesto de la plantilla: alta y edición.
 *
 * El formulario no compone consultas ni habla con Supabase: valida con las reglas puras del
 * dominio y guarda con su caso de uso, que delega en la RPC atómica
 * `save_position_with_schedule`. El puesto es un ÚNICO registro con N plazas autorizadas
 * («No. de puestos»); las ocupadas y las vacantes se derivan de las asignaciones activas y
 * nunca se escriben aquí.
 *
 * La categoría ocupacional, el nivel de preparación, el grupo escala y el área son del
 * CARGO: se muestran derivados y de sólo lectura.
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
  // Fase 11A.3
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
  const [scheduleMode, setScheduleMode] = React.useState<PositionScheduleMode>(
    editingPosition?.schedule_mode ?? "REGULAR"
  )
  const [shiftStartTime, setShiftStartTime] = React.useState<string>(
    editingPosition?.shift_start_time ? normalizeScheduleTime(editingPosition.shift_start_time) : ""
  )
  const [shiftEndTime, setShiftEndTime] = React.useState<string>(
    editingPosition?.shift_end_time ? normalizeScheduleTime(editingPosition.shift_end_time) : ""
  )
  const [shiftHours, setShiftHours] = React.useState<string>(
    editingPosition?.shift_hours !== null && editingPosition?.shift_hours !== undefined
      ? String(editingPosition.shift_hours)
      : ""
  )
  const [rotationStartDate, setRotationStartDate] = React.useState<string>(
    editingPosition?.rotation_start_date ? String(editingPosition.rotation_start_date).slice(0, 10) : ""
  )
  const autoComputedShiftHoursRef = React.useRef<string | null>(null)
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

  const isShiftMode = scheduleMode === "ROTATIVO" || scheduleMode === "IRREGULAR"

  const updateShiftTimes = (nextStart: string, nextEnd: string) => {
    setShiftStartTime(nextStart)
    setShiftEndTime(nextEnd)
    if (nextStart && nextEnd) {
      const computed = computeShiftDurationHours(nextStart, nextEnd)
      if (computed !== null) {
        const computedStr = String(computed)
        const currentTrimmed = shiftHours.trim()
        if (!currentTrimmed || currentTrimmed === autoComputedShiftHoursRef.current) {
          setShiftHours(computedStr)
          autoComputedShiftHoursRef.current = computedStr
        }
      }
    }
  }

  const activeJobs = React.useMemo(() => jobs.filter(j => j.is_active), [jobs])

  // Opciones del selector: solo cargos activos de esta entidad.
  // Al editar, incluir el cargo actual aunque esté inactivo para que sea visible.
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
    // Autocompletar el nombre base con el nombre del cargo mientras esté vacío
    // o coincida con el nombre del cargo previamente seleccionado.
    const job = jobs.find(j => j.id === jobId)
    if (job && !isEditing && (!baseName.trim() || jobs.some(j => j.name === baseName.trim()))) {
      setBaseName(job.name)
    }
  }

  // Información derivada de solo lectura: Área / Grupo salarial / Salario actual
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
      isShiftMode
        ? formatShiftScheduleText({
            schedule_mode: scheduleMode,
            shift_hours: parseNullableNumber(shiftHours),
            daily_hours: parseNullableNumber(dailyHours),
            shift_start_time: shiftStartTime || null,
            shift_end_time: shiftEndTime || null,
          })
        : null,
    [isShiftMode, scheduleMode, shiftHours, dailyHours, shiftStartTime, shiftEndTime]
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!entityId) return

    setFormError(null)

    const name = baseName.trim()
    const job = jobs.find(j => j.id === selectedJobId)

    // Reglas puras del dominio: cargo, nombre, cantidad autorizada, lugar de trabajo,
    // jornada, descanso y horario (más los valores ya convertidos).
    const validation = validatePositionInput({
      jobId: selectedJobId,
      jobExists: !!job,
      name,
      authorizedQuantity,
      workLocation,
      dailyHours,
      weeklyHours,
      monthlyHours,
      breakMinutes,
      segmentsCount: sortedSegments.length,
      scheduleNotes,
      scheduleMode,
      shiftHours,
      shiftStartTime,
      shiftEndTime,
      rotationStartDate,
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
        } else if (!dailyHours.trim()) {
          document.getElementById("position-daily-hours")?.focus()
        } else if (!weeklyHours.trim()) {
          document.getElementById("position-weekly-hours")?.focus()
        } else if (!monthlyHours.trim()) {
          document.getElementById("position-monthly-hours")?.focus()
        } else if (!breakMinutes.trim()) {
          document.getElementById("position-break")?.focus()
        } else if (isShiftMode && (validation.shiftHours === null || Number.isNaN(validation.shiftHours) || validation.shiftHours <= 0)) {
          document.getElementById("position-shift-hours")?.focus()
        } else if (isShiftMode && !shiftStartTime.trim()) {
          document.getElementById("position-shift-start")?.focus()
        } else if (isShiftMode && !shiftEndTime.trim()) {
          document.getElementById("position-shift-end")?.focus()
        } else if (scheduleMode === "ROTATIVO" && !rotationStartDate.trim()) {
          document.getElementById("position-rotation-start")?.focus()
        }
        errorAlertRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      })
      return
    }

    setSubmitting(true)

    try {
      await savePosition({
        entityId,
        positionId: isEditing ? editingPosition!.id : null,
        jobId: selectedJobId,
        name,
        description: description.trim() || null,
        workContent: editingPosition?.work_content ?? null,
        authorizedQuantity: validation.quantity,
        workLocation: workLocation.trim() || null,
        dailyHours: validation.dailyHours,
        weeklyHours: validation.weeklyHours,
        monthlyHours: validation.monthlyHours,
        breakMinutes: validation.breakMinutes,
        scheduleNotes: scheduleNotes.trim() || null,
        scheduleMode,
        shiftHours: isShiftMode ? validation.shiftHours : null,
        shiftStartTime: isShiftMode ? normalizeScheduleTime(shiftStartTime) : null,
        shiftEndTime: isShiftMode ? normalizeScheduleTime(shiftEndTime) : null,
        rotationStartDate: scheduleMode === "ROTATIVO" ? rotationStartDate.trim() || null : null,
        segments: scheduleMode === "REGULAR" ? positionSchedulePayload(sortedSegments) : [],
      })
      onSuccess()
    } catch (err) {
      console.error("Error saving position:", err)
      setFormError(positionSaveErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      {formError && (
        <div ref={errorAlertRef}>
          <SiteCorpAlert type="danger">{formError}</SiteCorpAlert>
        </div>
      )}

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
            <Label htmlFor="position-weekly-hours">
              {isShiftMode ? "Horas semanales de referencia *" : "Horas semanales *"}
            </Label>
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
            {isShiftMode && (
              <p className="text-xs text-muted-foreground">
                Aparecen en el contrato. No se usan para calcular turnos ni prenómina.
              </p>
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
          <p className="text-xs text-muted-foreground">Se guarda como número de minutos.</p>
        </div>
      </div>

      {/* HORARIO HABITUAL Y MODALIDAD */}
      <div className="space-y-4 border-t border-border pt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Modalidad y horario
        </p>

        <div className="space-y-2">
          <Label>Modalidad de horario *</Label>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Modalidad de horario">
            {POSITION_SCHEDULE_MODES.map((option) => {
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
                  onChange={(e) => updateShiftTimes(e.target.value, shiftEndTime)}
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
                  onChange={(e) => updateShiftTimes(shiftStartTime, e.target.value)}
                  aria-invalid={submittedAttempt && !shiftEndTime.trim()}
                  className={submittedAttempt && !shiftEndTime.trim() ? "border-sitecorp-danger" : undefined}
                  required
                />
                {submittedAttempt && !shiftEndTime.trim() && (
                  <p className="text-xs font-medium text-sitecorp-danger">Obligatoria.</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="position-shift-hours">Horas del turno *</Label>
                <SiteCorpInput
                  id="position-shift-hours"
                  inputMode="decimal"
                  value={shiftHours}
                  onChange={(e) => {
                    autoComputedShiftHoursRef.current = null
                    setShiftHours(e.target.value)
                  }}
                  placeholder="Ej.: 24"
                  aria-invalid={submittedAttempt && !shiftHours.trim()}
                  className={submittedAttempt && !shiftHours.trim() ? "border-sitecorp-danger" : undefined}
                  required
                />
                {submittedAttempt && !shiftHours.trim() && (
                  <p className="text-xs font-medium text-sitecorp-danger">Obligatorio.</p>
                )}
              </div>
            </div>

            {shiftStartTime && shiftEndTime && shiftEndTime <= shiftStartTime && (
              <p className="text-xs text-muted-foreground">
                La hora de fin es igual o anterior a la de inicio: se interpreta hasta el día siguiente (+1 día).
              </p>
            )}

            <p className="text-xs text-muted-foreground">
              El descanso (minutos) es informativo y no se resta automáticamente de «Horas del turno». Si el descanso no es pagado, ajusta manualmente «Horas del turno».
            </p>

            {scheduleMode === "ROTATIVO" && (
              <div className="space-y-2 sm:max-w-[260px]">
                <Label htmlFor="position-rotation-start">Fecha de inicio de rotación *</Label>
                <SiteCorpInput
                  id="position-rotation-start"
                  type="date"
                  value={rotationStartDate}
                  onChange={(e) => setRotationStartDate(e.target.value)}
                  aria-invalid={submittedAttempt && !rotationStartDate.trim()}
                  className={submittedAttempt && !rotationStartDate.trim() ? "border-sitecorp-danger" : undefined}
                  required
                />
                {submittedAttempt && !rotationStartDate.trim() && (
                  <p className="text-xs font-medium text-sitecorp-danger">Obligatoria.</p>
                )}
                <p className="text-xs text-muted-foreground">
                  Fecha base del ciclo para repartir los turnos entre las plazas ocupadas del puesto.
                </p>
              </div>
            )}

            {shiftSchedulePreview && (
              <div className="rounded-lg border border-border bg-white px-3 py-2 text-xs text-ink">
                <span className="font-medium text-muted-foreground">Texto en contrato: </span>
                <span>{shiftSchedulePreview}</span>
              </div>
            )}
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="position-schedule-notes">Observaciones del horario</Label>
          <Textarea
            id="position-schedule-notes"
            value={scheduleNotes}
            onChange={(e) => setScheduleNotes(e.target.value)}
            placeholder="Ej.: disponibilidad para turnos rotativos"
            rows={2}
          />
          <p className="text-xs text-muted-foreground">
            {isShiftMode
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

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <SiteCorpButton variant="outline" type="button" onClick={onCancel}>
          Cancelar
        </SiteCorpButton>
        <SiteCorpButton type="submit" disabled={submitting}>
          {submitting
            ? "Guardando..."
            : isEditing
              ? "Guardar cambios"
              : "Crear puesto"}
        </SiteCorpButton>
      </div>
    </form>
  )
}
