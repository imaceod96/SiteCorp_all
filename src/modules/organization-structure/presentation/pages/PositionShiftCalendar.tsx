import * as React from "react"
import { useNavigate, useParams } from "react-router-dom"
import {
  ArrowLeft,
  ArrowLeftRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Lock,
  RotateCcw,
  UserCog,
} from "lucide-react"
import { SiteCorpPageHeader } from "@/shared/components/ui/sitecorp-page-header"
import { SiteCorpCard } from "@/shared/components/ui/sitecorp-card"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { SiteCorpStatusBadge } from "@/shared/components/ui/sitecorp-status-badge"
import { SiteCorpLoading } from "@/shared/components/ui/sitecorp-loading"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { Badge } from "@/shared/components/ui/badge"
import { Label } from "@/shared/components/ui/label"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { SiteCorpSelect } from "@/shared/components/ui/sitecorp-select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog"
import { useEntityPermissions } from "@/modules/access-control/presentation/hooks/use-entity-permissions"
import { useActiveEntityId } from "@/contexts/CurrentEntityContext"
import { ROTATIVO_SCHEDULE_ENABLED } from "../../domain/rules"
import type {
  CalendarWarning,
  RotationCalendarDay,
  RotationCalendarResponse,
  RotationCalendarShift,
} from "../../domain/rotation-calendar.rules"
import {
  assignPositionShiftManual,
  fetchPositionRotationCalendar,
  revertPositionShiftToAuto,
  swapPositionShifts,
} from "../../infrastructure/rotation-calendar.repository"

const MONTH_NAMES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
]

const WEEKDAY_SHORT = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"]

function formatDayShort(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return `${WEEKDAY_SHORT[dt.getUTCDay()]} ${String(d).padStart(2, "0")}`
}

function formatHours(val: number): string {
  return Number.isInteger(val) ? `${val} h` : `${val.toFixed(2).replace(".", ",")} h`
}

function formatTimeRange(startAt: string, endAt: string): string {
  return `${startAt.slice(11, 16)}–${endAt.slice(11, 16)}`
}

