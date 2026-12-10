import * as React from "react"
import { useAuth } from "@/contexts/AuthContext"
import {
  AUDIT_MODULES,
  AUDIT_MODULE_LABELS,
  AUDIT_OPERATION_CATEGORIES,
  AUDIT_OPERATION_LABELS,
  AUDIT_PAGE_SIZE,
  AUDIT_RESULT_LABELS,
  AUDIT_SCOPE_LABELS,
  auditActorLabel,
  auditEntityTypeLabel,
  auditModuleLabel,
  auditTotalPages,
  availableAuditYears,
  countActiveAuditFilters,
  emptyAuditFilters,
  formatAuditDateTime,
  formatAuditDescription,
  loadAuditEntityOptions,
  loadAuditHistory,
  exportAuditEventsToCsv,
  resolveAuditAction,
  resolveAuditEventModule,
  type AuditEntityOption,
  type AuditEvent,
  type AuditHistoryFilters,
  type AuditHistoryPage,
  type AuditModule,
  type AuditOperationCategory,
  type AuditResult,
  type AuditScope,
} from "@/modules/audit-history"
import { SiteCorpPageHeader } from "@/shared/components/ui/sitecorp-page-header"
import { SiteCorpCard } from "@/shared/components/ui/sitecorp-card"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { SiteCorpTable } from "@/shared/components/ui/sitecorp-table"
import { SiteCorpLoading } from "@/shared/components/ui/sitecorp-loading"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { SiteCorpSelect } from "@/shared/components/ui/sitecorp-select"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog"
import { ChevronLeft, ChevronRight, Download, Eye, Filter, History, Search, X } from "lucide-react"

/**
 * Historial (SiteCorp global) — EXCLUSIVO del Super Admin.
 *
 * Consulta la fuente centralizada de auditoría con paginación y filtros de SERVIDOR: la
 * pantalla nunca descarga el histórico completo. No hay edición ni borrado: los eventos son
 * inmutables también para el SuperAdmin.
 *
 * La autorización real la aplica RLS en `audit_events`; aquí sólo se evita montar una
 * pantalla inútil.
 */

/** Valor de «sin filtro» para los selectores (Radix no admite `""` como valor). */
const ANY = "__any__"

const OPERATION_TEXT_TONE: Record<AuditOperationCategory, string> = {
  create: "text-emerald-700 dark:text-emerald-400",
  update: "text-blue-700 dark:text-blue-400",
  delete: "text-red-700 dark:text-red-400",
  movement: "text-indigo-700 dark:text-indigo-400",
  status: "text-amber-700 dark:text-amber-400",
  document: "text-sky-700 dark:text-sky-400",
  import: "text-violet-700 dark:text-violet-400",
  read: "text-muted-foreground",
  other: "text-muted-foreground",
}

function extractAuditFailureDetail(event: AuditEvent): {
  message: string
  details?: string
  hint?: string
  code?: string
  httpStatus?: number
} | null {
  if (event.result === "SUCCESS") return null
  const values = event.new_values
  if (!values || typeof values !== "object") {
    return { message: event.description }
  }

  const root = values as Record<string, unknown>
  const errObj =
    root.error && typeof root.error === "object"
      ? (root.error as Record<string, unknown>)
      : root

  const message =
    (typeof errObj.message === "string" && errObj.message) ||
    (typeof errObj.error === "string" && errObj.error) ||
    (typeof errObj.error_description === "string" && errObj.error_description) ||
    event.description

  const details = typeof errObj.details === "string" ? errObj.details : undefined
  const hint = typeof errObj.hint === "string" ? errObj.hint : undefined
  const code =
    typeof errObj.code === "string" || typeof errObj.code === "number"
      ? String(errObj.code)
      : undefined
  const httpStatus =
    typeof errObj.http_status === "number"
      ? errObj.http_status
      : typeof root.http_status === "number"
        ? root.http_status
        : undefined

  return { message, details, hint, code, httpStatus }
}

