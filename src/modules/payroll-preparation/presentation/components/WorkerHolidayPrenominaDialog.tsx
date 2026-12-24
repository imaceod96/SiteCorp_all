import * as React from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog"
import { Label } from "@/shared/components/ui/label"
import { Input } from "@/shared/components/ui/input"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { toRomanNumeral } from "@/utils/cuba-date"
import {
  formatDateDMY,
  formatHours,
  formatMoney,
  formatMoneyWithCurrency,
  formatTenureLabel,
} from "@/modules/payroll-preparation/domain/formatters"
import {
  ROTATION_HOLIDAY_DAYS_LABEL,
  computeHolidayConfigPreview,
} from "@/modules/payroll-preparation/domain/rules"
import type {
  PrenominaHolidayEntry,
  PrenominaPeriod,
  PrenominaWorkerEntry,
} from "@/modules/payroll-preparation/domain/entities"

export type HolidayWorkerChoice = "WORKED_DOUBLE" | "NOT_WORKED_PAY_SIMPLE" | "NOT_PAID_REMOVE"

interface WorkerHolidayPrenominaDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  period: PrenominaPeriod | null
  entry: PrenominaWorkerEntry | null
  holidayEntries: PrenominaHolidayEntry[]
  readOnly: boolean
  onSave: (
    items: Array<{
      id: string
      worked: boolean
      pay_if_not_worked: boolean
      payment_multiplier: 1 | 2
      pay_tenure: boolean
      tenure_multiplier: 1 | 2
      daily_hours?: number
    }>
  ) => Promise<void>
}

