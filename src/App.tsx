import * as React from "react"
import { Toaster } from "@/shared/components/ui/toaster"
import { Toaster as Sonner } from "@/shared/components/ui/sonner"
import { TooltipProvider } from "@/shared/components/ui/tooltip"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate, useParams } from "react-router-dom"
import { supabase } from "@/lib/supabase"
import { AuthProvider, useAuth } from "@/app/providers"
import { CurrentCompanyClientProvider } from "@/app/providers"
import { CurrentEntityProvider, useCurrentEntity } from "@/app/providers"
import { SalaryProvider } from "@/app/providers"
import { resolveLegacyEntityPath } from "@/modules/organization-structure"
import { PlatformAdminLayout } from "@/modules/access-control/presentation/components/platform-admin-layout"
import EntityRouteWrapper from "@/modules/access-control/presentation/components/entity-route-wrapper"
import { CompanyClientLayout } from "@/modules/company-client/presentation/components/company-client-layout"
import { SiteCorpBrand } from "@/shared/components/sitecorp-brand"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import Login from "@/modules/access-control/presentation/pages/Login"
import Index from "@/modules/organization-structure/presentation/pages/Index"
import Organization from "@/modules/organization-structure/presentation/pages/Organization"
import OrganizationDetail from "@/modules/organization-structure/presentation/pages/OrganizationDetail"
import Candidates from "@/modules/people/presentation/pages/Candidates"
import Hiring from "@/modules/people/presentation/pages/Hiring"
import Admin from "@/modules/access-control/presentation/pages/Admin"
import Account from "@/modules/access-control/presentation/pages/Account"
import Organizations from "@/modules/access-control/presentation/pages/Organizations"
import PlatformUsers from "@/modules/access-control/presentation/pages/PlatformUsers"
import AdminDocuments from "@/modules/platform-documents/presentation/pages/AdminDocuments"
import AdminHistory from "@/modules/audit-history/presentation/pages/AdminHistory"
import AdminCandidates from "@/modules/people/presentation/pages/AdminCandidates"
import MustChangePassword from "@/modules/access-control/presentation/pages/MustChangePassword"
import RolesPermissions from "@/modules/access-control/presentation/pages/RolesPermissions"
import CompanyClientUsers from "@/modules/company-client/presentation/pages/CompanyClientUsers"
import CompanyClientInvitations from "@/modules/company-client/presentation/pages/CompanyClientInvitations"
import CompanyClientRoles from "@/modules/company-client/presentation/pages/CompanyClientRoles"
import AdminSettingsSalaryScale from "@/modules/organization-structure/presentation/pages/AdminSettingsSalaryScale"
import AdminEntityPlans from "@/modules/entity-plans/presentation/pages/AdminEntityPlans"
import EntitySummary from "@/modules/entity-summary/presentation/pages/EntitySummary"
import EntityCandidates from "@/modules/people/presentation/pages/EntityCandidates"
import PublicCandidateRegistration from "@/modules/people/presentation/pages/PublicCandidateRegistration"
import EntityPrenomina from "@/modules/payroll-preparation/presentation/pages/EntityPrenomina"
import EntitySettingsAnnualCalendar from "@/modules/payroll-preparation/presentation/pages/EntitySettingsAnnualCalendar"
import CandidateDetail from "@/modules/people/presentation/pages/CandidateDetail"
import CandidateEdit from "@/modules/people/presentation/pages/CandidateEdit"
import EntityStaffing from "@/modules/organization-structure/presentation/pages/EntityStaffing"
import PositionShiftCalendar from "@/modules/organization-structure/presentation/pages/PositionShiftCalendar"
import EntityWorkers from "@/modules/people/presentation/pages/EntityWorkers"
import EntityReentries from "@/modules/people/presentation/pages/EntityReentries"
import EntityHiring from "@/modules/people/presentation/pages/EntityHiring"
import EntityContractAlerts from "@/modules/contracts/presentation/pages/EntityContractAlerts"
import ChangeContractDialog from "@/modules/people/presentation/components/ChangeContractDialog"
import SeparateWorkerDialog from "@/modules/people/presentation/components/SeparateWorkerDialog"
import EntityVacations from "@/modules/vacations-licenses/vacations/presentation/pages/EntityVacations"
import EntityMedicalCertificates from "@/modules/vacations-licenses/medical-certificates/presentation/pages/EntityMedicalCertificates"
import EntityPendingDocuments from "@/modules/document-generation/presentation/pages/EntityPendingDocuments"
import EntityTraining from "@/modules/training/presentation/pages/EntityTraining"
import EntitySst from "@/modules/sst/presentation/pages/EntitySst"
import WorkerDetail from "@/modules/people/presentation/pages/WorkerDetail"
import EntitySettings from "@/modules/organization-structure/presentation/pages/EntitySettings"
import EntitySettingsUsers from "@/modules/organization-structure/presentation/pages/EntitySettingsUsers"
import EntitySettingsRoles from "@/modules/organization-structure/presentation/pages/EntitySettingsRoles"
import EntitySettingsSalary from "@/modules/organization-structure/presentation/pages/EntitySettingsSalary"
import EntitySettingsTenureScale from "@/modules/organization-structure/presentation/pages/EntitySettingsTenureScale"
import EntitySettingsGoverningDocuments from "@/modules/organization-structure/presentation/pages/EntitySettingsGoverningDocuments"
import EntitySettingsStaffing from "@/modules/organization-structure/presentation/pages/EntitySettingsStaffing"
import EntitySettingsWorkContents from "@/modules/organization-structure/presentation/pages/EntitySettingsWorkContents"
import EntitySettingsContractData from "@/modules/organization-structure/presentation/pages/EntitySettingsContractData"
import EntitySettingsDocumentTemplates from "@/modules/document-templates/presentation/pages/EntitySettingsDocumentTemplates"
import EntitySettingsDocumentTemplateDetail from "@/modules/document-templates/presentation/pages/EntitySettingsDocumentTemplateDetail"
import EntitySettingsInitialImport from "@/modules/organization-structure/presentation/pages/EntitySettingsInitialImport"
import EntitySettingsEmploymentRegistry from "@/modules/organization-structure/presentation/pages/EntitySettingsEmploymentRegistry"
import { UserManualPage } from "@/modules/user-manual"
import NotFound from "@/app/pages/NotFound"

