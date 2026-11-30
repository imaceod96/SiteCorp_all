/**
 * Control de acceso — Reglas puras de capacidades de plataforma (Nivel 1).
 *
 * Mapea los códigos oficiales de `public.platform_permissions` a capacidades de interfaz.
 * La autorización efectiva siempre la aplica el backend (RPC, RLS y políticas de Storage);
 * estas reglas únicamente mantienen sincronizada la visibilidad de rutas, menús y acciones
 * con los permisos reales del rol.
 */

export const ALL_PLATFORM_PERMISSION_CODES = [
  "tenants.view",
  "tenants.create",
  "tenants.edit",
  "tenants.activate",
  "tenants.deactivate",
  "tenants.delete",
  "tenants.enter",
  "organizations.view_all",
  "organizations.manage_all",
  "organizations.delete",
  "entity_settings.view",
  "entity_settings.manage",
  "entity_modules.view",
  "entity_modules.manage",
  "entity_plans.view",
  "entity_plans.manage",
  "platform_candidates.view",
  "platform_candidates.manage",
  "platform_documents.view",
  "platform_documents.manage",
  "platform_audit.view",
  "users.view_all",
  "users.manage_all",
  "users.invite",
  "platform_roles.view",
  "platform_roles.manage",
  "reports.cross_tenant",
  "platform_settings.view",
  "platform_settings.manage",
  "salary.view",
  "salary.manage",
] as const

export type PlatformPermissionCode = (typeof ALL_PLATFORM_PERMISSION_CODES)[number]

export interface PlatformCapabilities {
  canViewClients: boolean
  canCreateClients: boolean
  canEditClients: boolean
  canActivateClients: boolean
  canDeactivateClients: boolean
  canDeleteClients: boolean
  canEnterClients: boolean
  canViewOrganizations: boolean
  canManageOrganizations: boolean
  canDeleteOrganizations: boolean
  canEnterEntityWorkspace: boolean
  canViewEntityUsers: boolean
  canViewCandidatesPool: boolean
  canManageCandidatesPool: boolean
  canViewDocuments: boolean
  canManageDocuments: boolean
  canViewHistory: boolean
  canViewPlans: boolean
  canManagePlans: boolean
  canViewUsers: boolean
  canManageUsers: boolean
  canInviteUsers: boolean
  canViewRoles: boolean
  canManageRoles: boolean
  canViewGlobalSalary: boolean
  canManageGlobalSalary: boolean
  canViewPlatformSettings: boolean
  canManagePlatformSettings: boolean
  canViewCrossTenantReports: boolean
}

export function resolvePlatformCapabilities(
  isPlatformSuperAdmin: boolean,
  grantedCodes: ReadonlySet<string>
): PlatformCapabilities {
  const has = (code: PlatformPermissionCode) => isPlatformSuperAdmin || grantedCodes.has(code)

  const canCreateClients = has("tenants.create")
  const canEditClients = has("tenants.edit")
  const canActivateClients = has("tenants.activate")
  const canDeactivateClients = has("tenants.deactivate")
  const canDeleteClients = has("tenants.delete")
  const canEnterClients = has("tenants.enter")

  const canManageOrganizations = has("organizations.manage_all")
  const canDeleteOrganizations = has("organizations.delete")
  const canViewOrganizations =
    has("organizations.view_all") || canManageOrganizations || canDeleteOrganizations

  const canViewClients =
    has("tenants.view") ||
    canCreateClients ||
    canEditClients ||
    canActivateClients ||
    canDeactivateClients ||
    canDeleteClients ||
    canEnterClients ||
    canViewOrganizations

  const canEnterEntityWorkspace =
    has("entity_settings.view") ||
    has("entity_settings.manage") ||
    has("entity_modules.view") ||
    has("entity_modules.manage")

  const canManageUsers = has("users.manage_all")
  const canInviteUsers = has("users.invite") || canManageUsers
  const canViewUsers = has("users.view_all") || canManageUsers || has("users.invite")

  const canViewEntityUsers =
    canViewUsers || has("entity_settings.view") || has("entity_settings.manage")

  const canManageCandidatesPool = has("platform_candidates.manage")
  const canViewCandidatesPool = has("platform_candidates.view") || canManageCandidatesPool

  const canManageDocuments = has("platform_documents.manage")
  const canViewDocuments = has("platform_documents.view") || canManageDocuments

  const canViewHistory = has("platform_audit.view")

  const canManagePlans = has("entity_plans.manage")
  const canViewPlans = has("entity_plans.view") || canManagePlans

  const canManageRoles = has("platform_roles.manage")
  const canViewRoles = has("platform_roles.view") || canManageRoles

  const canManageGlobalSalary = has("salary.manage")
  const canViewGlobalSalary = has("salary.view") || canManageGlobalSalary

  const canManagePlatformSettings = has("platform_settings.manage")
  const canViewPlatformSettings = has("platform_settings.view") || canManagePlatformSettings

  const canViewCrossTenantReports = has("reports.cross_tenant")

  return {
    canViewClients,
    canCreateClients,
    canEditClients,
    canActivateClients,
    canDeactivateClients,
    canDeleteClients,
    canEnterClients,
    canViewOrganizations,
    canManageOrganizations,
    canDeleteOrganizations,
    canEnterEntityWorkspace,
    canViewEntityUsers,
    canViewCandidatesPool,
    canManageCandidatesPool,
    canViewDocuments,
    canManageDocuments,
    canViewHistory,
    canViewPlans,
    canManagePlans,
    canViewUsers,
    canManageUsers,
    canInviteUsers,
    canViewRoles,
    canManageRoles,
    canViewGlobalSalary,
    canManageGlobalSalary,
    canViewPlatformSettings,
    canManagePlatformSettings,
    canViewCrossTenantReports,
  }
}

/** ¿Puede el usuario alternar el estado activo/inactivo del cliente indicado? */
export function canToggleClientActiveStatus(
  capabilities: Pick<PlatformCapabilities, "canActivateClients" | "canDeactivateClients">,
  currentIsActive: boolean
): boolean {
  return currentIsActive ? capabilities.canDeactivateClients : capabilities.canActivateClients
}

/** ¿Puede el usuario abrir el diálogo de edición sobre un cliente concreto? */
export function canOpenEditClientModal(
  capabilities: Pick<
    PlatformCapabilities,
    "canEditClients" | "canActivateClients" | "canDeactivateClients"
  >,
  currentIsActive: boolean
): boolean {
  return capabilities.canEditClients || canToggleClientActiveStatus(capabilities, currentIsActive)
}