export const PositionShiftCalendar: React.FC = () => {
  const { positionId } = useParams<{ positionId: string }>()
  const navigate = useNavigate()
  const entityId = useActiveEntityId()
  const { has } = useEntityPermissions(entityId)

  const now = React.useMemo(() => new Date(), [])
  const [year, setYear] = React.useState(now.getFullYear())
  const [month, setMonth] = React.useState(now.getMonth() + 1)

  const [data, setData] = React.useState<RotationCalendarResponse | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<{ type: "success" | "warning" | "danger"; text: string } | null>(null)

  // Diálogo de asignación manual
  const [editingDay, setEditingDay] = React.useState<RotationCalendarDay | null>(null)
  const [selectedAssignmentId, setSelectedAssignmentId] = React.useState("")
  const [customStartAt, setCustomStartAt] = React.useState("")
  const [customEndAt, setCustomEndAt] = React.useState("")
  const [manualNotes, setManualNotes] = React.useState("")
  const [manualWarnings, setManualWarnings] = React.useState<CalendarWarning[]>([])
  const [saving, setSaving] = React.useState(false)

  // Diálogo de intercambio
  const [swapSourceShift, setSwapSourceShift] = React.useState<RotationCalendarShift | null>(null)
  const [swapSourceDate, setSwapSourceDate] = React.useState<string | null>(null)
  const [swapTargetShiftId, setSwapTargetShiftId] = React.useState("")
  const [swapNotes, setSwapNotes] = React.useState("")
  const [swapWarnings, setSwapWarnings] = React.useState<CalendarWarning[]>([])

  const canView = has("staffing.view") || has("staffing.manage")
  const canManage =
    has("staffing.manage") && Boolean(data?.can_manage) && ROTATIVO_SCHEDULE_ENABLED && Boolean(data?.is_rotativo_enabled)

  const loadCalendar = React.useCallback(async () => {
    if (!positionId || !canView) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetchPositionRotationCalendar(positionId, year, month)
      setData(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el calendario de turnos.")
    } finally {
      setLoading(false)
    }
  }, [positionId, year, month, canView])

  React.useEffect(() => {
    if (!ROTATIVO_SCHEDULE_ENABLED) {
      setLoading(false)
      return
    }
    loadCalendar()
  }, [loadCalendar])

  const changeMonth = (delta: number) => {
    const dt = new Date(Date.UTC(year, month - 1 + delta, 1))
    setYear(dt.getUTCFullYear())
    setMonth(dt.getUTCMonth() + 1)
  }

  const allShiftsInMonth = React.useMemo(() => {
    if (!data) return []
    const items: Array<{ date: string; shift: RotationCalendarShift }> = []
    for (const day of data.days) {
      for (const s of day.shifts) {
        items.push({ date: day.date, shift: s })
      }
    }
    return items
  }, [data])

  const openEditDialog = (day: RotationCalendarDay) => {
    setEditingDay(day)
    setSelectedAssignmentId(day.shifts[0]?.assignment_id ?? data?.workers[0]?.assignment_id ?? "")
    setCustomStartAt("")
    setCustomEndAt("")
    setManualNotes(day.shifts[0]?.notes ?? "")
    setManualWarnings([])
  }

  const handleSaveManual = async (confirmWarnings: boolean) => {
    if (!positionId || !editingDay || !selectedAssignmentId) return
    setSaving(true)
    setNotice(null)
    try {
      const res = await assignPositionShiftManual({
        positionId,
        shiftDate: editingDay.date,
        assignmentId: selectedAssignmentId,
        startAt: customStartAt.trim() || null,
        endAt: customEndAt.trim() || null,
        notes: manualNotes.trim() || null,
        confirmWarnings,
      })
      if (res.status === "warnings") {
        setManualWarnings(res.warnings)
        return
      }
      setEditingDay(null)
      setManualWarnings([])
      setNotice({ type: "success", text: `Turno del ${formatDayShort(editingDay.date)} guardado como manual.` })
      await loadCalendar()
    } catch (err) {
      setNotice({
        type: "danger",
        text: err instanceof Error ? err.message : "No se pudo guardar el turno manual.",
      })
    } finally {
      setSaving(false)
    }
  }

  const openSwapDialog = (day: RotationCalendarDay, shift: RotationCalendarShift) => {
    setSwapSourceDate(day.date)
    setSwapSourceShift(shift)
    setSwapTargetShiftId("")
    setSwapNotes("")
    setSwapWarnings([])
  }

  const handleConfirmSwap = async (confirmWarnings: boolean) => {
    if (!swapSourceShift || !swapTargetShiftId) return
    setSaving(true)
    setNotice(null)
    try {
      const res = await swapPositionShifts({
        shiftIdA: swapSourceShift.id,
        shiftIdB: swapTargetShiftId,
        notes: swapNotes.trim() || null,
        confirmWarnings,
      })
      if (res.status === "warnings") {
        setSwapWarnings(res.warnings)
        return
      }
      setSwapSourceShift(null)
      setSwapWarnings([])
      setNotice({ type: "success", text: "Intercambio guardado. Ambos turnos quedaron marcados como manuales." })
      await loadCalendar()
    } catch (err) {
      setNotice({
        type: "danger",
        text: err instanceof Error ? err.message : "No se pudo intercambiar los turnos.",
      })
    } finally {
      setSaving(false)
    }
  }

  const handleRevertToAuto = async (day: RotationCalendarDay) => {
    if (!positionId) return
    setSaving(true)
    setNotice(null)
    try {
      await revertPositionShiftToAuto(positionId, day.date)
      setNotice({ type: "success", text: `El día ${formatDayShort(day.date)} volvió al cálculo automático.` })
      await loadCalendar()
    } catch (err) {
      setNotice({
        type: "danger",
        text: err instanceof Error ? err.message : "No se pudo volver el turno a automático.",
      })
    } finally {
      setSaving(false)
    }
  }

  if (!ROTATIVO_SCHEDULE_ENABLED) {
    return (
      <div className="space-y-6">
        <SiteCorpPageHeader
          title="Calendario de turnos"
          description="La modalidad de turnos rotativos todavía no está habilitada."
          actions={
            <SiteCorpButton variant="outline" onClick={() => navigate("/staffing")}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Volver a Plantilla
            </SiteCorpButton>
          }
        />
        <SiteCorpAlert type="warning" title="Funcionalidad deshabilitada">
          El calendario de turnos rotativos se habilitará cuando se apruebe su publicación.
        </SiteCorpAlert>
      </div>
    )
  }

  if (!canView) {
    return (
      <SiteCorpAlert type="danger" title="Acceso denegado">
        Se requiere el permiso staffing.view para consultar el calendario de turnos.
      </SiteCorpAlert>
    )
  }

  return (
    <div className="space-y-6">
      <SiteCorpPageHeader
        title={data?.position.name ? `Calendario de turnos — ${data.position.name}` : "Calendario de turnos"}
        description={
          data?.position.shift_start_time && data?.position.shift_end_time
            ? `Horario: ${data.position.shift_start_time} a ${data.position.shift_end_time} · ${data.position.authorized_quantity} plazas autorizadas`
            : "Rotación teórica frente a asignación real"
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SiteCorpButton variant="outline" size="sm" onClick={() => changeMonth(-1)} disabled={loading}>
              <ChevronLeft className="h-4 w-4" />
            </SiteCorpButton>
            <span className="min-w-[140px] text-center text-sm font-semibold text-ink">
              {MONTH_NAMES[month - 1]} {year}
            </span>
            <SiteCorpButton variant="outline" size="sm" onClick={() => changeMonth(1)} disabled={loading}>
              <ChevronRight className="h-4 w-4" />
            </SiteCorpButton>
            <SiteCorpButton variant="outline" onClick={() => navigate("/staffing")}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Volver
            </SiteCorpButton>
          </div>
        }
      />

      {error && <SiteCorpAlert type="danger">{error}</SiteCorpAlert>}
      {notice && <SiteCorpAlert type={notice.type}>{notice.text}</SiteCorpAlert>}

      {data && data.warnings.length > 0 && (
        <SiteCorpAlert type="warning" title="Ajustes automáticos con aviso">
          <ul className="list-disc space-y-1 pl-4 text-sm">
            {data.warnings.map((w, idx) => (
              <li key={idx}>
                {w.shift_date ? `${w.shift_date}: ` : ""}
                {w.worker_name ? `${w.worker_name} — ` : ""}
                {w.reason || w.message}
              </li>
            ))}
          </ul>
        </SiteCorpAlert>
      )}

      {loading ? (
        <SiteCorpLoading rows={6} />
      ) : data ? (
        <>
          {/* Resumen de horas por plaza (incluye vacantes) */}
          <SiteCorpCard>
            <div className="mb-3 flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-sitecorp-primary" />
              <h3 className="text-base font-semibold text-ink">
                Resumen de horas — {MONTH_NAMES[month - 1]} {year}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="px-3 py-2 font-semibold">Plaza</th>
                    <th className="px-3 py-2 font-semibold">Trabajador</th>
                    <th className="px-3 py-2 text-right font-semibold">Horas teóricas</th>
                    <th className="px-3 py-2 text-right font-semibold">Horas reales</th>
                    <th className="px-3 py-2 text-right font-semibold">Exceso</th>
                  </tr>
                </thead>
                <tbody>
                  {data.plazas.map((p) => (
                    <tr key={`${p.plaza_number}-${p.assignment_id ?? "vacant"}`} className="border-t border-border/60">
                      <td className="px-3 py-2 font-medium text-ink">Plaza {p.plaza_number}</td>
                      <td className="px-3 py-2">
                        {p.is_vacant ? (
                          <SiteCorpStatusBadge status="warning">Vacante</SiteCorpStatusBadge>
                        ) : (
                          <span className="text-ink">{p.worker_name || "—"}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-ink">{formatHours(p.horas_teoricas)}</td>
                      <td className="px-3 py-2 text-right font-mono text-ink">{formatHours(p.horas_reales)}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        <span className={p.exceso > 0 ? "font-semibold text-sitecorp-warning" : "text-muted-foreground"}>
                          {formatHours(p.exceso)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SiteCorpCard>

          {/* Vista mensual: 2 líneas por día (teórico vs real) */}
          <SiteCorpCard>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-ink">Detalle diario</h3>
              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <span>Línea superior: rotación teórica</span>
                <span>Línea inferior: asignación real</span>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {data.days.map((day) => {
                const hasManual = day.shifts.some((s) => s.source === "MANUAL")
                const hasLocked = day.shifts.some((s) => s.is_locked)
                return (
                  <div
                    key={day.date}
                    className="flex flex-col justify-between rounded-xl border border-border bg-card p-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-ink">{formatDayShort(day.date)}</span>
                        <div className="flex items-center gap-1">
                          {hasManual && <Badge variant="outline">Manual</Badge>}
                          {hasLocked && (
                            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" title="Mes cerrado">
                              <Lock className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Línea 1: Teórico */}
                      <div className="rounded-md bg-muted/40 px-2.5 py-1.5 text-xs">
                        <span className="font-medium text-muted-foreground">Teórico: </span>
                        {day.theoretical_plaza !== null ? (
                          <span className="text-ink">
                            Plaza {day.theoretical_plaza}
                            {day.theoretical_is_vacant
                              ? " (vacante)"
                              : day.theoretical_worker_name
                              ? ` · ${day.theoretical_worker_name}`
                              : ""}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </div>

                      {/* Línea 2: Real */}
                      <div className="space-y-1 text-xs">
                        <span className="font-medium text-muted-foreground">Real: </span>
                        {day.is_uncovered ? (
                          <SiteCorpStatusBadge status="danger">Sin cubrir</SiteCorpStatusBadge>
                        ) : day.shifts.length === 0 ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <div className="space-y-1 pt-0.5">
                            {day.shifts.map((s) => (
                              <div
                                key={s.id}
                                className="flex flex-wrap items-center justify-between gap-1 rounded-md border border-border/70 px-2 py-1"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-medium text-ink">{s.worker_name}</p>
                                  <p className="text-[11px] text-muted-foreground">
                                    {formatTimeRange(s.start_at, s.end_at)} · {formatHours(s.hours_in_month)}
                                    {s.plaza_number ? ` · P${s.plaza_number}` : ""}
                                  </p>
                                </div>
                                {canManage && !s.is_locked && (
                                  <button
                                    type="button"
                                    onClick={() => openSwapDialog(day, s)}
                                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-ink"
                                    title="Intercambiar turno"
                                  >
                                    <ArrowLeftRight className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {canManage && !hasLocked && (
                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border/60 pt-2">
                        <SiteCorpButton variant="outline" size="sm" onClick={() => openEditDialog(day)}>
                          <UserCog className="mr-1.5 h-3.5 w-3.5" />
                          Cambiar
                        </SiteCorpButton>
                        {hasManual && (
                          <SiteCorpButton
                            variant="outline"
                            size="sm"
                            disabled={saving}
                            onClick={() => handleRevertToAuto(day)}
                          >
                            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                            Auto
                          </SiteCorpButton>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </SiteCorpCard>
        </>
      ) : null}

      {/* Diálogo: asignación manual */}
      <Dialog
        open={Boolean(editingDay)}
        onOpenChange={(open) => {
          if (!open) {
            setEditingDay(null)
            setManualWarnings([])
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Asignar turno manual {editingDay ? `— ${formatDayShort(editingDay.date)}` : ""}
            </DialogTitle>
            <DialogDescription>
              El cambio quedará marcado como manual y se respetará en los próximos recálculos salvo ausencia.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Trabajador *</Label>
              <SiteCorpSelect
                value={selectedAssignmentId}
                onValueChange={(val) => {
                  setSelectedAssignmentId(val)
                  setManualWarnings([])
                }}
              >
                <option value="">Seleccionar trabajador</option>
                {data?.workers.map((w) => (
                  <option key={w.assignment_id} value={w.assignment_id}>
                    {w.worker_name} {w.plaza_number ? `(Plaza ${w.plaza_number})` : ""}
                  </option>
                ))}
              </SiteCorpSelect>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="shift-custom-start">Inicio tramo (opcional)</Label>
                <SiteCorpInput
                  id="shift-custom-start"
                  type="datetime-local"
                  value={customStartAt}
                  onChange={(e) => setCustomStartAt(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="shift-custom-end">Fin tramo (opcional)</Label>
                <SiteCorpInput
                  id="shift-custom-end"
                  type="datetime-local"
                  value={customEndAt}
                  onChange={(e) => setCustomEndAt(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="shift-manual-notes">Observaciones</Label>
              <SiteCorpInput
                id="shift-manual-notes"
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
                placeholder="Motivo del cambio (opcional)"
              />
            </div>

            {manualWarnings.length > 0 && (
              <SiteCorpAlert type="warning" title="Avisos antes de guardar">
                <ul className="list-disc space-y-1 pl-4 text-sm">
                  {manualWarnings.map((w, idx) => (
                    <li key={idx}>{w.message || w.reason}</li>
                  ))}
                </ul>
              </SiteCorpAlert>
            )}

            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <SiteCorpButton variant="outline" onClick={() => setEditingDay(null)} disabled={saving}>
                Cancelar
              </SiteCorpButton>
              {manualWarnings.length > 0 ? (
                <SiteCorpButton onClick={() => handleSaveManual(true)} disabled={saving}>
                  Continuar de todos modos
                </SiteCorpButton>
              ) : (
                <SiteCorpButton
                  onClick={() => handleSaveManual(false)}
                  disabled={saving || !selectedAssignmentId}
                >
                  Guardar turno
                </SiteCorpButton>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Diálogo: intercambio de dos turnos */}
      <Dialog
        open={Boolean(swapSourceShift)}
        onOpenChange={(open) => {
          if (!open) {
            setSwapSourceShift(null)
            setSwapWarnings([])
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Intercambiar turnos</DialogTitle>
            <DialogDescription>
              {swapSourceShift && swapSourceDate
                ? `Intercambiar el turno de ${swapSourceShift.worker_name} (${formatDayShort(swapSourceDate)}) con otro turno del mes.`
                : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Turno destino *</Label>
              <SiteCorpSelect
                value={swapTargetShiftId}
                onValueChange={(val) => {
                  setSwapTargetShiftId(val)
                  setSwapWarnings([])
                }}
              >
                <option value="">Seleccionar turno</option>
                {allShiftsInMonth
                  .filter((item) => item.shift.id !== swapSourceShift?.id && !item.shift.is_locked)
                  .map((item) => (
                    <option key={item.shift.id} value={item.shift.id}>
                      {formatDayShort(item.date)} — {item.shift.worker_name} ({formatTimeRange(item.shift.start_at, item.shift.end_at)})
                    </option>
                  ))}
              </SiteCorpSelect>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="swap-notes">Observaciones</Label>
              <SiteCorpInput
                id="swap-notes"
                value={swapNotes}
                onChange={(e) => setSwapNotes(e.target.value)}
                placeholder="Motivo del intercambio (opcional)"
              />
            </div>

            {swapWarnings.length > 0 && (
              <SiteCorpAlert type="warning" title="Avisos antes de intercambiar">
                <ul className="list-disc space-y-1 pl-4 text-sm">
                  {swapWarnings.map((w, idx) => (
                    <li key={idx}>{w.message || w.reason}</li>
                  ))}
                </ul>
              </SiteCorpAlert>
            )}

            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <SiteCorpButton variant="outline" onClick={() => setSwapSourceShift(null)} disabled={saving}>
                Cancelar
              </SiteCorpButton>
              {swapWarnings.length > 0 ? (
                <SiteCorpButton onClick={() => handleConfirmSwap(true)} disabled={saving}>
                  Intercambiar de todos modos
                </SiteCorpButton>
              ) : (
                <SiteCorpButton
                  onClick={() => handleConfirmSwap(false)}
                  disabled={saving || !swapTargetShiftId}
                >
                  Confirmar intercambio
                </SiteCorpButton>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default PositionShiftCalendar
