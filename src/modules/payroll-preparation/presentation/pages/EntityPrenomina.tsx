import * as React from "react"
import { useNavigate } from "react-router-dom"
import { useActiveEntityId, useCurrentEntity } from "@/contexts/CurrentEntityContext"
import { useAuth } from "@/contexts/AuthContext"
import { useEntityPermissions } from "@/modules/access-control/presentation/hooks/use-entity-permissions"
import { SiteCorpPageHeader } from "@/shared/components/ui/sitecorp-page-header"
import { SiteCorpCard } from "@/shared/components/ui/sitecorp-card"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { SiteCorpLoading } from "@/shared/components/ui/sitecorp-loading"
import { SiteCorpStatusBadge } from "@/shared/components/ui/sitecorp-status-badge"
import { SiteCorpSelect } from "@/shared/components/ui/sitecorp-select"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { SiteCorpCheckbox } from "@/shared/components/ui/sitecorp-checkbox"
import { SelectItem } from "@/shared/components/ui/select"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/components/ui/alert-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog"
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/shared/components/ui/table"
import { Label } from "@/shared/components/ui/label"
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
  Unlock,
} from "lucide-react"
import WorkerPrenominaDialog from "@/modules/payroll-preparation/presentation/components/WorkerPrenominaDialog"
import WorkerHolidayPrenominaDialog from "@/modules/payroll-preparation/presentation/components/WorkerHolidayPrenominaDialog"
import { FilterBuilder } from "@/shared/components/filter-builder"
import { useEntityFilters } from "@/modules/organization-structure/presentation/hooks/use-entity-filters"
import { academicCategoryLabel, ROTATIVO_SCHEDULE_ENABLED } from "@/modules/organization-structure"
import { toRomanNumeral } from "@/utils/cuba-date"
import { fetchContractAlerts } from "@/modules/contracts"
import {
  MONTH_LABELS,
  PRENOMINA_STATUS_LABELS,
  PRENOMINA_TYPE_LABELS,
  ROTATION_HOLIDAY_DAYS_LABEL,
  buildPrenominaFileName,
  buildPrenominaWorkbookBlob,
  canDeletePrenominaPeriod,
  canManagePrenomina,
  canViewPrenomina,
  closePrenominaPeriod,
  countUncoveredHolidaysInMonth,
  createPrenominaPeriod,
  deletePrenominaNight,
  deletePrenominaPeriod,
  fetchAssignmentScheduleModes,
  fetchEntityAnnualHolidays,
  fetchEntityHasRotativoPositions,
  fetchPrenominaEntries,
  fetchPrenominaHolidayEntries,
  fetchPrenominaNights,
  fetchPrenominaPeriod,
  fetchPrenominaPeriodTotals,
  fetchPrenominaPeriods,
  fetchPrenominaRotationSeats,
  fetchRotationExportContext,
  formatDateDMY,
  formatHours,
  formatMissingHolidayPrenominaWarning,
  formatMissingRotationPrenominaWarning,
  formatMoney,
  formatMoneyWithCurrency,
  formatRotationMissingHolidayWarning,
  getHolidaysInMonth,
  isEntryExcludedByExpiredContract,
  isPeriodClosed,
  isWorkerIncludedInHolidayExcel,
  refreshPrenominaWorkers,
  reopenPrenominaPeriod,
  resetPrenominaRotationNights,
  resolveEntryClaConfig,
  savePrenominaCla,
  savePrenominaExcelBlob,
  savePrenominaHolidayEntries,
  savePrenominaInputs,
  savePrenominaNight,
  savePrenominaRotationOverrides,
  type EntityAnnualHoliday,
  type PrenominaClaConfig,
  type PrenominaHolidayEntry,
  type PrenominaNightEntry,
  type PrenominaPeriod,
  type PrenominaRotationSeat,
  type PrenominaWorkerEntry,
} from "@/modules/payroll-preparation"

interface SaveNightInput {
  id: string | null
  start: string
  end: string
  nights: number
}

const ClaDetail = ({ entry, currency }: { entry: PrenominaWorkerEntry; currency: string }) => {
  if (!entry.cla_applied) {
    return <p className="text-sm text-muted-foreground">CLA no aplicada en este período.</p>
  }
  return (
    <div className="space-y-3 py-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Condiciones Laborales Anormales
      </p>

      {entry.cla_day_enabled && (
        <div className="text-sm">
          <p className="font-medium text-ink">DIURNO</p>
          <p className="text-muted-foreground">
            Minutos trabajados: {entry.cla_day_minutes} min · Horas calculadas:{" "}
            {formatHours(entry.cla_day_hours)} h · Tarifa:{" "}
            {formatMoneyWithCurrency(entry.cla_day_hourly_rate, currency)} ·
            <span className="ml-1 font-medium text-ink">
              Importe: {formatMoneyWithCurrency(entry.cla_day_payment, currency)}
            </span>
          </p>
        </div>
      )}

      {entry.cla_night_enabled && (
        <div className="space-y-1 text-sm">
          <p className="font-medium text-ink">NOCTURNO</p>
          <p className="text-muted-foreground">
            {String(entry.cla_night1_start || "").slice(0, 5)} –{" "}
            {String(entry.cla_night1_end || "").slice(0, 5)} · Minutos: {entry.cla_night1_minutes} min
            · Horas: {formatHours(entry.cla_night1_hours)} h · Tarifa:{" "}
            {formatMoneyWithCurrency(entry.cla_night1_hourly_rate, currency)} ·
            <span className="ml-1 font-medium text-ink">
              Importe: {formatMoneyWithCurrency(entry.cla_night1_payment, currency)}
            </span>
          </p>
          <p className="text-muted-foreground">
            {String(entry.cla_night2_start || "").slice(0, 5)} –{" "}
            {String(entry.cla_night2_end || "").slice(0, 5)} · Minutos: {entry.cla_night2_minutes} min
            · Horas: {formatHours(entry.cla_night2_hours)} h · Tarifa:{" "}
            {formatMoneyWithCurrency(entry.cla_night2_hourly_rate, currency)} ·
            <span className="ml-1 font-medium text-ink">
              Importe: {formatMoneyWithCurrency(entry.cla_night2_payment, currency)}
            </span>
          </p>
        </div>
      )}

      <p className="text-sm font-semibold text-ink">
        TOTAL CLA: {formatMoneyWithCurrency(entry.cla_total_payment, currency)}
      </p>
    </div>
  )
}

