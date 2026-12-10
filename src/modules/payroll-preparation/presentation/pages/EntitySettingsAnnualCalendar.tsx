import * as React from "react"
import { useNavigate } from "react-router-dom"
import { useActiveEntityId } from "@/contexts/CurrentEntityContext"
import { useEntityPermissions } from "@/modules/access-control/presentation/hooks/use-entity-permissions"
import { SiteCorpPageHeader } from "@/shared/components/ui/sitecorp-page-header"
import { SiteCorpCard } from "@/shared/components/ui/sitecorp-card"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { SiteCorpSelect } from "@/shared/components/ui/sitecorp-select"
import { SelectItem } from "@/shared/components/ui/select"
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
import {
  MONTH_LABELS,
  buildStandardCubaHolidaysForYear,
  createEntityAnnualHoliday,
  editEntityAnnualHoliday,
  fetchEntityAnnualHolidays,
  formatDateDMY,
  removeEntityAnnualHoliday,
  type EntityAnnualHoliday,
} from "@/modules/payroll-preparation"
import { todayIsoInCuba } from "@/utils/cuba-date"
import { showError, showSuccess } from "@/utils/toast"
import {
  ArrowLeft,
  CalendarDays,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react"

const WEEKDAY_LABELS = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
]

function getWeekdayLabel(isoDate: string): string {
  const parts = isoDate.split("-").map(Number)
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return "—"
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
  return WEEKDAY_LABELS[d.getUTCDay()] || "—"
}

function getMonthLabel(isoDate: string): string {
  const m = Number(isoDate.slice(5, 7))
  return MONTH_LABELS[m - 1] || "—"
}