const queryClient = new QueryClient()

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error("SiteCorp render error:", error)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-sitecorp-background p-4 sm:p-6">
          <div className="w-full max-w-lg rounded-2xl border border-sitecorp-danger/30 bg-white p-4 sm:p-6 shadow-sm">
            <p className="text-sm font-semibold text-sitecorp-danger">Error de la aplicación</p>
            <p className="mt-2 text-sm text-ink">
              SiteCorp no pudo renderizar la interfaz. Recarga la página para continuar.
            </p>
            <pre className="mt-4 max-h-40 overflow-auto rounded-lg bg-sitecorp-background p-3 text-xs text-muted-foreground">
              {this.state.error.message}
            </pre>
            <button
              type="button"
              className="mt-4 rounded-lg bg-sitecorp-primary px-4 py-2 text-sm font-medium text-white"
              onClick={() => window.location.reload()}
            >
              Recargar
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

const LoadingScreen = () => (
  <div className="flex min-h-dvh w-full items-center justify-center bg-white p-4">
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center gap-6 px-4 sm:px-6 text-center"
    >
      <SiteCorpBrand
        variant="full"
        size="lg"
        className="w-full max-w-[130px] sm:max-w-[190px] h-auto sm:h-auto"
        alt="SiteCorp"
      />
      <span
        aria-hidden="true"
        className="h-8 w-8 animate-spin rounded-full border-[3px] border-sitecorp-primary/25 border-t-sitecorp-primary motion-reduce:animate-none"
      />
      <p className="text-sm text-muted-foreground">Cargando SiteCorp...</p>
    </div>
  </div>
)

const IdentityErrorScreen = ({ onRetry }: { onRetry: () => void }) => (
  <div className="flex min-h-dvh w-full items-center justify-center bg-white p-4">
    <div role="alert" className="w-full max-w-md px-4 sm:px-6 text-center">
      <SiteCorpBrand
        variant="full"
        size="md"
        className="mx-auto w-full max-w-[140px] sm:max-w-[160px] h-auto sm:h-auto"
        alt="SiteCorp"
      />
      <p className="mt-6 text-sm font-semibold text-ink">No se pudo verificar tu identidad</p>
      <p className="mt-2 text-sm text-muted-foreground">
        Comprueba tu conexión e inténtalo de nuevo. Si el problema continúa, cierra sesión y
        vuelve a entrar.
      </p>
      <SiteCorpButton className="mt-6" onClick={onRetry}>
        Reintentar
      </SiteCorpButton>
    </div>
  </div>
)

