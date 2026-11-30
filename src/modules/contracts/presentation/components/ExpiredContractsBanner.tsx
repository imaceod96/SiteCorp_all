import * as React from "react"
import { Link } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { ArrowUpRight, Briefcase, CalendarClock, UserCheck } from "lucide-react"
import { SiteCorpCard } from "@/shared/components/ui/sitecorp-card"
import { SiteCorpStatusBadge } from "@/shared/components/ui/sitecorp-status-badge"
import { fetchContractAlerts } from "../../application/contract-alerts.queries"
import {
  CONTRACT_ALERT_META,
  deadlineLabel,
  formatContractDate,
  selectExpiredAndDueTodayAlerts,
  type ContractAlertRow,
} from "../../domain/contract-alerts.rules"

interface ExpiredContractsBannerProps {
  entityId: string | null | undefined
  entityIds?: string[]
  enabled?: boolean
}

export const ExpiredContractsBanner: React.FC<ExpiredContractsBannerProps> = ({
  entityId,
  entityIds,
  enabled = true,
}) => {
  const targetIds = React.useMemo(() => {
    if (entityIds && entityIds.length > 0) return entityIds
    return entityId ? [entityId] : []
  }, [entityId, entityIds])

  const query = useQuery({
    queryKey: ["contract-alerts", "expired-banner", entityId, targetIds],
    queryFn: async () => {
      const perEntity = await Promise.all(
        targetIds.map((id) => fetchContractAlerts(id, { horizonDays: 0 }))
      )
      return selectExpiredAndDueTodayAlerts(perEntity.flat())
    },
    enabled: enabled && targetIds.length > 0,
    staleTime: 0,
    refetchOnMount: "always",
  })

  const rows = React.useMemo(() => query.data ?? [], [query.data])

  if (!enabled || query.isLoading || rows.length === 0) return null

  const overdueCount = rows.filter((r) => r.alert_state === "OVERDUE").length
  const dueTodayCount = rows.filter((r) => r.alert_state === "DUE_TODAY").length

  const title =
    overdueCount > 0 && dueTodayCount > 0
      ? "Contratos por tiempo determinado vencidos y por vencer hoy"
      : overdueCount > 0
        ? "Contratos por tiempo determinado vencidos"
        : "Contratos por tiempo determinado que vencen hoy"

  return (
    <SiteCorpCard
      role="region"
      aria-label="Avisos de contratos por tiempo determinado vencidos"
      className="rounded-2xl border-sitecorp-danger/40 bg-sitecorp-danger/5"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-sitecorp-danger/15 p-2.5 text-sitecorp-danger">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-ink">{title}</h3>
                {overdueCount > 0 && (
                  <SiteCorpStatusBadge status="danger">
                    {overdueCount} {overdueCount === 1 ? "vencido" : "vencidos"}
                  </SiteCorpStatusBadge>
                )}
                {dueTodayCount > 0 && (
                  <SiteCorpStatusBadge status="warning">
                    {dueTodayCount} {dueTodayCount === 1 ? "vence hoy" : "vencen hoy"}
                  </SiteCorpStatusBadge>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Contratos por tiempo determinado que requieren renovación, cambio de contrato o
                baja por RRHH. Mientras el contrato permanezca vencido, el trabajador no se incluirá
                en la prenómina.
              </p>
            </div>
          </div>

          <Link
            to="/contracts/alerts"
            className="inline-flex items-center gap-1 rounded-lg border border-sitecorp-danger/30 bg-white px-3 py-1.5 text-xs font-medium text-sitecorp-danger transition-colors hover:bg-sitecorp-danger/10"
          >
            Ver vencimientos
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {rows.slice(0, 6).map((row) => (
            <div
              key={row.contract_id}
              className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-white p-3 shadow-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <Link
                    to={`/workers/${row.worker_id}?tab=contratacion`}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink hover:text-sitecorp-primary hover:underline"
                  >
                    <UserCheck className="h-4 w-4 shrink-0 text-sitecorp-primary" />
                    <span className="truncate">{row.worker_name}</span>
                  </Link>
                  <SiteCorpStatusBadge status={CONTRACT_ALERT_META[row.alert_state].badge}>
                    {CONTRACT_ALERT_META[row.alert_state].label}
                  </SiteCorpStatusBadge>
                </div>
                <p className="font-mono text-xs text-muted-foreground">CI: {row.identification}</p>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Briefcase className="h-3.5 w-3.5 shrink-0 text-sitecorp-secondary-orange" />
                  <span className="truncate">
                    {row.position_name || row.job_name || "Sin puesto asignado"}
                  </span>
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-border pt-2 text-xs">
                <span className="font-medium text-sitecorp-danger">
                  {row.contract_end_date
                    ? `${formatContractDate(row.contract_end_date)} · `
                    : ""}
                  {deadlineLabel(row.days_remaining, row.contract_end_date)}
                </span>
                <Link
                  to={`/workers/${row.worker_id}?tab=contratacion`}
                  className="inline-flex shrink-0 items-center gap-1 font-medium text-sitecorp-primary hover:underline"
                >
                  Gestionar
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>

        {rows.length > 6 && (
          <p className="text-xs text-muted-foreground">
            Mostrando 6 de {rows.length} contrato(s). Consulta el listado completo en{" "}
            <Link to="/contracts/alerts" className="font-medium text-sitecorp-primary hover:underline">
              Vencimientos de contratos
            </Link>
            .
          </p>
        )}
      </div>
    </SiteCorpCard>
  )
}