const EntitySettingsAnnualCalendar: React.FC = () => {
  const entityId = useActiveEntityId()
  const navigate = useNavigate()
  const { permissions: entityPermissions } = useEntityPermissions(entityId)

  const currentYear = Number(todayIsoInCuba().slice(0, 4)) || new Date().getFullYear()
  const [selectedYear, setSelectedYear] = React.useState<number>(currentYear)
  const [holidays, setHolidays] = React.useState<EntityAnnualHoliday[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editingHoliday, setEditingHoliday] = React.useState<EntityAnnualHoliday | null>(null)
  const [holidayDate, setHolidayDate] = React.useState("")
  const [holidayName, setHolidayName] = React.useState("")
  const [holidayNotes, setHolidayNotes] = React.useState("")
  const [formError, setFormError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  const [preloading, setPreloading] = React.useState(false)
  const [deletingHoliday, setDeletingHoliday] = React.useState<EntityAnnualHoliday | null>(null)
  const [deleting, setDeleting] = React.useState(false)

  const canManage =
    entityPermissions.includes("prenomina.manage") ||
    entityPermissions.includes("organization.manage")

  const yearOptions = React.useMemo(() => {
    const start = Math.min(currentYear - 2, 2024)
    const end = Math.max(currentYear + 1, 2031)
    const years: number[] = []
    for (let y = start; y <= end; y++) {
      years.push(y)
    }
    return years
  }, [currentYear])

  const loadHolidays = React.useCallback(
    async (silent = false) => {
      if (!entityId) return
      if (!silent) {
        setLoading(true)
        setError(null)
      }
      try {
        const list = await fetchEntityAnnualHolidays(entityId, selectedYear)
        setHolidays(list)
      } catch (err) {
        const msg = err instanceof Error ? err.message : "No se pudieron cargar los días feriados"
        if (silent) showError(msg)
        else setError(msg)
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [entityId, selectedYear]
  )

  React.useEffect(() => {
    void loadHolidays(false)
  }, [loadHolidays])

  const openCreateDialog = () => {
    setEditingHoliday(null)
    setHolidayDate(`${selectedYear}-01-01`)
    setHolidayName("")
    setHolidayNotes("")
    setFormError(null)
    setDialogOpen(true)
  }

  const openEditDialog = (holiday: EntityAnnualHoliday) => {
    setEditingHoliday(holiday)
    setHolidayDate(holiday.holiday_date)
    setHolidayName(holiday.name)
    setHolidayNotes(holiday.notes || "")
    setFormError(null)
    setDialogOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!entityId) return
    setFormError(null)

    const trimmedDate = holidayDate.trim()
    const trimmedName = holidayName.trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      setFormError("Selecciona una fecha válida.")
      return
    }
    if (!trimmedName) {
      setFormError("Escribe el nombre o motivo del día feriado.")
      return
    }

    setSubmitting(true)
    try {
      const targetYear = Number(trimmedDate.slice(0, 4))
      if (editingHoliday) {
        await editEntityAnnualHoliday(editingHoliday.id, {
          holiday_date: trimmedDate,
          name: trimmedName,
          notes: holidayNotes.trim() || null,
        })
        showSuccess("Día feriado actualizado.")
      } else {
        await createEntityAnnualHoliday(entityId, {
          holiday_date: trimmedDate,
          name: trimmedName,
          notes: holidayNotes.trim() || null,
        })
        showSuccess("Día feriado añadido al calendario anual.")
      }
      setDialogOpen(false)
      if (targetYear !== selectedYear) {
        setSelectedYear(targetYear)
      } else {
        await loadHolidays(true)
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo guardar el día feriado.")
    } finally {
      setSubmitting(false)
    }
  }

  const handlePreloadStandardHolidays = async () => {
    if (!entityId) return
    const standard = buildStandardCubaHolidaysForYear(selectedYear)
    const existingDates = new Set(holidays.map((h) => h.holiday_date))
    const missing = standard.filter((item) => !existingDates.has(item.holiday_date))

    if (missing.length === 0) {
      showSuccess(`Todos los feriados nacionales de ${selectedYear} ya están registrados.`)
      return
    }

    setPreloading(true)
    try {
      for (const item of missing) {
        await createEntityAnnualHoliday(entityId, item)
      }
      showSuccess(`Se añadieron ${missing.length} día(s) feriado(s) al calendario ${selectedYear}.`)
      await loadHolidays(true)
    } catch (err) {
      showError(err instanceof Error ? err.message : "No se pudieron precargar los feriados.")
    } finally {
      setPreloading(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deletingHoliday) return
    setDeleting(true)
    try {
      await removeEntityAnnualHoliday(deletingHoliday.id)
      showSuccess("Día feriado eliminado del calendario.")
      setDeletingHoliday(null)
      await loadHolidays(true)
    } catch (err) {
      showError(err instanceof Error ? err.message : "No se pudo eliminar el día feriado.")
    } finally {
      setDeleting(false)
    }
  }

  const monthsWithHolidaysCount = React.useMemo(
    () => new Set(holidays.map((h) => h.holiday_date.slice(0, 7))).size,
    [holidays]
  )

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <SiteCorpPageHeader
        title="Calendario anual"
        description="Define los días feriados del año para descontarlos de la prenómina ordinaria y habilitar prenóminas de feriados."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SiteCorpButton variant="outline" onClick={() => navigate("/settings")}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Volver a Ajustes
            </SiteCorpButton>
            {canManage && (
              <>
                <SiteCorpButton
                  variant="outline"
                  onClick={handlePreloadStandardHolidays}
                  disabled={preloading || loading}
                >
                  {preloading ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="mr-2 h-4 w-4" />
                  )}
                  Precargar feriados nacionales
                </SiteCorpButton>
                <SiteCorpButton onClick={openCreateDialog}>
                  <Plus className="mr-2 h-4 w-4" />
                  Añadir feriado
                </SiteCorpButton>
              </>
            )}
          </div>
        }
      />

      <SiteCorpAlert type="info" title="Cómo influye el calendario anual en Prenómina">
        Cada día feriado configurado se descuenta automáticamente de los días laborables propuestos de la{" "}
        <strong>prenómina ordinaria</strong> de ese mes y permite crear una o más{" "}
        <strong>prenóminas de días feriados</strong> con nombre propio para precalcular y ajustar su pago según
        el horario real de cada puesto.
      </SiteCorpAlert>

      <SiteCorpCard className="p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="w-full sm:w-56">
            <Label htmlFor="annual-calendar-year">Año del calendario</Label>
            <SiteCorpSelect
              value={String(selectedYear)}
              onValueChange={(value) => setSelectedYear(Number(value))}
            >
              {yearOptions.map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SiteCorpSelect>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-medium text-ink">
              <CalendarDays className="h-4 w-4 text-sitecorp-primary" />
              {holidays.length} feriado(s) en {selectedYear}
            </span>
            <span>·</span>
            <span>{monthsWithHolidaysCount} mes(es) con días feriados</span>
          </div>
        </div>
      </SiteCorpCard>

      {error && (
        <SiteCorpAlert type="danger" title="Error al cargar el calendario">
          {error}
        </SiteCorpAlert>
      )}

      {loading ? (
        <SiteCorpCard className="flex items-center justify-center p-12 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          Cargando calendario {selectedYear}...
        </SiteCorpCard>
      ) : holidays.length === 0 ? (
        <SiteCorpCard className="p-6 sm:p-8 text-center">
          <CalendarDays className="mx-auto h-10 w-10 text-muted-foreground/60" />
          <h3 className="mt-3 text-base font-semibold text-ink">
            No hay días feriados configurados para {selectedYear}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Añade los días feriados del año manualmente o usa el botón de precarga de feriados nacionales.
          </p>
          {canManage && (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <SiteCorpButton variant="outline" onClick={handlePreloadStandardHolidays} disabled={preloading}>
                <Sparkles className="mr-2 h-4 w-4" />
                Precargar feriados nacionales
              </SiteCorpButton>
              <SiteCorpButton onClick={openCreateDialog}>
                <Plus className="mr-2 h-4 w-4" />
                Añadir feriado
              </SiteCorpButton>
            </div>
          )}
        </SiteCorpCard>
      ) : (
        <SiteCorpCard className="overflow-hidden">
          <div className="w-full min-w-0 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Fecha</th>
                  <th className="px-4 py-3 font-medium">Día</th>
                  <th className="px-4 py-3 font-medium">Mes</th>
                  <th className="px-4 py-3 font-medium">Nombre / Motivo</th>
                  <th className="px-4 py-3 font-medium">Observaciones</th>
                  {canManage && <th className="px-4 py-3 text-right font-medium">Acciones</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {holidays.map((holiday) => (
                  <tr key={holiday.id} className="hover:bg-muted/30">
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">
                      {formatDateDMY(holiday.holiday_date)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {getWeekdayLabel(holiday.holiday_date)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {getMonthLabel(holiday.holiday_date)}
                    </td>
                    <td className="px-4 py-3 font-medium text-ink">{holiday.name}</td>
                    <td className="px-4 py-3 text-muted-foreground">{holiday.notes || "—"}</td>
                    {canManage && (
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <SiteCorpButton
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditDialog(holiday)}
                            title="Editar feriado"
                          >
                            <Pencil className="h-4 w-4" />
                          </SiteCorpButton>
                          <SiteCorpButton
                            variant="ghost"
                            size="sm"
                            className="text-sitecorp-danger hover:text-sitecorp-danger"
                            onClick={() => setDeletingHoliday(holiday)}
                            title="Eliminar feriado"
                          >
                            <Trash2 className="h-4 w-4" />
                          </SiteCorpButton>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SiteCorpCard>
      )}

      {/* Dialogo Crear / Editar día feriado */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingHoliday ? "Editar día feriado" : "Añadir día feriado"}
            </DialogTitle>
            <DialogDescription>
              El feriado actualizará automáticamente los cálculos de prenómina en borrador de ese mes.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            {formError && (
              <SiteCorpAlert type="danger" title="No se pudo guardar">
                {formError}
              </SiteCorpAlert>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="holiday-date-input">Fecha del feriado</Label>
              <SiteCorpInput
                id="holiday-date-input"
                type="date"
                value={holidayDate}
                onChange={(e) => setHolidayDate(e.target.value)}
                required
              />
              {holidayDate && /^\d{4}-\d{2}-\d{2}$/.test(holidayDate) && (
                <p className="text-xs text-muted-foreground">
                  Corresponde a: {getWeekdayLabel(holidayDate)} ({getMonthLabel(holidayDate)})
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="holiday-name-input">Nombre del feriado</Label>
              <SiteCorpInput
                id="holiday-name-input"
                type="text"
                placeholder="Ej. Día Internacional de los Trabajadores"
                value={holidayName}
                onChange={(e) => setHolidayName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="holiday-notes-input">Observaciones (opcional)</Label>
              <Textarea
                id="holiday-notes-input"
                placeholder="Ej. Feriado nacional o receso laboral autorizado"
                value={holidayNotes}
                onChange={(e) => setHolidayNotes(e.target.value)}
                rows={2}
              />
            </div>
            <DialogFooter>
              <SiteCorpButton
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={submitting}
              >
                Cancelar
              </SiteCorpButton>
              <SiteCorpButton type="submit" disabled={submitting}>
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editingHoliday ? "Guardar cambios" : "Añadir feriado"}
              </SiteCorpButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialogo Confirmar eliminación */}
      <Dialog
        open={Boolean(deletingHoliday)}
        onOpenChange={(open) => {
          if (!open) setDeletingHoliday(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Eliminar día feriado</DialogTitle>
            <DialogDescription>
              ¿Seguro que deseas eliminar{" "}
              <strong>
                {deletingHoliday?.name} (
                {deletingHoliday ? formatDateDMY(deletingHoliday.holiday_date) : ""})
              </strong>
              ? Se actualizarán las prenóminas en borrador de ese mes.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <SiteCorpButton
              type="button"
              variant="outline"
              onClick={() => setDeletingHoliday(null)}
              disabled={deleting}
            >
              Cancelar
            </SiteCorpButton>
            <SiteCorpButton
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={deleting}
            >
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Eliminar
            </SiteCorpButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default EntitySettingsAnnualCalendar