/**
 * No se pudo COMPROBAR el requisito de cambio de contraseña: NO se concede acceso normal.
 * Se ofrece reintentar (manual) y cerrar sesión.
 */
const PasswordRequirementErrorScreen = ({
  onRetry,
  onLogout,
}: {
  onRetry: () => void
  onLogout: () => void
}) => (
  <div className="flex min-h-dvh w-full items-center justify-center bg-white p-4">
    <div role="alert" className="w-full max-w-md px-4 sm:px-6 text-center">
      <SiteCorpBrand
        variant="full"
        size="md"
        className="mx-auto w-full max-w-[140px] sm:max-w-[160px] h-auto sm:h-auto"
        alt="SiteCorp"
      />
      <p className="mt-6 text-sm font-semibold text-ink">No se pudo verificar tu acceso</p>
      <p className="mt-2 text-sm text-muted-foreground">
        No pudimos comprobar el estado de tu contraseña. Por seguridad no se concede acceso
        hasta verificarlo. Comprueba tu conexión e inténtalo de nuevo.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <SiteCorpButton onClick={onRetry}>Reintentar</SiteCorpButton>
        <SiteCorpButton variant="outline" onClick={onLogout}>
          Cerrar sesión
        </SiteCorpButton>
      </div>
    </div>
  </div>
)

const LegacyEntityRouteBridge = () => {
  const { entityId, "*": splat = "" } = useParams<{ entityId: string; "*": string }>()
  const { enterEntityWorkspace } = useCurrentEntity()
  const navigate = useNavigate()
  const location = useLocation()

  React.useEffect(() => {
    if (!entityId) return
    enterEntityWorkspace(entityId)
    const cleanPath = resolveLegacyEntityPath(splat)
    navigate(`${cleanPath}${location.search}${location.hash}`, { replace: true })
  }, [entityId, splat, location.search, location.hash, enterEntityWorkspace, navigate])

  return <LoadingScreen />
}

const LegacyStaffingWorkerRedirect = () => {
  const { workerId } = useParams<{ workerId: string }>()
  const location = useLocation()
  return (
    <Navigate
      to={`/workers/${workerId ?? ""}${location.search}${location.hash}`}
      replace
    />
  )
}

const DirectWorkerRouteBridge = () => {
  const { workerId } = useParams<{ workerId: string }>()
  const { enterEntityWorkspace } = useCurrentEntity()
  const navigate = useNavigate()
  const location = useLocation()

  React.useEffect(() => {
    let cancelled = false
    if (!workerId) {
      navigate("/admin", { replace: true })
      return
    }
    void supabase
      .from("workers")
      .select("organization_entity_id")
      .eq("id", workerId)
      .maybeSingle()
      .then(
        ({ data }) => {
          if (cancelled) return
          const entityId = (data as { organization_entity_id?: string | null } | null)?.organization_entity_id
          if (entityId) {
            enterEntityWorkspace(entityId)
            navigate(`/workers/${workerId}${location.search}${location.hash}`, { replace: true })
          } else {
            navigate("/admin", { replace: true })
          }
        },
        () => {
          if (!cancelled) navigate("/admin", { replace: true })
        }
      )
    return () => {
      cancelled = true
    }
  }, [workerId, enterEntityWorkspace, navigate, location.search, location.hash])

  return <LoadingScreen />
}