const WorkerHolidayPrenominaDialog: React.FC<WorkerHolidayPrenominaDialogProps> = ({
  open,
  onOpenChange,
  period,
  entry,
  holidayEntries,
  readOnly,
  onSave,
}) => {
  const [selectedChoice, setSelectedChoice] =
    React.useState<HolidayWorkerChoice>("NOT_WORKED_PAY_SIMPLE")
  const [hoursById, setHoursById] = React.useState<Record<string, string>>({})
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!open || !entry) return
    if (entry.holiday_worked) {
      setSelectedChoice("WORKED_DOUBLE")
    } else if (entry.holiday_pay_if_not_worked === false) {
      setSelectedChoice("NOT_PAID_REMOVE")
    } else {
      setSelectedChoice("NOT_WORKED_PAY_SIMPLE")
    }
    const nextHours: Record<string, string> = {}
    holidayEntries.forEach((h) => {
      nextHours[h.id] = String(Number(h.daily_hours ?? 0))
    })
    setHoursById(nextHours)
    setError(null)
  }, [open, entry, holidayEntries])

  if (!entry) return null

  const currency = entry.salary_currency || "CUP"
  const worked = selectedChoice === "WORKED_DOUBLE"
  const payIfNotWorked = selectedChoice === "NOT_WORKED_PAY_SIMPLE"
  const paymentMultiplier: 1 | 2 = worked ? 2 : 1
  const payTenure = worked && entry.tenure_status === "OK"
  const tenureMultiplier: 1 | 2 = worked ? 2 : 1

  const resolveDayHours = (h: PrenominaHolidayEntry): number => {
    if (!worked) return Number(h.daily_hours ?? 0)
    const raw = hoursById[h.id]
    if (raw === undefined || raw.trim() === "") return 0
    const parsed = Number(raw.replace(",", "."))
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
  }

  const dayHoursList = holidayEntries.map((h) => {
    const dh = resolveDayHours(h)
    const baseWorkday = Number(entry.workday_hours || 8)
    const dw =
      worked && baseWorkday > 0
        ? Math.round((dh / baseWorkday) * 100) / 100
        : h.day_weight !== undefined && h.day_weight !== null
          ? Number(h.day_weight)
          : dh <= 0
            ? 0
            : dh <= 4.5
              ? 0.5
              : 1
    return {
      dayWeight: dw,
      dailyHours: dh,
    }
  })
  const totalBaseHours = dayHoursList.reduce((acc, d) => acc + d.dailyHours, 0)
  const totalBaseDays = dayHoursList.reduce((acc, d) => acc + d.dayWeight, 0)

  const preview = computeHolidayConfigPreview({
    salaryScaleAmount: entry.salary_scale_amount,
    tenureBaseAmount: entry.tenure_base_amount,
    dayHoursList,
    config: {
      worked,
      payIfNotWorked,
      paymentMultiplier,
      payTenure,
      tenureMultiplier,
    },
  })

  const multipleHolidays = holidayEntries.length > 1

  const handleSave = async () => {
    setError(null)
    if (worked) {
      for (const h of holidayEntries) {
        const raw = (hoursById[h.id] ?? "").trim().replace(",", ".")
        const parsed = Number(raw)
        if (raw === "" || !Number.isFinite(parsed) || parsed < 0 || parsed > 24) {
          setError(
            `Las horas reales trabajadas del ${formatDateDMY(h.holiday_date)} deben ser un número entre 0 y 24.`
          )
          return
        }
      }
    }

    setSaving(true)
    try {
      const items = holidayEntries.map((h) => ({
        id: h.id,
        worked,
        pay_if_not_worked: payIfNotWorked,
        payment_multiplier: paymentMultiplier,
        pay_tenure: payTenure,
        tenure_multiplier: tenureMultiplier,
        ...(worked ? { daily_hours: Math.round(resolveDayHours(h) * 100) / 100 } : {}),
      }))
      await onSave(items)
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el ajuste de feriados")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{entry.worker_name_snapshot}</DialogTitle>
          <DialogDescription>
            {period?.name || "Prenómina de días feriados"} · {entry.job_name_snapshot || "Sin cargo"} (
            {entry.position_name_snapshot || "Sin puesto"})
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {error && <SiteCorpAlert type="danger">{error}</SiteCorpAlert>}

          {/* Datos base del trabajador */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/30 p-3.5 text-sm min-[420px]:grid-cols-2 sm:grid-cols-3">
            <div>
              <div className="text-xs text-muted-foreground">Grupo escala</div>
              <div className="font-medium text-ink">
                {entry.salary_group_sequence !== null && entry.salary_group_sequence !== undefined
                  ? `Grupo ${toRomanNumeral(entry.salary_group_sequence)}`
                  : "—"}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Salario escala</div>
              <div className="font-medium text-ink">
                {entry.salary_scale_amount !== null
                  ? formatMoneyWithCurrency(entry.salary_scale_amount, currency)
                  : "No configurado"}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Tarifa por hora (÷ 190.6)</div>
              <div className="font-medium text-ink">
                {formatMoneyWithCurrency(preview.hourlyRate, currency)}/h
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Antigüedad</div>
              <div className="font-medium text-ink">
                {entry.tenure_status === "NO_START_DATE"
                  ? "Sin fecha de incorporación"
                  : entry.tenure_status === "NO_BAND"
                    ? "Sin tramo configurado"
                    : formatTenureLabel(entry.tenure_years, entry.tenure_months)}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Base antigüedad / mes</div>
              <div className="font-medium text-ink">
                {formatMoneyWithCurrency(entry.tenure_base_amount ?? 0, currency)}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Tarifa antigüedad / h (÷ 190.6)</div>
              <div className="font-medium text-ink">
                {formatMoneyWithCurrency(preview.tenureHourlyRate, currency)}/h
              </div>
            </div>
          </div>

          {/* Feriados incluidos según horario del puesto */}
          <div className="rounded-xl border border-border bg-card p-3.5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-ink">
                {multipleHolidays ? "Feriados incluidos en esta prenómina" : "Día feriado incluido"}
              </span>
              <span className="text-xs text-muted-foreground">
                {entry.position_schedule_mode === "ROTATIVO"
                  ? `${ROTATION_HOLIDAY_DAYS_LABEL} · ${formatHours(totalBaseHours)} h`
                  : `Horas reales base: ${formatHours(totalBaseDays)} d · ${formatHours(totalBaseHours)} h`}
              </span>
            </div>
            {holidayEntries.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                No hay días feriados dentro de la vigencia activa de este trabajador en el mes.
              </p>
            ) : (
              <ul className="mt-2 space-y-2 text-xs text-muted-foreground">
                {holidayEntries.map((h) => {
                  const effH = resolveDayHours(h)
                  return (
                    <li key={h.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-ink">{formatDateDMY(h.holiday_date)}</strong> ·{" "}
                        {h.holiday_name_snapshot}
                      </span>
                      {worked && !readOnly ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Label
                            htmlFor={`holiday-hours-${h.id}`}
                            className="text-xs text-muted-foreground"
                          >
                            Horas reales:
                          </Label>
                          <Input
                            id={`holiday-hours-${h.id}`}
                            type="number"
                            min={0}
                            max={24}
                            step={0.5}
                            value={hoursById[h.id] ?? ""}
                            onChange={(e) =>
                              setHoursById((prev) => ({ ...prev, [h.id]: e.target.value }))
                            }
                            className="h-7 w-20 text-right text-xs"
                          />
                          <span className="font-medium text-emerald-700 dark:text-emerald-400">
                            × 2 = {formatHours(effH * 2)} h
                          </span>
                        </div>
                      ) : (
                        <span>
                          {effH > 0
                            ? `${formatHours(h.day_weight)} d (${formatHours(effH)} h reales${
                                worked ? ` → ${formatHours(effH * 2)} h pagadas` : ""
                              })`
                            : "Día no laborable (0 h)"}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          {/* Selector simplificado de 3 opciones directas */}
          <div className="space-y-2.5">
            <Label className="text-sm font-semibold text-ink">
              Condición del trabajador en el feriado
            </Label>
            <div className="space-y-2">
              {/* Opción 1: Sí trabajó */}
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setSelectedChoice("WORKED_DOUBLE")}
                className={`w-full rounded-xl border p-3.5 text-left transition-all ${
                  selectedChoice === "WORKED_DOUBLE"
                    ? "border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600 dark:bg-emerald-950/20"
                    : "border-border bg-background hover:bg-muted/40"
                } ${readOnly ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-ink">Sí trabajó el día feriado</span>
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                    Pago doble (2×) + Antigüedad doble (2×)
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Se abona el doble de las horas reales trabajadas ese día (ej. 8 h → 16 h, 6 h → 12 h)
                  tanto en salario escala como en antigüedad.
                </p>
              </button>

              {/* Opción 2: No trabajó pero sí se le paga */}
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setSelectedChoice("NOT_WORKED_PAY_SIMPLE")}
                className={`w-full rounded-xl border p-3.5 text-left transition-all ${
                  selectedChoice === "NOT_WORKED_PAY_SIMPLE"
                    ? "border-sitecorp-primary bg-sitecorp-primary/10 ring-1 ring-sitecorp-primary"
                    : "border-border bg-background hover:bg-muted/40"
                } ${readOnly ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-ink">No trabajó, pero sí se le paga</span>
                  <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">
                    Normal sencillo (1×) · Sin antigüedad
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Se abona como jornada normal sencilla (1×) según las horas reales del día en el horario
                  del puesto, sin pago de antigüedad.
                </p>
              </button>

              {/* Opción 3: No se le va a pagar (se quita de la prenómina) */}
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setSelectedChoice("NOT_PAID_REMOVE")}
                className={`w-full rounded-xl border p-3.5 text-left transition-all ${
                  selectedChoice === "NOT_PAID_REMOVE"
                    ? "border-sitecorp-danger bg-red-50/70 ring-1 ring-sitecorp-danger dark:bg-red-950/20"
                    : "border-border bg-background hover:bg-muted/40"
                } ${readOnly ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-ink">No se le va a pagar</span>
                  <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-900/40 dark:text-red-300">
                    Quitar de la prenómina
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  El trabajador se elimina de esta prenómina de feriados y no aparecerá en el archivo Excel
                  descargado.
                </p>
              </button>
            </div>
          </div>

          {/* Previsualización del cálculo */}
          <div className="rounded-xl border-2 border-sitecorp-primary/25 bg-sitecorp-primary/5 p-3.5 text-sm">
            {selectedChoice === "NOT_PAID_REMOVE" ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-sitecorp-danger">
                  Trabajador no pagado: se quitará de esta prenómina al guardar
                </span>
                <span className="text-base font-semibold text-muted-foreground">
                  {formatMoneyWithCurrency(0, currency)}
                </span>
              </div>
            ) : !preview.includedInExcel ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-muted-foreground">
                  0.00 horas laborables en los feriados según horario del puesto
                </span>
                <span className="text-base font-semibold text-ink">
                  {formatMoneyWithCurrency(0, currency)}
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2 sm:grid-cols-4">
                <div>
                  <div className="text-xs text-muted-foreground">Horas pagadas</div>
                  <div className="font-semibold text-ink">{formatHours(preview.payableHours)} h</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">
                    Salario escala {worked ? "(2×)" : "(1×)"}
                  </div>
                  <div className="font-semibold text-ink">{formatMoney(preview.scaleSalaryPayment)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">
                    Antigüedad {worked ? "(2×)" : "(0 CUP)"}
                  </div>
                  <div className="font-semibold text-ink">{formatMoney(preview.tenurePayment)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Total trabajador</div>
                  <div className="text-base font-semibold text-sitecorp-primary">
                    {formatMoneyWithCurrency(preview.totalPayment, currency)}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <SiteCorpButton type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {readOnly ? "Cerrar" : "Cancelar"}
          </SiteCorpButton>
          {!readOnly && (
            <SiteCorpButton
              type="button"
              variant={selectedChoice === "NOT_PAID_REMOVE" ? "destructive" : "default"}
              onClick={handleSave}
              disabled={saving}
            >
              {saving
                ? "Guardando..."
                : selectedChoice === "NOT_PAID_REMOVE"
                  ? "Quitar de la prenómina"
                  : "Guardar ajuste"}
            </SiteCorpButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default WorkerHolidayPrenominaDialog