const AdminHistory = () => {
  const { isPlatformSuperAdmin } = useAuth()

  const [draftFilters, setDraftFilters] = React.useState<AuditHistoryFilters>(emptyAuditFilters)
  const [appliedFilters, setAppliedFilters] = React.useState<AuditHistoryFilters>(emptyAuditFilters)
  const [page, setPage] = React.useState(1)

  const [result, setResult] = React.useState<AuditHistoryPage>({
    events: [],
    total: 0,
    page: 1,
    pageSize: AUDIT_PAGE_SIZE,
  })
  const [entities, setEntities] = React.useState<AuditEntityOption[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [selectedEvent, setSelectedEvent] = React.useState<AuditEvent | null>(null)

  const years = React.useMemo(() => availableAuditYears(), [])

  React.useEffect(() => {
    if (!isPlatformSuperAdmin) {
      setLoading(false)
      return
    }

    let cancelled = false
    loadAuditEntityOptions()
      .then((options) => {
        if (!cancelled) setEntities(options)
      })
      .catch((err) => {
        console.error("Error loading audit entities:", err)
      })

    return () => {
      cancelled = true
    }
  }, [isPlatformSuperAdmin])

  React.useEffect(() => {
    if (!isPlatformSuperAdmin) return

    let cancelled = false
    setLoading(true)
    setError(null)

    loadAuditHistory({ filters: appliedFilters, page })
      .then((data) => {
        if (cancelled) return
        setResult(data)
        setPage(data.page)
      })
      .catch((err) => {
        if (cancelled) return
        console.error("Error loading audit history:", err)
        setError("No se pudo cargar el Historial. Inténtalo de nuevo.")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [isPlatformSuperAdmin, appliedFilters, page])

  React.useEffect(() => {
    const handleRecorded = () => {
      loadAuditHistory({ filters: appliedFilters, page }).then(setResult)
    }
    if (typeof window !== "undefined") {
      window.addEventListener("sitecorp:audit_event_recorded", handleRecorded)
      return () => window.removeEventListener("sitecorp:audit_event_recorded", handleRecorded)
    }
  }, [appliedFilters, page])

  const handleExport = async () => {
    try {
      const csv = await exportAuditEventsToCsv()
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = `historial-auditoria-${new Date().toISOString().slice(0, 10)}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error("Error exporting audit history:", err)
    }
  }

  const updateDraft = <K extends keyof AuditHistoryFilters>(
    key: K,
    value: AuditHistoryFilters[K]
  ) => {
    setDraftFilters((current) => ({ ...current, [key]: value }))
  }

  const applyFilters = () => {
    setPage(1)
    setAppliedFilters(draftFilters)
  }

  const clearFilters = () => {
    setPage(1)
    setDraftFilters(emptyAuditFilters())
    setAppliedFilters(emptyAuditFilters())
  }

  if (!isPlatformSuperAdmin) {
    return (
      <div className="space-y-6 p-4 sm:p-6">
        <SiteCorpPageHeader
          title="Historial"
          description="Registro de auditoría de SiteCorp"
        />
        <SiteCorpAlert type="warning" title="Acceso restringido">
          El Historial está reservado a los usuarios autorizados del Super Admin global de
          SiteCorp.
        </SiteCorpAlert>
      </div>
    )
  }

  const totalPages = auditTotalPages(result.total, result.pageSize)
  const firstRow = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1
  const lastRow = Math.min(result.page * result.pageSize, result.total)
  const activeFilters = countActiveAuditFilters(appliedFilters)

  const resultBadge = (value: AuditResult) => {
    const styles: Record<AuditResult, string> = {
      SUCCESS: "bg-sitecorp-success/10 text-sitecorp-success",
      FAILURE: "bg-sitecorp-danger/10 text-sitecorp-danger",
      DENIED: "bg-sitecorp-warning/10 text-sitecorp-warning",
    }
    return (
      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${styles[value]}`}>
        {AUDIT_RESULT_LABELS[value]}
      </span>
    )
  }

  const rows = result.events.map((event) => {
    const resolvedModule = resolveAuditEventModule(event)
    const resolvedAction = resolveAuditAction(event)
    const cleanDescription = formatAuditDescription(event)

    return {
      occurred_at: (
        <span className="whitespace-nowrap text-sm tabular-nums text-ink">
          {formatAuditDateTime(event.occurred_at)}
        </span>
      ),
      event: (
        <div className="min-w-0 max-w-md">
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-sm leading-snug">
            <span className="font-semibold text-ink">
              {auditModuleLabel(resolvedModule)}
            </span>
            <span aria-hidden="true" className="text-muted-foreground/50">
              ·
            </span>
            <span className={`font-medium ${OPERATION_TEXT_TONE[resolvedAction.category]}`}>
              {resolvedAction.summary}
            </span>
          </div>
          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
            {cleanDescription}
          </p>
        </div>
      ),
    actor: (
      <span className="text-sm text-ink">{auditActorLabel(event)}</span>
    ),
    scope: (
      <div className="min-w-0">
        <p className="text-sm text-ink">{AUDIT_SCOPE_LABELS[event.scope]}</p>
        {event.entity_name && (
          <p className="truncate text-xs text-muted-foreground">{event.entity_name}</p>
        )}
      </div>
    ),
    record: (
      <span className="break-all font-mono text-xs text-muted-foreground">
        {event.record_id || "—"}
      </span>
    ),
    result: resultBadge(event.result),
    actions: (
      <SiteCorpButton
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setSelectedEvent(event)}
        aria-label="Ver detalle del evento"
      >
        <Eye className="h-4 w-4" />
      </SiteCorpButton>
    ),
    }
  })

  const entityOptions = entities.map((entity) => (
    <option key={entity.id} value={entity.id}>
      {entity.name}
    </option>
  ))

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <SiteCorpPageHeader
          title="Historial"
          description="Registro de auditoría de las operaciones de SiteCorp"
        />
        <div className="flex flex-wrap items-center gap-2">
          <SiteCorpButton
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExport}
            title="Descargar registro en CSV"
          >
            <Download className="mr-1.5 h-4 w-4" /> Exportar CSV
          </SiteCorpButton>
        </div>
      </div>

      {/* Filtros combinables */}
      <SiteCorpCard title="Filtros">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <SiteCorpSelect
              label="Ámbito"
              value={draftFilters.scope || ANY}
              onValueChange={(value) =>
                updateDraft("scope", (value === ANY ? "" : value) as AuditScope | "")
              }
            >
              <option value={ANY}>Todos</option>
              <option value="SITECORP">SiteCorp global</option>
              <option value="ENTITY">Entidad</option>
            </SiteCorpSelect>

            <SiteCorpSelect
              label="Entidad"
              value={draftFilters.entityId || ANY}
              onValueChange={(value) => updateDraft("entityId", value === ANY ? "" : value)}
            >
              <option value={ANY}>Todas</option>
              {entityOptions}
            </SiteCorpSelect>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-ink" htmlFor="audit-actor">
                Usuario ejecutor
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <SiteCorpInput
                  id="audit-actor"
                  className="pl-9"
                  value={draftFilters.actor}
                  onChange={(event) => updateDraft("actor", event.target.value)}
                  placeholder="Nombre o usuario"
                />
              </div>
            </div>

            <SiteCorpSelect
              label="Módulo"
              value={draftFilters.module || ANY}
              onValueChange={(value) => updateDraft("module", value === ANY ? "" : value)}
            >
              <option value={ANY}>Todos</option>
              {AUDIT_MODULES.map((module) => (
                <option key={module} value={module}>
                  {AUDIT_MODULE_LABELS[module as AuditModule]}
                </option>
              ))}
            </SiteCorpSelect>

            <SiteCorpSelect
              label="Operación"
              value={draftFilters.operation || ANY}
              onValueChange={(value) =>
                updateDraft(
                  "operation",
                  (value === ANY ? "" : value) as AuditOperationCategory | ""
                )
              }
            >
              <option value={ANY}>Todas</option>
              {AUDIT_OPERATION_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {AUDIT_OPERATION_LABELS[category]}
                </option>
              ))}
            </SiteCorpSelect>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-ink" htmlFor="audit-action">
                Buscar acción
              </label>
              <SiteCorpInput
                id="audit-action"
                value={draftFilters.action}
                onChange={(event) => updateDraft("action", event.target.value)}
                placeholder="Ej.: creó, modificó, eliminó, plan, baja..."
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-ink" htmlFor="audit-record">
                Elemento afectado
              </label>
              <SiteCorpInput
                id="audit-record"
                value={draftFilters.recordId}
                onChange={(event) => updateDraft("recordId", event.target.value)}
                placeholder="ID o tipo de registro"
              />
            </div>

            <SiteCorpSelect
              label="Año"
              value={draftFilters.year || ANY}
              onValueChange={(value) => updateDraft("year", value === ANY ? "" : value)}
            >
              <option value={ANY}>Todos</option>
              {years.map((year) => (
                <option key={year} value={String(year)}>
                  {year}
                </option>
              ))}
            </SiteCorpSelect>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-ink" htmlFor="audit-from">
                Desde
              </label>
              <SiteCorpInput
                id="audit-from"
                type="date"
                value={draftFilters.dateFrom}
                onChange={(event) => updateDraft("dateFrom", event.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-ink" htmlFor="audit-to">
                Hasta
              </label>
              <SiteCorpInput
                id="audit-to"
                type="date"
                value={draftFilters.dateTo}
                onChange={(event) => updateDraft("dateTo", event.target.value)}
              />
            </div>

            <SiteCorpSelect
              label="Resultado"
              value={draftFilters.result || ANY}
              onValueChange={(value) =>
                updateDraft("result", (value === ANY ? "" : value) as AuditResult | "")
              }
            >
              <option value={ANY}>Todos</option>
              <option value="SUCCESS">Correcto</option>
              <option value="FAILURE">Fallido</option>
              <option value="DENIED">Denegado</option>
            </SiteCorpSelect>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              {activeFilters === 0
                ? "Sin filtros aplicados."
                : `${activeFilters} filtro(s) aplicado(s).`}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <SiteCorpButton type="button" variant="outline" onClick={clearFilters}>
                <X className="mr-2 h-4 w-4" /> Limpiar
              </SiteCorpButton>
              <SiteCorpButton type="button" onClick={applyFilters}>
                <Filter className="mr-2 h-4 w-4" /> Aplicar filtros
              </SiteCorpButton>
            </div>
          </div>
        </div>
      </SiteCorpCard>

      {/* Resultados */}
      <SiteCorpCard title="Eventos">
        {error ? (
          <SiteCorpAlert type="danger" title="Error">
            {error}
          </SiteCorpAlert>
        ) : loading ? (
          <SiteCorpLoading rows={6} />
        ) : result.events.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-12">
            <History className="mb-3 h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium text-ink">No hay eventos que coincidan</p>
            <p className="mt-1 max-w-md text-center text-xs text-muted-foreground">
              {activeFilters > 0
                ? "Prueba a ampliar el rango de fechas o a quitar algún filtro."
                : "Todavía no se ha registrado actividad auditable."}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <SiteCorpTable
              columns={[
                { header: "Fecha y hora", accessor: "occurred_at" },
                { header: "Módulo · acción", accessor: "event" },
                { header: "Ejecutor", accessor: "actor" },
                { header: "Ámbito", accessor: "scope" },
                { header: "Elemento", accessor: "record" },
                { header: "Resultado", accessor: "result" },
                { header: "", accessor: "actions" },
              ]}
              data={rows}
            />

            <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs tabular-nums text-muted-foreground">
                Mostrando {firstRow}–{lastRow} de {result.total} evento(s) · Página {result.page}{" "}
                de {totalPages}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <SiteCorpButton
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={result.page <= 1 || loading}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  <ChevronLeft className="mr-1 h-4 w-4" /> Anterior
                </SiteCorpButton>
                <SiteCorpButton
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={result.page >= totalPages || loading}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Siguiente <ChevronRight className="ml-1 h-4 w-4" />
                </SiteCorpButton>
              </div>
            </div>
          </div>
        )}
      </SiteCorpCard>

      {/* Detalle del evento */}
      <Dialog open={!!selectedEvent} onOpenChange={(open) => !open && setSelectedEvent(null)}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl rounded-2xl">
          <DialogHeader>
            <DialogTitle>Detalle del evento</DialogTitle>
            <DialogDescription>
              Registro inmutable de auditoría. No se puede editar ni eliminar.
            </DialogDescription>
          </DialogHeader>

          {selectedEvent && (() => {
            const failureDetail = extractAuditFailureDetail(selectedEvent)
            const resolvedModule = resolveAuditEventModule(selectedEvent)
            const resolvedAction = resolveAuditAction(selectedEvent)
            const cleanDescription = formatAuditDescription(selectedEvent)
            const entityTypeDisplay = auditEntityTypeLabel(selectedEvent.entity_type)

            return (
              <div className="space-y-4">
                {failureDetail && (
                  <SiteCorpAlert
                    type={selectedEvent.result === "DENIED" ? "warning" : "danger"}
                    title={
                      selectedEvent.result === "DENIED"
                        ? "Operación denegada"
                        : "Detalle del error registrado"
                    }
                  >
                    <div className="space-y-1">
                      <p className="font-medium">{failureDetail.message}</p>
                      {failureDetail.details && (
                        <p className="text-xs opacity-90">Detalle: {failureDetail.details}</p>
                      )}
                      {failureDetail.hint && (
                        <p className="text-xs opacity-90">Sugerencia: {failureDetail.hint}</p>
                      )}
                      {(failureDetail.httpStatus || failureDetail.code) && (
                        <p className="font-mono text-xs opacity-80">
                          {failureDetail.httpStatus ? `HTTP ${failureDetail.httpStatus}` : ""}
                          {failureDetail.httpStatus && failureDetail.code ? " · " : ""}
                          {failureDetail.code ? `Código ${failureDetail.code}` : ""}
                        </p>
                      )}
                    </div>
                  </SiteCorpAlert>
                )}

                <dl className="grid gap-3 sm:grid-cols-2">
                  {[
                    ["Fecha y hora", formatAuditDateTime(selectedEvent.occurred_at)],
                    ["Ámbito", AUDIT_SCOPE_LABELS[selectedEvent.scope]],
                    ["Entidad", selectedEvent.entity_name || "—"],
                    ["Módulo", auditModuleLabel(resolvedModule)],
                    ["Operación", resolvedAction.operationLabel],
                    ["Acción", resolvedAction.summary],
                    ["Resultado", AUDIT_RESULT_LABELS[selectedEvent.result]],
                    ["Ejecutor", auditActorLabel(selectedEvent)],
                    ["ID del ejecutor", selectedEvent.actor_user_id || "—"],
                    ["Tipo de registro", entityTypeDisplay],
                    ["Registro afectado", selectedEvent.record_id || "—"],
                    ["Código técnico", selectedEvent.action],
                  ].map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        {label}
                      </dt>
                      <dd
                        className={`break-words text-sm ${
                          label === "Código técnico"
                            ? "font-mono text-xs text-muted-foreground"
                            : label === "Acción"
                              ? `font-medium ${OPERATION_TEXT_TONE[resolvedAction.category]}`
                              : "text-ink"
                        }`}
                      >
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>

                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Descripción
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-ink">
                    {cleanDescription}
                  </p>
                </div>

                {selectedEvent.old_values && (
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Valores anteriores
                    </p>
                    <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-muted p-3 text-xs text-ink">
                      {JSON.stringify(selectedEvent.old_values, null, 2)}
                    </pre>
                  </div>
                )}

                {selectedEvent.new_values && (
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {failureDetail ? "Datos de la solicitud y respuesta" : "Valores nuevos"}
                    </p>
                    <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-muted p-3 text-xs text-ink">
                      {JSON.stringify(selectedEvent.new_values, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )
          })()}

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <SiteCorpButton type="button" variant="outline" onClick={() => setSelectedEvent(null)}>
              Cerrar
            </SiteCorpButton>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default AdminHistory