const AppRoutes = () => {
  const {
    authLoading,
    authReady,
    identityError,
    passwordChangeRequired,
    refreshPasswordRequirement,
    retryIdentity,
    logout,
    user,
    isPlatformUser,
    isProfileActive,
  } = useAuth()
  const { activeEntityId, enterEntityWorkspace } = useCurrentEntity()
  const location = useLocation()

  const queryEntityId = React.useMemo(() => {
    const params = new URLSearchParams(location.search)
    return params.get("entity")
  }, [location.search])

  React.useEffect(() => {
    if (queryEntityId && queryEntityId !== activeEntityId) {
      enterEntityWorkspace(queryEntityId)
    }
  }, [queryEntityId, activeEntityId, enterEntityWorkspace])

  if (authLoading) {
    return <LoadingScreen />
  }

  if (identityError) {
    return <IdentityErrorScreen onRetry={retryIdentity} />
  }

  if (!authReady) {
    return <LoadingScreen />
  }

  if (!user || !isProfileActive) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }

  // BLOQUEO DE NAVEGACIÓN: con un cambio obligatorio pendiente NO se monta ningún layout ni
  // página protegida. La barrera real está en el backend; esto impide el uso normal por la
  // interfaz y garantiza que no se pueda «saltar» por navegación.
  if (passwordChangeRequired === "required") {
    return <MustChangePassword />
  }

  // No se pudo COMPROBAR el requisito: no se concede acceso normal hasta verificarlo.
  if (passwordChangeRequired === "unverified") {
    return (
      <PasswordRequirementErrorScreen
        onRetry={() => void refreshPasswordRequirement()}
        onLogout={logout}
      />
    )
  }

  // Compatibilidad retroactiva: cualquier enlace /entity/:entityId/* activa la entidad en
  // sesión y reemplaza la URL por la ruta limpia del espacio de trabajo (/home, /workers, etc.).
  if (location.pathname.startsWith("/entity/")) {
    return (
      <Routes>
        <Route path="/entity/:entityId/*" element={<LegacyEntityRouteBridge />} />
        <Route path="/entity/:entityId" element={<LegacyEntityRouteBridge />} />
      </Routes>
    )
  }

  const isAdminPath =
    location.pathname === "/admin" || location.pathname.startsWith("/admin/")
  const isOrganizationPath =
    location.pathname === "/organization" || location.pathname.startsWith("/organization/")
  const isTenantPath = location.pathname.startsWith("/tenant/")

  const effectiveActiveEntityId = activeEntityId || queryEntityId

  const shouldRenderEntityWorkspace =
    Boolean(effectiveActiveEntityId) &&
    !isAdminPath &&
    !isOrganizationPath &&
    (!isTenantPath || isPlatformUser)

  if (shouldRenderEntityWorkspace) {
    return (
      <Routes>
        <Route element={<EntityRouteWrapper />}>
          <Route path="/" element={<Navigate to="/home" replace />} />
          <Route path="/home" element={<EntitySummary />} />
          <Route path="/summary" element={<Navigate to="/home" replace />} />
          <Route path="/panel" element={<Navigate to="/home" replace />} />
          <Route path="/candidates" element={<EntityCandidates />} />
          <Route path="/payroll-preparation" element={<EntityPrenomina />} />
          <Route path="/candidates/:candidateId" element={<CandidateDetail />} />
          <Route path="/candidates/:candidateId/edit" element={<CandidateEdit />} />
          <Route path="/workers" element={<EntityWorkers />} />
          <Route path="/workers/:workerId" element={<WorkerDetail />} />
          <Route path="/reentries" element={<EntityReentries />} />
          <Route path="/staffing" element={<EntityStaffing />} />
          <Route path="/staffing/positions/:positionId/shifts" element={<PositionShiftCalendar />} />
          <Route path="/staffing/workers/:workerId" element={<LegacyStaffingWorkerRedirect />} />
          <Route path="/hiring" element={<EntityHiring />} />
          <Route path="/training" element={<EntityTraining />} />
          <Route path="/sst" element={<EntitySst />} />
          {/* Composición modular: la página de vencimientos (Contratos) recibe los
              diálogos de acciones laborales que pertenecen a Personas. */}
          <Route
            path="/contracts/alerts"
            element={
              <EntityContractAlerts
                ChangeContractDialog={ChangeContractDialog}
                SeparateWorkerDialog={SeparateWorkerDialog}
              />
            }
          />
          <Route path="/vacations" element={<EntityVacations />} />
          <Route path="/medical-certificates" element={<EntityMedicalCertificates />} />
          <Route path="/documents/pending" element={<EntityPendingDocuments />} />
          <Route path="/settings" element={<EntitySettings />} />
          <Route path="/settings/staffing" element={<EntitySettingsStaffing />} />
          <Route path="/settings/work-contents" element={<EntitySettingsWorkContents />} />
          <Route path="/settings/initial-import" element={<EntitySettingsInitialImport />} />
          <Route path="/settings/altas-bajas" element={<EntitySettingsEmploymentRegistry />} />
          <Route path="/settings/employment-registry" element={<EntitySettingsEmploymentRegistry />} />
          <Route path="/settings/users" element={<EntitySettingsUsers />} />
          <Route path="/settings/roles" element={<EntitySettingsRoles />} />
          <Route path="/settings/salary" element={<EntitySettingsSalary />} />
          <Route path="/settings/tenure-scale" element={<EntitySettingsTenureScale />} />
          <Route path="/settings/annual-calendar" element={<EntitySettingsAnnualCalendar />} />
          <Route path="/settings/governing-documents" element={<EntitySettingsGoverningDocuments />} />
          <Route path="/settings/contract-data" element={<EntitySettingsContractData />} />
          <Route path="/settings/document-templates" element={<EntitySettingsDocumentTemplates />} />
          <Route path="/settings/document-templates/:templateId" element={<EntitySettingsDocumentTemplateDetail />} />
          <Route path="/manual" element={<UserManualPage />} />
          <Route path="/settings/manual" element={<UserManualPage />} />
          <Route path="*" element={<Navigate to="/home" replace />} />
        </Route>
      </Routes>
    )
  }

  if (isPlatformUser) {
    return (
      <Routes>
        <Route path="/workers/:workerId" element={<DirectWorkerRouteBridge />} />
        <Route path="/staffing/workers/:workerId" element={<DirectWorkerRouteBridge />} />
        <Route element={<PlatformAdminLayout />}>
          <Route path="/admin" element={<Admin />} />
          <Route path="/admin/companies" element={<Organizations />} />
          <Route path="/admin/candidates" element={<AdminCandidates />} />
          <Route path="/admin/users" element={<PlatformUsers />} />
          <Route path="/admin/documents" element={<AdminDocuments />} />
          <Route path="/admin/history" element={<AdminHistory />} />
          <Route path="/admin/roles" element={<RolesPermissions />} />
          <Route path="/admin/plans" element={<AdminEntityPlans />} />
          <Route path="/admin/account" element={<Account />} />
          <Route path="/admin/settings/salary-scale" element={<AdminSettingsSalaryScale />} />
          <Route path="/admin/manual" element={<UserManualPage />} />
          <Route path="/organization/:entityId" element={<OrganizationDetail />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Route>
      </Routes>
    )
  }

  return (
    <Routes>
      <Route path="/workers/:workerId" element={<DirectWorkerRouteBridge />} />
      <Route path="/staffing/workers/:workerId" element={<DirectWorkerRouteBridge />} />
      <Route element={<CompanyClientLayout />}>
        <Route path="/" element={<Index />} />
        <Route path="/organization" element={<Organization />} />
        <Route path="/organization/:entityId" element={<OrganizationDetail />} />
        <Route path="/candidates" element={<Candidates />} />
        <Route path="/hiring" element={<Hiring />} />
        <Route path="/tenant/users" element={<CompanyClientUsers />} />
        <Route path="/tenant/roles" element={<CompanyClientRoles />} />
        <Route path="/tenant/invitations" element={<CompanyClientInvitations />} />
        <Route path="/manual" element={<UserManualPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

const RootRouter = () => {
  const location = useLocation()

  // El portal público /registro/:token se renderiza sin proveedores de sesión ni contexto interno
  if (location.pathname.startsWith("/registro/") || location.pathname === "/registro") {
    return (
      <Routes>
        <Route path="/registro/:token" element={<PublicCandidateRegistration />} />
        <Route path="/registro" element={<PublicCandidateRegistration />} />
      </Routes>
    )
  }

  return (
    <AuthProvider>
      <CurrentCompanyClientProvider>
        <CurrentEntityProvider>
          <SalaryProvider>
            <AppRoutes />
          </SalaryProvider>
        </CurrentEntityProvider>
      </CurrentCompanyClientProvider>
    </AuthProvider>
  )
}

const App = () => (
  <AppErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <RootRouter />
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </AppErrorBoundary>
)

export default App