const EntityPrenomina = () => {
  const navigate = useNavigate()
  const entityId = useActiveEntityId()
  const { currentEntity } = useCurrentEntity()
  const { isPlatformSuperAdmin, authReady } = useAuth()
  const { permissions, loading: permissionsLoading } = useEntityPermissions(entityId)

  const canView = canViewPrenomina(permissions)
  const canManage = canManagePrenomina(permissions)
  const canDeletePeriod = authReady && canDeletePrenominaPeriod(isPlatformSuperAdmin)
  const canOpenAnnualCalendar =
    canView || permissions.includes("organization.view") || permissions.includes("organization.manage")

  const now = new Date()
  const [year, setYear] = React.useState(now.getFullYear())
  const [month, setMonth] = React.useState(now.getMonth() + 1)

  const [periods, setPeriods] = React.useState<PrenominaPeriod[]>([])
  const [totals, setTotals] = React.useState<Record<string, number>>({})
  const [holidaysByYear, setHolidaysByYear] = React.useState<Record<number, EntityAnnualHoliday[]>>({})
  const [selectedPeriodId, setSelectedPeriodId] = React.useState<string | null>(null)
  const [period, setPeriod] = React.useState<PrenominaPeriod | null>(null)
  const [entries, setEntries] = React.useState<PrenominaWorkerEntry[]>([])
  const [nightsByEntry, setNightsByEntry] = React.useState<Record<string, PrenominaNightEntry[]>>({})
  const [holidayEntriesByWorker, setHolidayEntriesByWorker] = React.useState<
    Record<string, PrenominaHolidayEntry[]>
  >({})
  const [rotationSeats, setRotationSeats] = React.useState<PrenominaRotationSeat[]>([])
  const [hasRotativoPositions, setHasRotativoPositions] = React.useState(false)

  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<{
    type: "success" | "danger" | "info" | "warning"
    message: string
  } | null>(null)

  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [holidayDialogOpen, setHolidayDialogOpen] = React.useState(false)
  const [activeEntry, setActiveEntry] = React.useState<PrenominaWorkerEntry | null>(null)
  const [activeClaConfig, setActiveClaConfig] = React.useState<PrenominaClaConfig | null>(null)
  const [expandedEntryId, setExpandedEntryId] = React.useState<string | null>(null)
  const [periodToDelete, setPeriodToDelete] = React.useState<PrenominaPeriod | null>(null)
  const [closeConfirmOpen, setCloseConfirmOpen] = React.useState(false)

  // Modal para crear prenómina adicional de días feriados
  const [createHolidayModalOpen, setCreateHolidayModalOpen] = React.useState(false)
  const [newHolidayPeriodName, setNewHolidayPeriodName] = React.useState("")
  const [selectedHolidayIds, setSelectedHolidayIds] = React.useState<string[]>([])
  const [createHolidayError, setCreateHolidayError] = React.useState<string | null>(null)

  const entityName = currentEntity?.name || ""

  const yearOptions = React.useMemo(() => {
    const base = new Date().getFullYear()
    const start = Math.min(base - 2, 2024)
    const end = Math.max(base + 1, 2031)
    const years: number[] = []
    for (let y = start; y <= end; y++) {
      years.push(y)
    }
    return years
  }, [])

  const showNotice = (type: "success" | "danger" | "info" | "warning", message: string) => {
    setNotice({ type, message })
    setTimeout(() => setNotice(null), 5000)
  }

  const holidaysInSelectedMonth = React.useMemo(
    () => getHolidaysInMonth(holidaysByYear[year] || [], year, month),
    [holidaysByYear, year, month]
  )

  const loadHolidaysForYearValue = React.useCallback(
    async (targetYear: number) => {
      if (!entityId) return
      try {
        const list = await fetchEntityAnnualHolidays(entityId, targetYear)
        setHolidaysByYear((prev) => ({ ...prev, [targetYear]: list }))
      } catch {
        setHolidaysByYear((prev) => ({ ...prev, [targetYear]: prev[targetYear] || [] }))
      }
    },
    [entityId]
  )

  const loadHolidaysForYear = React.useCallback(async () => {
    await loadHolidaysForYearValue(year)
  }, [loadHolidaysForYearValue, year])

  React.useEffect(() => {
    if (!canView) return
    void loadHolidaysForYear()
  }, [canView, loadHolidaysForYear])

  const loadPeriods = React.useCallback(async () => {
    if (!entityId) return
    const [list, totalsMap, hasRot] = await Promise.all([
      fetchPrenominaPeriods(entityId),
      fetchPrenominaPeriodTotals(entityId),
      fetchEntityHasRotativoPositions(entityId),
    ])
    setPeriods(list)
    setTotals(totalsMap)
    setHasRotativoPositions(hasRot)
  }, [entityId])

  const loadDetail = React.useCallback(
    async (periodId: string) => {
      const [p, list, alerts] = await Promise.all([
        fetchPrenominaPeriod(periodId),
        fetchPrenominaEntries(periodId),
        entityId
          ? fetchContractAlerts(entityId, { horizonDays: 0 }).catch(() => [])
          : Promise.resolve([]),
      ])
      setPeriod(p)
      if (p) {
        void loadHolidaysForYearValue(p.period_year)
      }
      const filteredList =
        p?.period_type === "ROTATION"
          ? list
          : list.filter((entry) => !isEntryExcludedByExpiredContract(entry, p, alerts))
      setEntries(filteredList)

      if (p?.period_type === "HOLIDAY") {
        setNightsByEntry({})
        setRotationSeats([])
        const [holMap, modeMap] = await Promise.all([
          fetchPrenominaHolidayEntries(periodId),
          fetchAssignmentScheduleModes(
            filteredList.map((e) => e.assignment_id || "").filter(Boolean)
          ),
        ])
        setHolidayEntriesByWorker(holMap)
        setEntries(
          filteredList.map((e) => ({
            ...e,
            position_schedule_mode: e.assignment_id ? modeMap[e.assignment_id] ?? "REGULAR" : "REGULAR",
          }))
        )
      } else if (p?.period_type === "ROTATION") {
        setHolidayEntriesByWorker({})
        const [nightMap, seats] = await Promise.all([
          fetchPrenominaNights(filteredList.map((e) => e.id)),
          fetchPrenominaRotationSeats(periodId),
        ])
        setNightsByEntry(nightMap)
        setRotationSeats(seats)
      } else {
        setHolidayEntriesByWorker({})
        setRotationSeats([])
        const nightMap = await fetchPrenominaNights(filteredList.map((e) => e.id))
        setNightsByEntry(nightMap)
      }
    },
    [entityId, loadHolidaysForYearValue]
  )

  const loadInitial = React.useCallback(async () => {
    if (!entityId) return
    setLoading(true)
    setError(null)
    try {
      await Promise.all([loadPeriods(), loadHolidaysForYear()])
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al cargar la prenómina")
    } finally {
      setLoading(false)
    }
  }, [entityId, loadPeriods, loadHolidaysForYear])

  React.useEffect(() => {
    if (permissionsLoading) return
    if (!canView) {
      setLoading(false)
      return
    }
    void loadInitial()
  }, [permissionsLoading, canView, loadInitial])

  const reloadSelected = React.useCallback(async () => {
    if (selectedPeriodId) {
      await loadDetail(selectedPeriodId)
    }
    await loadPeriods()
  }, [selectedPeriodId, loadDetail, loadPeriods])

  const handleOpenOrCreate = async () => {
    if (!entityId) return
    setBusy(true)
    setError(null)
    try {
      const id = await createPrenominaPeriod(entityId, year, month, { periodType: "REGULAR" })
      setSelectedPeriodId(id)
      await loadDetail(id)
      await loadPeriods()
      showNotice("success", `Prenómina ordinaria de ${MONTH_LABELS[month - 1]} ${year} abierta`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo abrir la prenómina")
    } finally {
      setBusy(false)
    }
  }

  const handleOpenOrCreateRotation = async () => {
    if (!entityId || !ROTATIVO_SCHEDULE_ENABLED) return
    setBusy(true)
    setError(null)
    try {
      const id = await createPrenominaPeriod(entityId, year, month, { periodType: "ROTATION" })
      setSelectedPeriodId(id)
      await loadDetail(id)
      await loadPeriods()
      showNotice("success", `Prenómina de turnos rotativos de ${MONTH_LABELS[month - 1]} ${year} abierta`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo abrir la prenómina de turnos rotativos")
    } finally {
      setBusy(false)
    }
  }

  const handleOpenCreateHolidayModal = () => {
    if (holidaysInSelectedMonth.length === 0) return
    const defaultName =
      holidaysInSelectedMonth.length === 1
        ? `Feriado ${holidaysInSelectedMonth[0].name}`
        : `Días feriados ${MONTH_LABELS[month - 1]} ${year}`
    setNewHolidayPeriodName(defaultName)
    setSelectedHolidayIds(holidaysInSelectedMonth.map((h) => h.id))
    setCreateHolidayError(null)
    setCreateHolidayModalOpen(true)
  }

  const handleCreateHolidayPeriod = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!entityId) return
    const trimmedName = newHolidayPeriodName.trim()
    if (!trimmedName) {
      setCreateHolidayError("Escribe un nombre para identificar esta prenómina de días feriados.")
      return
    }
    if (selectedHolidayIds.length === 0) {
      setCreateHolidayError("Selecciona al menos un día feriado de este mes.")
      return
    }

    setBusy(true)
    setCreateHolidayError(null)
    try {
      const id = await createPrenominaPeriod(entityId, year, month, {
        periodType: "HOLIDAY",
        name: trimmedName,
        holidayIds: selectedHolidayIds,
      })
      setCreateHolidayModalOpen(false)
      setSelectedPeriodId(id)
      await loadDetail(id)
      await loadPeriods()
      showNotice(
        "success",
        `Prenómina "${trimmedName}" creada y precalculada con ${selectedHolidayIds.length} feriado(s).`
      )
    } catch (err) {
      setCreateHolidayError(
        err instanceof Error ? err.message : "No se pudo crear la prenómina de días feriados"
      )
    } finally {
      setBusy(false)
    }
  }

  const handleOpenExisting = async (periodId: string) => {
    setBusy(true)
    setError(null)
    try {
      const targetPeriod = periods.find((p) => p.id === periodId)
      if (canManage && targetPeriod?.status === "BORRADOR") {
        await refreshPrenominaWorkers(periodId)
      }
      setSelectedPeriodId(periodId)
      await loadDetail(periodId)
      if (canManage && targetPeriod?.status === "BORRADOR") {
        await loadPeriods()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo abrir la prenómina")
    } finally {
      setBusy(false)
    }
  }

  const handleRefreshWorkers = async () => {
    if (!selectedPeriodId) return
    setBusy(true)
    setError(null)
    try {
      const added = await refreshPrenominaWorkers(selectedPeriodId)
      await reloadSelected()
      showNotice("success", added > 0 ? `Se añadieron ${added} trabajador(es)` : "Datos base actualizados")
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron actualizar los trabajadores")
    } finally {
      setBusy(false)
    }
  }

  const handleClose = async () => {
    if (!selectedPeriodId) return
    setBusy(true)
    setError(null)
    try {
      await closePrenominaPeriod(selectedPeriodId)
      setCloseConfirmOpen(false)
      await reloadSelected()
      if (missingHolidayWarning) {
        showNotice("warning", `Prenómina cerrada. ${missingHolidayWarning}`)
      } else if (missingRotationWarning) {
        showNotice("warning", `Prenómina cerrada. ${missingRotationWarning}`)
      } else {
        showNotice("success", "Prenómina cerrada")
      }
    } catch (err) {
      setCloseConfirmOpen(false)
      setError(err instanceof Error ? err.message : "No se pudo cerrar la prenómina")
    } finally {
      setBusy(false)
    }
  }

  const handleReopen = async () => {
    if (!selectedPeriodId) return
    setBusy(true)
    setError(null)
    try {
      await reopenPrenominaPeriod(selectedPeriodId)
      await reloadSelected()
      showNotice("info", "Prenómina reabierta (borrador)")
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo reabrir la prenómina")
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmDeletePeriod = async () => {
    if (!periodToDelete || !canDeletePeriod) return
    const target = periodToDelete
    setBusy(true)
    setError(null)
    try {
      await deletePrenominaPeriod(target.id)
      setPeriodToDelete(null)
      if (selectedPeriodId === target.id) {
        setSelectedPeriodId(null)
        setPeriod(null)
        setEntries([])
        setNightsByEntry({})
        setHolidayEntriesByWorker({})
        setRotationSeats([])
        setExpandedEntryId(null)
      }
      await loadPeriods()
      showNotice(
        "success",
        `Prenómina "${target.name}" (${MONTH_LABELS[target.period_month - 1]} ${target.period_year}) eliminada`
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar la prenómina")
    } finally {
      setBusy(false)
    }
  }

  const handleSaveEntry = async (
    workedDays: number,
    nights: SaveNightInput[],
    deletedNightIdsList: string[],
    cla: {
      applied: boolean
      dayUsed: boolean
      dayMinutes: number
      nightUsed: boolean
      night1Minutes: number
      night2Minutes: number
    }
  ) => {
    if (!activeEntry) return
    await savePrenominaInputs(activeEntry.id, workedDays, activeEntry.salary_scale_amount, activeEntry.workday_hours)
    for (const id of deletedNightIdsList) {
      await deletePrenominaNight(id)
    }
    for (const night of nights) {
      await savePrenominaNight(activeEntry.id, night.id, night.start, night.end, night.nights)
    }
    await savePrenominaCla(
      activeEntry.id,
      cla.applied,
      cla.dayUsed,
      cla.dayMinutes,
      cla.nightUsed,
      cla.night1Minutes,
      cla.night2Minutes
    )
    await reloadSelected()
    showNotice("success", "Detalle guardado")
  }

  const handleSaveRotationEntry = async (
    overrides: {
      excessPercentOverride: number | null
      realNetHoursOverride: number | null
    },
    nightsChanged: boolean,
    nights: SaveNightInput[],
    deletedNightIdsList: string[],
    cla: {
      applied: boolean
      dayUsed: boolean
      dayMinutes: number
      nightUsed: boolean
      night1Minutes: number
      night2Minutes: number
    }
  ) => {
    if (!activeEntry) return
    await savePrenominaRotationOverrides(
      activeEntry.id,
      overrides.excessPercentOverride,
      overrides.realNetHoursOverride
    )
    if (nightsChanged) {
      for (const id of deletedNightIdsList) {
        await deletePrenominaNight(id)
      }
      for (const night of nights) {
        await savePrenominaNight(activeEntry.id, night.id, night.start, night.end, night.nights)
      }
    }
    await savePrenominaCla(
      activeEntry.id,
      cla.applied,
      cla.dayUsed,
      cla.dayMinutes,
      cla.nightUsed,
      cla.night1Minutes,
      cla.night2Minutes
    )
    await reloadSelected()
    showNotice("success", "Detalle de turnos rotativos guardado")
  }

  const handleResetRotationNights = async (entryId: string) => {
    await resetPrenominaRotationNights(entryId)
    await reloadSelected()
    if (selectedPeriodId) {
      const [updatedEntries, updatedNights] = await Promise.all([
        fetchPrenominaEntries(selectedPeriodId),
        fetchPrenominaNights([entryId]),
      ])
      const updated = updatedEntries.find((e) => e.id === entryId) || null
      if (updated) setActiveEntry(updated)
      setNightsByEntry((prev) => ({ ...prev, [entryId]: updatedNights[entryId] || [] }))
    }
    showNotice("info", "Nocturnidad restaurada desde los turnos reales")
  }

  const handleSaveHolidayEntryConfig = async (
    items: Array<{
      id: string
      worked: boolean
      pay_if_not_worked: boolean
      payment_multiplier: 1 | 2
      pay_tenure: boolean
      tenure_multiplier: 1 | 2
      daily_hours?: number
    }>
  ) => {
    if (!activeEntry) return
    const isRemoving = items.length > 0 && !items[0].worked && !items[0].pay_if_not_worked
    await savePrenominaHolidayEntries(activeEntry.id, items)
    await reloadSelected()
    if (isRemoving) {
      showNotice("info", "Trabajador quitado de la prenómina de días feriados")
    } else {
      showNotice("success", "Ajuste de día feriado guardado")
    }
  }

  const openWorkerDialog = async (entry: PrenominaWorkerEntry) => {
    setActiveEntry(entry)
    if (period?.period_type === "HOLIDAY") {
      setHolidayDialogOpen(true)
    } else {
      setActiveClaConfig(await resolveEntryClaConfig(entry, period?.status))
      setDialogOpen(true)
    }
  }

  const handleExport = async () => {
    if (!period) return
    if (period.period_type === "HOLIDAY") {
      const includedCount = entries.filter((entry) =>
        isWorkerIncludedInHolidayExcel(entry, holidayEntriesByWorker[entry.id])
      ).length
      if (includedCount === 0) {
        showNotice(
          "info",
          "No hay trabajadores con pago en esta prenómina de días feriados para exportar a Excel."
        )
        return
      }
    }

    setBusy(true)
    setError(null)
    try {
      let rotationExport:
        | {
            positions: Awaited<ReturnType<typeof fetchRotationExportContext>>["positions"]
            days: Awaited<ReturnType<typeof fetchRotationExportContext>>["days"]
          }
        | undefined
      if (period.period_type === "ROTATION" && entityId) {
        const positionIds = Array.from(new Set(rotationSeats.map((s) => s.position_id)))
        const holidayDates = getHolidaysInMonth(
          holidaysByYear[period.period_year] || [],
          period.period_year,
          period.period_month
        ).map((h) => h.holiday_date)
        rotationExport = await fetchRotationExportContext(
          entityId,
          period.period_year,
          period.period_month,
          positionIds,
          holidayDates
        )
      }

      const blob = await buildPrenominaWorkbookBlob(entries, nightsByEntry, {
        entityName,
        year: period.period_year,
        month: period.period_month,
        status: period.status,
        generatedAt: new Date(),
        periodType: period.period_type,
        periodName: period.name,
        holidaysByEntry: holidayEntriesByWorker,
        ...(period.period_type === "ROTATION"
          ? {
              rotationSeats,
              rotationPositions: rotationExport?.positions || [],
              rotationDays: rotationExport?.days || [],
            }
          : {}),
      })
      savePrenominaExcelBlob(
        blob,
        buildPrenominaFileName(
          entityName,
          period.period_year,
          period.period_month,
          period.name,
          period.period_type
        )
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo generar el Excel")
    } finally {
      setBusy(false)
    }
  }

  const isHolidayPeriod = period?.period_type === "HOLIDAY"
  const isRotationPeriod = period?.period_type === "ROTATION"

  const holidaysInPeriodMonth = React.useMemo(
    () =>
      period
        ? getHolidaysInMonth(
            holidaysByYear[period.period_year] || [],
            period.period_year,
            period.period_month
          )
        : [],
    [holidaysByYear, period]
  )

  const holidayDatesInPeriodMonth = React.useMemo(
    () => holidaysInPeriodMonth.map((h) => h.holiday_date),
    [holidaysInPeriodMonth]
  )

  const missingHolidayWarning = React.useMemo(() => {
    if (!period || period.period_type !== "REGULAR") return null
    const missingCount = countUncoveredHolidaysInMonth({
      holidays: holidaysByYear[period.period_year] || [],
      periods,
      year: period.period_year,
      month: period.period_month,
    })
    return formatMissingHolidayPrenominaWarning(missingCount)
  }, [period, holidaysByYear, periods])

  const missingRotationWarning = React.useMemo(() => {
    if (!period || period.period_type !== "REGULAR") return null
    const hasRotationForMonth = periods.some(
      (p) =>
        p.period_type === "ROTATION" &&
        p.period_year === period.period_year &&
        p.period_month === period.period_month
    )
    return formatMissingRotationPrenominaWarning(hasRotativoPositions, hasRotationForMonth)
  }, [period, periods, hasRotativoPositions])

  const rotationMissingHolidayWarning = React.useMemo(() => {
    if (!period || period.period_type !== "ROTATION") return null
    const holidayShiftHours = entries.reduce(
      (sum, e) => sum + Number(e.real_holiday_hours || 0),
      0
    )
    const hasHolidayForMonth = periods.some(
      (p) =>
        p.period_type === "HOLIDAY" &&
        p.period_year === period.period_year &&
        p.period_month === period.period_month
    )
    return formatRotationMissingHolidayWarning(holidayShiftHours, hasHolidayForMonth)
  }, [period, periods, entries])

  const grandTotal = React.useMemo(
    () => entries.reduce((acc, e) => acc + Number(e.total_payment || 0), 0),
    [entries]
  )

  const grandScaleSalary = React.useMemo(
    () => entries.reduce((acc, e) => acc + Number(e.scale_salary_payment || 0), 0),
    [entries]
  )

  const grandTenure = React.useMemo(
    () => entries.reduce((acc, e) => acc + Number(e.tenure_payment || 0), 0),
    [entries]
  )

  const tenureIssues = React.useMemo(
    () =>
      isHolidayPeriod
        ? entries.filter(
            (e) =>
              e.tenure_status !== "OK" &&
              Boolean(e.holiday_pay_tenure) &&
              isWorkerIncludedInHolidayExcel(e, holidayEntriesByWorker[e.id])
          ).length
        : entries.filter((e) => e.tenure_status !== "OK").length,
    [entries, isHolidayPeriod, holidayEntriesByWorker]
  )

  const academicIssues = React.useMemo(
    () => (isHolidayPeriod ? 0 : entries.filter((e) => e.academic_status !== "OK").length),
    [entries, isHolidayPeriod]
  )

  const grandAcademic = React.useMemo(
    () => entries.reduce((acc, e) => acc + Number(e.academic_payment || 0), 0),
    [entries]
  )

  const grandCla = React.useMemo(
    () => entries.reduce((acc, e) => acc + Number(e.cla_total_payment || 0), 0),
    [entries]
  )

  const grandExcess = React.useMemo(
    () => entries.reduce((acc, e) => acc + Number(e.excess_payment || 0), 0),
    [entries]
  )

  const grandNight = React.useMemo(
    () => entries.reduce((acc, e) => acc + Number(e.total_night_payment || 0), 0),
    [entries]
  )

  const rotationVacantSeatsCount = React.useMemo(
    () => rotationSeats.filter((s) => s.is_vacant).length,
    [rotationSeats]
  )

  const rotationManualOverridesCount = React.useMemo(
    () =>
      isRotationPeriod
        ? entries.filter(
            (e) =>
              (e.excess_percent_override !== null && e.excess_percent_override !== undefined) ||
              (e.real_net_hours_override !== null && e.real_net_hours_override !== undefined) ||
              Boolean(e.night_manual_override)
          ).length
        : 0,
    [entries, isRotationPeriod]
  )

  const closeWarnings = React.useMemo(() => {
    const warnings: string[] = []
    if (missingHolidayWarning) warnings.push(missingHolidayWarning)
    if (missingRotationWarning) warnings.push(missingRotationWarning)
    if (tenureIssues > 0) {
      warnings.push(
        `${tenureIssues} trabajador(es) con antigüedad pendiente (podría impedir el cierre).`
      )
    }
    if (academicIssues > 0) {
      warnings.push(
        `${academicIssues} trabajador(es) con categoría académica sin importe configurado (podría impedir el cierre).`
      )
    }
    if (isRotationPeriod && rotationVacantSeatsCount > 0) {
      warnings.push(
        `Hay ${rotationVacantSeatsCount} plaza(s) vacante(s) registrada(s) en el resumen del mes.`
      )
    }
    if (isRotationPeriod && rotationManualOverridesCount > 0) {
      warnings.push(
        `${rotationManualOverridesCount} trabajador(es) tienen ajustes manuales (% exceso, horas reales o nocturnidad).`
      )
    }
    return warnings
  }, [
    missingHolidayWarning,
    missingRotationWarning,
    tenureIssues,
    academicIssues,
    isRotationPeriod,
    rotationVacantSeatsCount,
    rotationManualOverridesCount,
  ])

  const holidayIncludedCount = React.useMemo(
    () =>
      isHolidayPeriod
        ? entries.filter((e) => isWorkerIncludedInHolidayExcel(e, holidayEntriesByWorker[e.id])).length
        : 0,
    [entries, isHolidayPeriod, holidayEntriesByWorker]
  )

  const uniqueText = (values: (string | null | undefined)[]) =>
    Array.from(new Set(values.filter((v): v is string => !!v)))
      .sort()
      .map((value) => ({ value, label: value }))

  const periodFilters = useEntityFilters(periods, [
    {
      key: "year",
      label: "Año",
      type: "select",
      options: Array.from(new Set(periods.map((p) => p.period_year)))
        .sort((a, b) => b - a)
        .map((y) => ({ value: String(y), label: String(y) })),
      getValue: (p: PrenominaPeriod) => String(p.period_year),
    },
    {
      key: "month",
      label: "Mes",
      type: "select",
      options: MONTH_LABELS.map((label, index) => ({ value: String(index + 1), label })),
      getValue: (p: PrenominaPeriod) => String(p.period_month),
    },
    {
      key: "type",
      label: "Tipo",
      type: "select",
      options: [
        { value: "REGULAR", label: PRENOMINA_TYPE_LABELS.REGULAR },
        { value: "HOLIDAY", label: PRENOMINA_TYPE_LABELS.HOLIDAY },
        { value: "ROTATION", label: PRENOMINA_TYPE_LABELS.ROTATION },
      ],
      getValue: (p: PrenominaPeriod) => p.period_type,
    },
    {
      key: "status",
      label: "Estado",
      type: "select",
      options: [
        { value: "BORRADOR", label: PRENOMINA_STATUS_LABELS["BORRADOR"] },
        { value: "CERRADA", label: PRENOMINA_STATUS_LABELS["CERRADA"] },
      ],
      getValue: (p: PrenominaPeriod) => p.status,
    },
  ])

  const entryFilters = useEntityFilters(entries, [
    {
      key: "worker",
      label: "Trabajador",
      type: "text",
      placeholder: "Nombre",
      getValue: (e: PrenominaWorkerEntry) => e.worker_name_snapshot,
    },
    {
      key: "job",
      label: "Cargo",
      type: "select",
      options: uniqueText(entries.map((e) => e.job_name_snapshot)),
      getValue: (e: PrenominaWorkerEntry) => e.job_name_snapshot,
    },
    {
      key: "position",
      label: "Puesto",
      type: "select",
      options: uniqueText(entries.map((e) => e.position_name_snapshot)),
      getValue: (e: PrenominaWorkerEntry) => e.position_name_snapshot,
    },
    {
      key: "group",
      label: "Grupo escala",
      type: "select",
      options: Array.from(
        new Set(
          entries.map((e) => e.salary_group_sequence).filter((v): v is number => v !== null && v !== undefined)
        )
      )
        .sort((a, b) => a - b)
        .map((value) => ({ value: String(value), label: `Grupo ${toRomanNumeral(value)}` })),
      getValue: (e: PrenominaWorkerEntry) =>
        e.salary_group_sequence === null || e.salary_group_sequence === undefined
          ? null
          : String(e.salary_group_sequence),
    },
    ...(isHolidayPeriod
      ? [
          {
            key: "includedExcel",
            label: "Incluido en Excel",
            type: "boolean" as const,
            getValue: (e: PrenominaWorkerEntry) =>
              isWorkerIncludedInHolidayExcel(e, holidayEntriesByWorker[e.id]),
          },
          {
            key: "workedHoliday",
            label: "Trabajó el feriado",
            type: "boolean" as const,
            getValue: (e: PrenominaWorkerEntry) => Boolean(e.holiday_worked),
          },
          {
            key: "tenureHoliday",
            label: "Con pago por antigüedad",
            type: "boolean" as const,
            getValue: (e: PrenominaWorkerEntry) => Number(e.tenure_payment || 0) > 0,
          },
        ]
      : [
          {
            key: "cla",
            label: "Con CLA",
            type: "boolean" as const,
            getValue: (e: PrenominaWorkerEntry) => e.cla_applied,
          },
          {
            key: "night",
            label: "Con Nocturnidad",
            type: "boolean" as const,
            getValue: (e: PrenominaWorkerEntry) => Number(e.total_night_payment || 0) > 0,
          },
          {
            key: "tenure",
            label: "Con pago por antigüedad",
            type: "boolean" as const,
            getValue: (e: PrenominaWorkerEntry) => Number(e.tenure_payment || 0) > 0,
          },
          {
            key: "academic",
            label: "Con categoría académica",
            type: "boolean" as const,
            getValue: (e: PrenominaWorkerEntry) => Number(e.academic_payment || 0) > 0,
          },
        ]),
  ])

  if (permissionsLoading || loading) {
    return <SiteCorpLoading />
  }

  if (!canView) {
    return (
      <div className="space-y-6 p-4 sm:p-6">
        <SiteCorpPageHeader title="Prenómina" description="Preparación mensual del pago de trabajadores" />
        <SiteCorpAlert type="info">No tiene permiso para ver la prenómina de esta entidad.</SiteCorpAlert>
      </div>
    )
  }

  const readOnly = isPeriodClosed(period?.status)

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <SiteCorpPageHeader
        title="Prenómina"
        description={`Preparación mensual del pago · ${entityName}`}
        actions={
          canOpenAnnualCalendar ? (
            <SiteCorpButton variant="outline" onClick={() => navigate("/settings/annual-calendar")}>
              <CalendarDays className="mr-2 h-4 w-4" />
              Calendario anual
            </SiteCorpButton>
          ) : undefined
        }
      />

      {notice && <SiteCorpAlert type={notice.type}>{notice.message}</SiteCorpAlert>}
      {error && <SiteCorpAlert type="danger">{error}</SiteCorpAlert>}

      {/* Selector de período */}
      <SiteCorpCard>
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-ink border-b pb-2">Período</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SiteCorpSelect label="Mes" value={String(month)} onValueChange={(v) => setMonth(Number(v))}>
              {MONTH_LABELS.map((label, index) => (
                <SelectItem key={label} value={String(index + 1)}>
                  {label}
                </SelectItem>
              ))}
            </SiteCorpSelect>
            <SiteCorpSelect label="Año" value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              {yearOptions.map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SiteCorpSelect>
            <div className="flex items-end">
              <SiteCorpButton onClick={handleOpenOrCreate} disabled={busy || !canManage} className="w-full">
                Abrir / Crear prenómina ordinaria
              </SiteCorpButton>
            </div>
            <div className="flex items-end">
              <SiteCorpButton
                variant="outline"
                onClick={handleOpenCreateHolidayModal}
                disabled={busy || !canManage || holidaysInSelectedMonth.length === 0}
                className="w-full"
                title={
                  holidaysInSelectedMonth.length === 0
                    ? "Configura días feriados en Ajustes → Calendario anual para habilitar este botón"
                    : "Crear una prenómina adicional para los días feriados de este mes"
                }
              >
                <Plus className="mr-2 h-4 w-4" />
                Nueva prenómina de feriados
              </SiteCorpButton>
            </div>
            {ROTATIVO_SCHEDULE_ENABLED && hasRotativoPositions && (
              <div className="flex items-end sm:col-span-2 lg:col-span-4">
                <SiteCorpButton
                  variant="outline"
                  onClick={handleOpenOrCreateRotation}
                  disabled={busy || !canManage}
                  className="w-full sm:w-auto"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Abrir / Crear prenómina de turnos
                </SiteCorpButton>
              </div>
            )}
          </div>

          {holidaysInSelectedMonth.length > 0 ? (
            <div className="rounded-xl border border-sitecorp-primary/20 bg-sitecorp-primary/5 px-3.5 py-2.5 text-xs text-ink">
              <span className="font-semibold">
                Feriados en {MONTH_LABELS[month - 1]} {year}:{" "}
              </span>
              {holidaysInSelectedMonth
                .map((h) => `${formatDateDMY(h.holiday_date)} (${h.name})`)
                .join(" · ")}
              <span className="block pt-0.5 text-muted-foreground">
                Se descuentan automáticamente de la prenómina ordinaria y permiten crear prenóminas
                adicionales con nombre propio para ajustar y pagar estos días.
              </span>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              No hay días feriados configurados para {MONTH_LABELS[month - 1]} {year} en{" "}
              <button
                type="button"
                onClick={() => navigate("/settings/annual-calendar")}
                className="font-medium text-sitecorp-primary underline-offset-2 hover:underline"
              >
                Ajustes → Calendario anual
              </button>
              . Sólo los meses con feriados permiten crear prenóminas adicionales.
            </p>
          )}
        </div>
      </SiteCorpCard>

      {/* Histórico */}
      <SiteCorpCard>
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-ink border-b pb-2">Períodos anteriores</h3>
          {periods.length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no hay períodos de prenómina.</p>
          ) : (
            <>
              <FilterBuilder
                definitions={periodFilters.definitions}
                active={periodFilters.active}
                available={periodFilters.available}
                onAdd={periodFilters.add}
                onRemove={periodFilters.remove}
                onSetValues={periodFilters.setValues}
                onClear={periodFilters.clear}
                resultCount={periodFilters.result.length}
                totalCount={periods.length}
              />
              <Table className="min-w-[780px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="whitespace-nowrap">Nombre</TableHead>
                    <TableHead className="whitespace-nowrap">Tipo</TableHead>
                    <TableHead className="whitespace-nowrap">Mes</TableHead>
                    <TableHead className="whitespace-nowrap">Año</TableHead>
                    <TableHead className="whitespace-nowrap">Estado</TableHead>
                    <TableHead className="whitespace-nowrap">Total</TableHead>
                    <TableHead className="whitespace-nowrap">Fecha cierre</TableHead>
                    <TableHead className="whitespace-nowrap text-right">Acción</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {periodFilters.result.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium text-ink">{p.name}</TableCell>
                      <TableCell>
                        <SiteCorpStatusBadge
                          status={
                            p.period_type === "HOLIDAY"
                              ? "warning"
                              : p.period_type === "ROTATION"
                                ? "info"
                                : "neutral"
                          }
                        >
                          {PRENOMINA_TYPE_LABELS[p.period_type] || p.period_type}
                        </SiteCorpStatusBadge>
                      </TableCell>
                      <TableCell>{MONTH_LABELS[p.period_month - 1]}</TableCell>
                      <TableCell>{p.period_year}</TableCell>
                      <TableCell>
                        <SiteCorpStatusBadge status={p.status === "CERRADA" ? "success" : "info"}>
                          {PRENOMINA_STATUS_LABELS[p.status]}
                        </SiteCorpStatusBadge>
                      </TableCell>
                      <TableCell>{formatMoney(totals[p.id] || 0)}</TableCell>
                      <TableCell>
                        {p.closed_at ? new Date(p.closed_at).toLocaleDateString("es-CU") : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <SiteCorpButton
                            variant="outline"
                            onClick={() => handleOpenExisting(p.id)}
                            disabled={busy}
                          >
                            <Eye className="mr-2 h-4 w-4" /> Abrir
                          </SiteCorpButton>
                          {canDeletePeriod && (
                            <SiteCorpButton
                              variant="destructive"
                              onClick={() => setPeriodToDelete(p)}
                              disabled={busy}
                              aria-label={`Eliminar prenómina ${p.name} de ${MONTH_LABELS[p.period_month - 1]} ${p.period_year}`}
                            >
                              <Trash2 className="mr-2 h-4 w-4" /> Eliminar
                            </SiteCorpButton>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </div>
      </SiteCorpCard>

      {/* Detalle del período seleccionado */}
      {period && (
        <SiteCorpCard>
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-sm font-semibold text-ink">
                  {period.name} · {MONTH_LABELS[period.period_month - 1]} {period.period_year}
                </h3>
                <SiteCorpStatusBadge
                  status={
                    isHolidayPeriod ? "warning" : isRotationPeriod ? "info" : "neutral"
                  }
                >
                  {PRENOMINA_TYPE_LABELS[period.period_type]}
                </SiteCorpStatusBadge>
                <SiteCorpStatusBadge status={readOnly ? "success" : "info"}>
                  {PRENOMINA_STATUS_LABELS[period.status]}
                </SiteCorpStatusBadge>
              </div>
              <div className="flex flex-wrap gap-2">
                {canManage && !readOnly && (
                  <SiteCorpButton variant="outline" onClick={handleRefreshWorkers} disabled={busy}>
                    <RefreshCw className="mr-2 h-4 w-4" /> Actualizar trabajadores
                  </SiteCorpButton>
                )}
                {canManage && !readOnly && (
                  <SiteCorpButton
                    variant="outline"
                    onClick={() => setCloseConfirmOpen(true)}
                    disabled={busy}
                  >
                    <Lock className="mr-2 h-4 w-4" /> Cerrar prenómina
                  </SiteCorpButton>
                )}
                {canManage && readOnly && (
                  <SiteCorpButton variant="outline" onClick={handleReopen} disabled={busy}>
                    <Unlock className="mr-2 h-4 w-4" /> Reabrir
                  </SiteCorpButton>
                )}
                <SiteCorpButton onClick={handleExport} disabled={busy}>
                  <FileSpreadsheet className="mr-2 h-4 w-4" /> Exportar Excel
                </SiteCorpButton>
                {canDeletePeriod && (
                  <SiteCorpButton
                    variant="destructive"
                    onClick={() => setPeriodToDelete(period)}
                    disabled={busy}
                  >
                    <Trash2 className="mr-2 h-4 w-4" /> Eliminar período
                  </SiteCorpButton>
                )}
              </div>
            </div>

            {isHolidayPeriod && (
              <SiteCorpAlert type="info" title="Prenómina de días feriados precalculada">
                Por defecto cada feriado viene precalculado como{" "}
                <strong>No trabajó · pagar normal (1×)</strong> según las horas reales del horario del puesto
                (sin antigüedad). Si el trabajador sí laboró el feriado se paga{" "}
                <strong>doble (2×) y antigüedad doble (2×)</strong>. Si no se le va a pagar, se quita de la
                prenómina y no aparece en el Excel descargado.
              </SiteCorpAlert>
            )}

            {isRotationPeriod && (
              <SiteCorpAlert type="info" title="Prenómina de turnos rotativos">
                Las horas teóricas y reales provienen del calendario de turnos del puesto. Los feriados se
                descuentan de ambos lados antes de calcular horas normales y exceso. Antigüedad y categoría
                académica se aplican únicamente sobre las horas normales.
              </SiteCorpAlert>
            )}

            {isRotationPeriod && rotationMissingHolidayWarning && (
              <SiteCorpAlert type="warning">{rotationMissingHolidayWarning}</SiteCorpAlert>
            )}

            {!isHolidayPeriod && !isRotationPeriod && missingHolidayWarning && (
              <SiteCorpAlert type="warning">{missingHolidayWarning}</SiteCorpAlert>
            )}

            {!isHolidayPeriod && !isRotationPeriod && missingRotationWarning && (
              <SiteCorpAlert type="warning">{missingRotationWarning}</SiteCorpAlert>
            )}

            {entries.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No hay trabajadores activos en esta prenómina.
              </p>
            ) : (
              <>
                {tenureIssues > 0 && (
                  <SiteCorpAlert type="warning">
                    {tenureIssues} trabajador(es) con antigüedad pendiente: sin fecha de
                    incorporación o sin tramo de la escala de antigüedad. Corrige la ficha del
                    trabajador o configura la Escala de pago de antigüedad; la prenómina no podrá
                    cerrarse hasta resolverlo.
                  </SiteCorpAlert>
                )}

                {academicIssues > 0 && (
                  <SiteCorpAlert type="warning">
                    {academicIssues} trabajador(es) con categoría académica (Máster/Doctor) sin
                    importe configurado. Configura el Pago por categoría académica de la entidad; la
                    prenómina no podrá cerrarse hasta resolverlo. Deja el importe vacío para «no
                    configurado»; un 0 explícito es válido.
                  </SiteCorpAlert>
                )}

                <FilterBuilder
                  definitions={entryFilters.definitions}
                  active={entryFilters.active}
                  available={entryFilters.available}
                  onAdd={entryFilters.add}
                  onRemove={entryFilters.remove}
                  onSetValues={entryFilters.setValues}
                  onClear={entryFilters.clear}
                  resultCount={entryFilters.result.length}
                  totalCount={entries.length}
                />

                {isHolidayPeriod ? (
                  <>
                    <Table className="min-w-[960px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="whitespace-nowrap">Trabajador</TableHead>
                          <TableHead className="whitespace-nowrap">Cargo / Puesto</TableHead>
                          <TableHead className="whitespace-nowrap">Salario escala</TableHead>
                          <TableHead className="whitespace-nowrap">Feriados / Horas</TableHead>
                          <TableHead className="whitespace-nowrap">Condición y pago salarial</TableHead>
                          <TableHead className="whitespace-nowrap">Pago salario escala</TableHead>
                          <TableHead className="whitespace-nowrap">Antigüedad</TableHead>
                          <TableHead className="whitespace-nowrap">Total</TableHead>
                          <TableHead className="whitespace-nowrap text-right">Ajuste</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {entryFilters.result.map((entry) => {
                          const hEntries = holidayEntriesByWorker[entry.id] || []
                          const includedInExcel = isWorkerIncludedInHolidayExcel(entry, hEntries)
                          const baseHours = hEntries.reduce((acc, h) => acc + Number(h.daily_hours || 0), 0)
                          const baseDays = hEntries.reduce((acc, h) => acc + Number(h.day_weight || 0), 0)

                          return (
                            <TableRow key={entry.id} className={!includedInExcel ? "opacity-70" : undefined}>
                              <TableCell className="font-medium text-ink">
                                {entry.worker_name_snapshot}
                              </TableCell>
                              <TableCell>
                                <div className="text-sm text-ink">{entry.job_name_snapshot || "—"}</div>
                                <div className="text-xs text-muted-foreground">
                                  {entry.position_name_snapshot || "—"}
                                </div>
                              </TableCell>
                              <TableCell>
                                {entry.salary_scale_amount !== null ? (
                                  formatMoney(entry.salary_scale_amount)
                                ) : (
                                  <span className="text-sitecorp-danger">Sin salario configurado</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {hEntries.length === 0 ? (
                                  <span className="text-xs text-muted-foreground">Sin feriados en vigencia</span>
                                ) : (
                                  <div>
                                    <div className="text-sm text-ink">
                                      {formatHours(entry.worked_hours)} h pagadas
                                    </div>
                                    <div className="text-[11px] text-muted-foreground">
                                      {entry.position_schedule_mode === "ROTATIVO"
                                        ? `${ROTATION_HOLIDAY_DAYS_LABEL} (${formatHours(baseHours)} h)`
                                        : `Base: ${formatHours(baseDays)} d (${formatHours(baseHours)} h)`}
                                    </div>
                                  </div>
                                )}
                              </TableCell>
                              <TableCell>
                                {!entry.holiday_worked && !entry.holiday_pay_if_not_worked ? (
                                  <SiteCorpStatusBadge status="neutral">
                                    {entry.position_schedule_mode === "ROTATIVO"
                                      ? "0 h · Sin pago"
                                      : "No trabajó · Excluido de Excel"}
                                  </SiteCorpStatusBadge>
                                ) : entry.holiday_worked ? (
                                  <SiteCorpStatusBadge status="success">
                                    Sí trabajó ·{" "}
                                    {entry.holiday_payment_multiplier === 2
                                      ? "Doble (2×)"
                                      : "Sencillo (1×)"}
                                  </SiteCorpStatusBadge>
                                ) : (
                                  <SiteCorpStatusBadge status="info">
                                    No trabajó · Pagar normal (1×)
                                  </SiteCorpStatusBadge>
                                )}
                              </TableCell>
                              <TableCell>{formatMoney(entry.scale_salary_payment)}</TableCell>
                              <TableCell>
                                {!entry.holiday_pay_tenure ? (
                                  <span className="text-xs text-muted-foreground">No aplica</span>
                                ) : entry.tenure_status !== "OK" ? (
                                  <span className="text-xs font-medium text-sitecorp-danger">
                                    Antigüedad no resoluble
                                  </span>
                                ) : (
                                  <div>
                                    <div className="font-medium text-ink">
                                      {formatMoney(entry.tenure_payment)}
                                    </div>
                                    <div className="text-[11px] text-muted-foreground">
                                      {entry.holiday_tenure_multiplier === 2
                                        ? "Doble (2×)"
                                        : "Sencilla (1×)"}
                                    </div>
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="font-medium text-ink">
                                {formatMoney(entry.total_payment)}
                              </TableCell>
                              <TableCell className="text-right">
                                <SiteCorpButton
                                  variant="outline"
                                  onClick={() => openWorkerDialog(entry)}
                                >
                                  {readOnly || !canManage ? "Ver" : "Ajustar"}
                                </SiteCorpButton>
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>

                    <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
                      <div className="rounded-xl border border-border px-4 py-2.5 sm:px-5 sm:py-3">
                        <span className="text-sm text-muted-foreground">Incluidos en Excel: </span>
                        <span className="text-base font-semibold text-ink">
                          {holidayIncludedCount} de {entries.length}
                        </span>
                      </div>
                      <div className="rounded-xl border border-border px-4 py-2.5 sm:px-5 sm:py-3">
                        <span className="text-sm text-muted-foreground">Total salario escala: </span>
                        <span className="text-base font-semibold text-ink">
                          {formatMoney(grandScaleSalary)} {entries[0]?.salary_currency || "CUP"}
                        </span>
                      </div>
                      <div className="rounded-xl border border-border px-4 py-2.5 sm:px-5 sm:py-3">
                        <span className="text-sm text-muted-foreground">Total antigüedad: </span>
                        <span className="text-base font-semibold text-ink">
                          {formatMoney(grandTenure)} {entries[0]?.salary_currency || "CUP"}
                        </span>
                      </div>
                      <div className="rounded-xl border-2 border-sitecorp-primary/30 bg-sitecorp-primary/5 px-4 py-2.5 sm:px-5 sm:py-3">
                        <span className="text-sm text-muted-foreground">TOTAL PRENÓMINA: </span>
                        <span className="text-lg font-semibold text-ink">
                          {formatMoney(grandTotal)} {entries[0]?.salary_currency || "CUP"}
                        </span>
                      </div>
                    </div>
                  </>
                ) : isRotationPeriod ? (
                  <>
                    <Table className="min-w-[1380px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="whitespace-nowrap">Plaza</TableHead>
                          <TableHead className="whitespace-nowrap">Trabajador</TableHead>
                          <TableHead className="whitespace-nowrap">Puesto</TableHead>
                          <TableHead className="whitespace-nowrap">Teóricas (B / F / N)</TableHead>
                          <TableHead className="whitespace-nowrap">Reales (B / F / N)</TableHead>
                          <TableHead className="whitespace-nowrap">Normales</TableHead>
                          <TableHead className="whitespace-nowrap">Exceso (%)</TableHead>
                          <TableHead className="whitespace-nowrap">Pago Normal</TableHead>
                          <TableHead className="whitespace-nowrap">Pago Exceso</TableHead>
                          <TableHead className="whitespace-nowrap">Antigüedad</TableHead>
                          <TableHead className="whitespace-nowrap">Académica</TableHead>
                          <TableHead className="whitespace-nowrap">CLA</TableHead>
                          <TableHead className="whitespace-nowrap">Nocturnidad</TableHead>
                          <TableHead className="whitespace-nowrap">Total</TableHead>
                          <TableHead className="whitespace-nowrap text-right">Detalle</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {entryFilters.result.map((entry) => (
                          <TableRow key={entry.id}>
                            <TableCell>{entry.plaza_number_snapshot ?? "—"}</TableCell>
                            <TableCell className="font-medium text-ink">
                              <div>{entry.worker_name_snapshot}</div>
                              {entry.job_name_snapshot && (
                                <div className="text-[11px] text-muted-foreground">
                                  {entry.job_name_snapshot}
                                </div>
                              )}
                            </TableCell>
                            <TableCell>{entry.position_name_snapshot || "—"}</TableCell>
                            <TableCell className="whitespace-nowrap text-xs">
                              {formatHours(entry.theoretical_hours ?? 0)} /{" "}
                              {formatHours(entry.theoretical_holiday_hours ?? 0)} /{" "}
                              <strong className="text-ink">
                                {formatHours(entry.net_theoretical_hours ?? 0)}
                              </strong>
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-xs">
                              {formatHours(entry.real_hours ?? 0)} /{" "}
                              {formatHours(entry.real_holiday_hours ?? 0)} /{" "}
                              <strong className="text-ink">
                                {formatHours(entry.net_real_hours ?? 0)}
                              </strong>
                              {entry.real_net_hours_override !== null &&
                                entry.real_net_hours_override !== undefined && (
                                  <div className="text-[10px] font-medium text-sitecorp-primary">
                                    Ajuste manual
                                  </div>
                                )}
                            </TableCell>
                            <TableCell>{formatHours(entry.normal_hours ?? 0)} h</TableCell>
                            <TableCell className="whitespace-nowrap">
                              {formatHours(entry.excess_hours ?? 0)} h ({entry.excess_percent_applied ?? 25}%)
                            </TableCell>
                            <TableCell>{formatMoney(entry.scale_salary_payment)}</TableCell>
                            <TableCell>{formatMoney(entry.excess_payment ?? 0)}</TableCell>
                            <TableCell>
                              {entry.tenure_status !== "OK" ? (
                                <span className="text-xs font-medium text-sitecorp-danger">
                                  Pendiente
                                </span>
                              ) : (
                                formatMoney(entry.tenure_payment)
                              )}
                            </TableCell>
                            <TableCell>
                              {entry.academic_status !== "OK" ? (
                                <span className="text-xs font-medium text-sitecorp-danger">
                                  Sin importe
                                </span>
                              ) : (
                                formatMoney(entry.academic_payment)
                              )}
                            </TableCell>
                            <TableCell>{formatMoney(entry.cla_total_payment)}</TableCell>
                            <TableCell>
                              <div>{formatMoney(entry.total_night_payment)}</div>
                              {entry.night_manual_override && (
                                <div className="text-[10px] font-medium text-sitecorp-primary">
                                  Manual
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="font-medium text-ink">
                              {formatMoney(entry.total_payment)}
                            </TableCell>
                            <TableCell className="text-right">
                              <SiteCorpButton
                                variant="outline"
                                onClick={() => openWorkerDialog(entry)}
                              >
                                {readOnly || !canManage ? "Ver" : "Editar"}
                              </SiteCorpButton>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>

                    <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
                      <div className="rounded-xl border border-border px-4 py-2.5 sm:px-5 sm:py-3">
                        <span className="text-sm text-muted-foreground">Total pago normal: </span>
                        <span className="text-base font-semibold text-ink">
                          {formatMoney(grandScaleSalary)} {entries[0]?.salary_currency || "CUP"}
                        </span>
                      </div>
                      <div className="rounded-xl border border-border px-4 py-2.5 sm:px-5 sm:py-3">
                        <span className="text-sm text-muted-foreground">Total exceso: </span>
                        <span className="text-base font-semibold text-ink">
                          {formatMoney(grandExcess)} {entries[0]?.salary_currency || "CUP"}
                        </span>
                      </div>
                      <div className="rounded-xl border border-border px-4 py-2.5 sm:px-5 sm:py-3">
                        <span className="text-sm text-muted-foreground">Total nocturnidad: </span>
                        <span className="text-base font-semibold text-ink">
                          {formatMoney(grandNight)} {entries[0]?.salary_currency || "CUP"}
                        </span>
                      </div>
                      <div className="rounded-xl border-2 border-sitecorp-primary/30 bg-sitecorp-primary/5 px-4 py-2.5 sm:px-5 sm:py-3">
                        <span className="text-sm text-muted-foreground">TOTAL PRENÓMINA: </span>
                        <span className="text-lg font-semibold text-ink">
                          {formatMoney(grandTotal)} {entries[0]?.salary_currency || "CUP"}
                        </span>
                      </div>
                    </div>

                    {rotationSeats.length > 0 && (
                      <div className="space-y-3 rounded-xl border border-border bg-muted/10 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-sm font-semibold text-ink">
                            Resumen de plazas del mes ({rotationSeats.length})
                          </h4>
                          {rotationVacantSeatsCount > 0 && (
                            <SiteCorpStatusBadge status="warning">
                              {rotationVacantSeatsCount} plaza(s) vacante(s)
                            </SiteCorpStatusBadge>
                          )}
                        </div>
                        <Table className="min-w-[820px]">
                          <TableHeader>
                            <TableRow>
                              <TableHead className="whitespace-nowrap">Puesto</TableHead>
                              <TableHead className="whitespace-nowrap">Plaza</TableHead>
                              <TableHead className="whitespace-nowrap">Ocupante</TableHead>
                              <TableHead className="whitespace-nowrap">Teóricas netas</TableHead>
                              <TableHead className="whitespace-nowrap">Reales netas</TableHead>
                              <TableHead className="whitespace-nowrap">Exceso</TableHead>
                              <TableHead className="whitespace-nowrap">Diferencia</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {rotationSeats.map((seat) => (
                              <TableRow key={seat.id} className={seat.is_vacant ? "bg-amber-50/40" : undefined}>
                                <TableCell>{seat.position_name_snapshot || "—"}</TableCell>
                                <TableCell>{seat.plaza_number}</TableCell>
                                <TableCell>
                                  {seat.is_vacant ? (
                                    <SiteCorpStatusBadge status="warning">VACANTE</SiteCorpStatusBadge>
                                  ) : (
                                    seat.worker_name_snapshot || "—"
                                  )}
                                </TableCell>
                                <TableCell>{formatHours(seat.net_theoretical_hours)} h</TableCell>
                                <TableCell>{formatHours(seat.net_real_hours)} h</TableCell>
                                <TableCell>{formatHours(seat.excess_hours)} h</TableCell>
                                <TableCell>{formatHours(seat.difference_hours)} h</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <Table className="min-w-[1260px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="whitespace-nowrap">Trabajador</TableHead>
                          <TableHead className="whitespace-nowrap">Cargo</TableHead>
                          <TableHead className="whitespace-nowrap">Puesto</TableHead>
                          <TableHead className="whitespace-nowrap">Grupo escala</TableHead>
                          <TableHead className="whitespace-nowrap">Salario escala</TableHead>
                          <TableHead className="whitespace-nowrap">Días trabajados</TableHead>
                          <TableHead className="whitespace-nowrap">Horas calculadas</TableHead>
                          <TableHead className="whitespace-nowrap">Pago salario escala</TableHead>
                          <TableHead className="whitespace-nowrap">Antigüedad</TableHead>
                          <TableHead className="whitespace-nowrap">
                            <span title="Pago por categoría académica: se añade automáticamente (Máster o Doctor).">
                              Pago categoría académica
                            </span>
                          </TableHead>
                          <TableHead className="whitespace-nowrap">
                            <span title="Condiciones Laborales Anormales (concepto independiente de la Nocturnidad). Pulsa el importe para ver el detalle.">
                              CLA
                            </span>
                          </TableHead>
                          <TableHead className="whitespace-nowrap">Nocturnidad</TableHead>
                          <TableHead className="whitespace-nowrap">Total</TableHead>
                          <TableHead className="whitespace-nowrap text-right">Detalle</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {entryFilters.result.map((entry) => {
                          const isExpanded = expandedEntryId === entry.id
                          return (
                            <React.Fragment key={entry.id}>
                              <TableRow>
                                <TableCell className="font-medium text-ink">
                                  {entry.worker_name_snapshot}
                                </TableCell>
                                <TableCell>{entry.job_name_snapshot || "—"}</TableCell>
                                <TableCell>
                                  <div>{entry.position_name_snapshot || "—"}</div>
                                  {(entry.period_active_start || entry.period_active_end) && (
                                    <div className="text-[11px] text-muted-foreground">
                                      {entry.period_active_start
                                        ? entry.period_active_start.split("-").reverse().join("/")
                                        : "—"}
                                      {" – "}
                                      {entry.period_active_end
                                        ? entry.period_active_end.split("-").reverse().join("/")
                                        : "—"}
                                    </div>
                                  )}
                                </TableCell>
                                <TableCell>
                                  {entry.salary_group_sequence !== null &&
                                  entry.salary_group_sequence !== undefined
                                    ? toRomanNumeral(entry.salary_group_sequence)
                                    : "—"}
                                </TableCell>
                                <TableCell>
                                  {entry.salary_scale_amount !== null ? (
                                    formatMoney(entry.salary_scale_amount)
                                  ) : (
                                    <span className="text-sitecorp-danger">
                                      Sin salario escala configurado
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell>
                                  <div>{entry.worked_days}</div>
                                  {(entry.absence_days_in_period ?? 0) > 0 && (
                                    <div className="text-[11px] text-muted-foreground">
                                      -{entry.absence_days_in_period} d ausencia
                                    </div>
                                  )}
                                </TableCell>
                                <TableCell>{entry.worked_hours}</TableCell>
                                <TableCell>{formatMoney(entry.scale_salary_payment)}</TableCell>
                                <TableCell>
                                  {entry.tenure_status === "NO_START_DATE" ? (
                                    <span className="text-xs font-medium text-sitecorp-danger">
                                      Sin fecha de incorporación
                                    </span>
                                  ) : entry.tenure_status === "NO_BAND" ? (
                                    <span className="text-xs font-medium text-sitecorp-danger">
                                      Sin tramo de antigüedad configurado
                                    </span>
                                  ) : (
                                    <span
                                      title={`${entry.tenure_band_label || ""} · ${
                                        entry.tenure_years ?? 0
                                      } año(s)`}
                                    >
                                      {formatMoney(entry.tenure_payment)}
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell>
                                  {entry.academic_status !== "OK" ? (
                                    <span className="text-xs font-medium text-sitecorp-danger">
                                      Sin importe configurado
                                    </span>
                                  ) : entry.academic_monthly_amount === null ? (
                                    <span className="text-muted-foreground">{formatMoney(0)}</span>
                                  ) : (
                                    <span
                                      title={`${academicCategoryLabel(entry.academic_category)} · ${
                                        entry.academic_monthly_amount
                                      } CUP/mes`}
                                    >
                                      {formatMoney(entry.academic_payment)}
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell>
                                  {entry.cla_applied ? (
                                    <button
                                      type="button"
                                      onClick={() => setExpandedEntryId(isExpanded ? null : entry.id)}
                                      className="inline-flex items-center gap-1 font-medium text-sitecorp-primary hover:opacity-80"
                                      title="Ver detalle de CLA"
                                    >
                                      {isExpanded ? (
                                        <ChevronDown className="h-3.5 w-3.5" />
                                      ) : (
                                        <ChevronRight className="h-3.5 w-3.5" />
                                      )}
                                      {formatMoney(entry.cla_total_payment)}
                                    </button>
                                  ) : entry.cla_day_enabled || entry.cla_night_enabled ? (
                                    <span className="text-xs text-muted-foreground">No aplicada</span>
                                  ) : (
                                    <span className="text-xs text-muted-foreground">No aplica</span>
                                  )}
                                </TableCell>
                                <TableCell>{formatMoney(entry.total_night_payment)}</TableCell>
                                <TableCell className="font-medium text-ink">
                                  {formatMoney(entry.total_payment)}
                                </TableCell>
                                <TableCell className="text-right">
                                  <SiteCorpButton
                                    variant="outline"
                                    onClick={() => openWorkerDialog(entry)}
                                  >
                                    {readOnly ? "Ver" : "Editar"}
                                  </SiteCorpButton>
                                </TableCell>
                              </TableRow>
                              {isExpanded && (
                                <TableRow>
                                  <TableCell colSpan={14} className="bg-muted/20">
                                    <ClaDetail entry={entry} currency={entry.salary_currency || "CUP"} />
                                  </TableCell>
                                </TableRow>
                              )}
                            </React.Fragment>
                          )
                        })}
                      </TableBody>
                    </Table>

                    <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
                      <div className="rounded-xl border border-border px-4 py-2.5 sm:px-5 sm:py-3">
                        <span className="text-sm text-muted-foreground">Total antigüedad: </span>
                        <span className="text-base font-semibold text-ink">
                          {formatMoney(grandTenure)} {entries[0]?.salary_currency || "CUP"}
                        </span>
                      </div>
                      <div className="rounded-xl border border-border px-4 py-2.5 sm:px-5 sm:py-3">
                        <span className="text-sm text-muted-foreground">Total categoría académica: </span>
                        <span className="text-base font-semibold text-ink">
                          {formatMoney(grandAcademic)} {entries[0]?.salary_currency || "CUP"}
                        </span>
                      </div>
                      <div className="rounded-xl border border-border px-4 py-2.5 sm:px-5 sm:py-3">
                        <span className="text-sm text-muted-foreground">Total CLA: </span>
                        <span className="text-base font-semibold text-ink">
                          {formatMoney(grandCla)} {entries[0]?.salary_currency || "CUP"}
                        </span>
                      </div>
                      <div className="rounded-xl border-2 border-sitecorp-primary/30 bg-sitecorp-primary/5 px-4 py-2.5 sm:px-5 sm:py-3">
                        <span className="text-sm text-muted-foreground">TOTAL PRENÓMINA: </span>
                        <span className="text-lg font-semibold text-ink">
                          {formatMoney(grandTotal)} {entries[0]?.salary_currency || "CUP"}
                        </span>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </SiteCorpCard>
      )}

      {/* Diálogo crear prenómina adicional de días feriados */}
      <Dialog open={createHolidayModalOpen} onOpenChange={setCreateHolidayModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Nueva prenómina de días feriados</DialogTitle>
            <DialogDescription>
              Asigna un nombre para identificar esta prenómina adicional de{" "}
              <strong>
                {MONTH_LABELS[month - 1]} {year}
              </strong>
              .
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateHolidayPeriod} className="space-y-4">
            {createHolidayError && (
              <SiteCorpAlert type="danger">{createHolidayError}</SiteCorpAlert>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="holiday-period-name-input">Nombre de la prenómina</Label>
              <SiteCorpInput
                id="holiday-period-name-input"
                type="text"
                placeholder="Ej. Pago Navidad / Feriados Diciembre"
                value={newHolidayPeriodName}
                onChange={(e) => setNewHolidayPeriodName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label>Días feriados del mes incluidos</Label>
              <div className="space-y-2 rounded-xl border border-border p-3">
                {holidaysInSelectedMonth.map((h) => {
                  const checked = selectedHolidayIds.includes(h.id)
                  return (
                    <div key={h.id} className="flex items-start gap-2.5 text-sm">
                      <SiteCorpCheckbox
                        id={`select-holiday-${h.id}`}
                        checked={checked}
                        onCheckedChange={(next) => {
                          setSelectedHolidayIds((prev) =>
                            next === true
                              ? [...prev, h.id]
                              : prev.filter((id) => id !== h.id)
                          )
                        }}
                      />
                      <Label htmlFor={`select-holiday-${h.id}`} className="cursor-pointer font-normal">
                        <strong className="font-medium text-ink">{formatDateDMY(h.holiday_date)}</strong> ·{" "}
                        {h.name}
                      </Label>
                    </div>
                  )
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                El sistema precalculará automáticamente las horas reales de cada feriado seleccionado según
                el horario de cada puesto.
              </p>
            </div>
            <DialogFooter>
              <SiteCorpButton
                type="button"
                variant="outline"
                onClick={() => setCreateHolidayModalOpen(false)}
                disabled={busy}
              >
                Cancelar
              </SiteCorpButton>
              <SiteCorpButton type="submit" disabled={busy}>
                {busy ? "Creando..." : "Crear prenómina"}
              </SiteCorpButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <WorkerPrenominaDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        period={period}
        holidayDates={holidayDatesInPeriodMonth}
        entry={activeEntry}
        nights={activeEntry ? nightsByEntry[activeEntry.id] || [] : []}
        claConfig={activeClaConfig}
        readOnly={readOnly || !canManage}
        onSave={handleSaveEntry}
        onSaveRotation={handleSaveRotationEntry}
        onResetRotationNights={handleResetRotationNights}
      />

      <WorkerHolidayPrenominaDialog
        open={holidayDialogOpen}
        onOpenChange={setHolidayDialogOpen}
        period={period}
        entry={activeEntry}
        holidayEntries={activeEntry ? holidayEntriesByWorker[activeEntry.id] || [] : []}
        readOnly={readOnly || !canManage}
        onSave={handleSaveHolidayEntryConfig}
      />

      <AlertDialog
        open={Boolean(periodToDelete)}
        onOpenChange={(open) => {
          if (!open && !busy) setPeriodToDelete(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar período de prenómina</AlertDialogTitle>
            <AlertDialogDescription>
              {periodToDelete ? (
                <>
                  ¿Seguro que deseas eliminar la prenómina{" "}
                  <strong>
                    {periodToDelete.name} ({MONTH_LABELS[periodToDelete.period_month - 1]}{" "}
                    {periodToDelete.period_year})
                  </strong>{" "}
                  ({PRENOMINA_STATUS_LABELS[periodToDelete.status] || periodToDelete.status}) de{" "}
                  <strong>{entityName}</strong>? Se borrarán definitivamente el período y todas las
                  capturas asociadas. Esta acción no se puede deshacer.
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault()
                void handleConfirmDeletePeriod()
              }}
              className="bg-sitecorp-danger text-white hover:bg-sitecorp-danger/90"
            >
              {busy ? "Eliminando..." : "Eliminar período"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* C9: Confirmación de cierre para TODOS los tipos de prenómina (advierte, no bloquea) */}
      <AlertDialog
        open={closeConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !busy) setCloseConfirmOpen(false)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cerrar prenómina</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  ¿Confirmas el cierre de{" "}
                  <strong className="text-ink">
                    {period?.name} ({period ? `${MONTH_LABELS[period.period_month - 1]} ${period.period_year}` : ""})
                  </strong>
                  ? Una vez cerrada, la captura quedará congelada en modo solo lectura.
                </p>
                {closeWarnings.length > 0 && (
                  <SiteCorpAlert type="warning" title="Avisos antes de cerrar">
                    <ul className="list-disc space-y-1 pl-4">
                      {closeWarnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </SiteCorpAlert>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => {
                e.preventDefault()
                void handleClose()
              }}
            >
              {busy ? "Cerrando..." : "Confirmar cierre"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export default EntityPrenomina