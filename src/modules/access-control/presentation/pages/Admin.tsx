import * as React from "react"
import { useNavigate } from "react-router-dom"
import { companyClientMetrics, loadCompanyClients } from "@/modules/company-client"
import { usePlatformCapabilities } from "@/modules/access-control/presentation/hooks/use-platform-capabilities"
import { SiteCorpPageHeader } from "@/shared/components/ui/sitecorp-page-header"
import { SiteCorpCard } from "@/shared/components/ui/sitecorp-card"
import { SiteCorpStatusBadge } from "@/shared/components/ui/sitecorp-status-badge"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import {
  Building2,
  Users,
  Shield,
  ArrowRight,
  Layers,
  FolderOpen,
  History,
  Scale,
} from "lucide-react"

const Admin = () => {
  const navigate = useNavigate()
  const { capabilities, loading: capsLoading } = usePlatformCapabilities()
  const [metrics, setMetrics] = React.useState({
    total: 0,
    active: 0,
    inactive: 0,
  })
  const [loading, setLoading] = React.useState(true)

  React.useEffect(() => {
    if (capsLoading) return
    if (!capabilities.canViewClients) {
      setLoading(false)
      return
    }
    const loadMetrics = async () => {
      try {
        const companyClients = await loadCompanyClients()
        setMetrics(companyClientMetrics(companyClients))
      } catch (error) {
        console.error("Error loading metrics:", error)
      } finally {
        setLoading(false)
      }
    }
    void loadMetrics()
  }, [capsLoading, capabilities.canViewClients])

  const quickActionItems: Array<
    { path: string; label: string; icon: React.ReactNode } | false
  > = [
    capabilities.canViewClients && {
      path: "/admin/companies",
      label: "Clientes",
      icon: <Building2 className="mr-2 h-4 w-4" />,
    },
    capabilities.canViewCandidatesPool && {
      path: "/admin/candidates",
      label: "Bolsa de Candidatos",
      icon: <Users className="mr-2 h-4 w-4 text-sitecorp-primary" />,
    },
    capabilities.canViewDocuments && {
      path: "/admin/documents",
      label: "Documentos globales",
      icon: <FolderOpen className="mr-2 h-4 w-4 text-sitecorp-primary" />,
    },
    capabilities.canViewPlans && {
      path: "/admin/plans",
      label: "Planes por entidad",
      icon: <Layers className="mr-2 h-4 w-4 text-sitecorp-primary" />,
    },
    capabilities.canViewGlobalSalary && {
      path: "/admin/settings/salary-scale",
      label: "Escala salarial presupuestada",
      icon: <Scale className="mr-2 h-4 w-4 text-sitecorp-primary" />,
    },
    capabilities.canViewUsers && {
      path: "/admin/users",
      label: "Usuarios de plataforma",
      icon: <Users className="mr-2 h-4 w-4" />,
    },
    capabilities.canViewRoles && {
      path: "/admin/roles",
      label: "Roles y permisos",
      icon: <Shield className="mr-2 h-4 w-4" />,
    },
    capabilities.canViewHistory && {
      path: "/admin/history",
      label: "Historial de auditoría",
      icon: <History className="mr-2 h-4 w-4" />,
    },
  ]
  const quickActions = quickActionItems.filter(
    (item): item is { path: string; label: string; icon: React.ReactNode } => Boolean(item)
  )

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <SiteCorpPageHeader
        title="Administración Global"
        description="Gestión de la plataforma SiteCorp"
      />

      {capabilities.canViewClients && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <SiteCorpCard title="Total de clientes">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-2xl sm:text-3xl font-bold text-ink">{loading ? "—" : metrics.total}</p>
                <p className="text-sm text-muted-foreground">Clientes registrados</p>
              </div>
              <Building2 className="h-8 w-8 shrink-0 text-sitecorp-primary" />
            </div>
          </SiteCorpCard>
          <SiteCorpCard title="Clientes activos">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-2xl sm:text-3xl font-bold text-sitecorp-success">
                  {loading ? "—" : metrics.active}
                </p>
                <p className="text-sm text-muted-foreground">Clientes activos</p>
              </div>
              <SiteCorpStatusBadge status="success">Activo</SiteCorpStatusBadge>
            </div>
          </SiteCorpCard>
          <SiteCorpCard title="Clientes inactivos" className="sm:col-span-2 lg:col-span-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-2xl sm:text-3xl font-bold text-sitecorp-warning">
                  {loading ? "—" : metrics.inactive}
                </p>
                <p className="text-sm text-muted-foreground">Clientes inactivos</p>
              </div>
              <SiteCorpStatusBadge status="warning">Inactivo</SiteCorpStatusBadge>
            </div>
          </SiteCorpCard>
        </div>
      )}

      {quickActions.length > 0 && (
        <div className="grid gap-4">
          <SiteCorpCard title="Acciones rápidas">
            <div className="grid gap-3 sm:grid-cols-2">
              {quickActions.map((action) => (
                <SiteCorpButton
                  key={action.path}
                  className="h-auto min-h-10 w-full justify-start whitespace-normal text-left"
                  variant="outline"
                  onClick={() => navigate(action.path)}
                >
                  {action.icon}
                  <span className="min-w-0 break-words">{action.label}</span>
                </SiteCorpButton>
              ))}
            </div>
          </SiteCorpCard>
        </div>
      )}

      {capabilities.canViewClients && (
        <div className="mt-6">
          <SiteCorpButton onClick={() => navigate("/admin/companies")}>
            Ir a Clientes <ArrowRight className="ml-2 h-4 w-4" />
          </SiteCorpButton>
        </div>
      )}
    </div>
  )
}

export default Admin