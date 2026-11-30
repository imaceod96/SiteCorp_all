import { describe, expect, it } from "vitest"
import {
  ALL_PLATFORM_PERMISSION_CODES,
  canOpenEditClientModal,
  canToggleClientActiveStatus,
  resolvePlatformCapabilities,
} from "../domain/platform-access.rules"

describe("platform-access.rules", () => {
  it("grants every platform capability to SuperAdmin even with an empty permission set", () => {
    const caps = resolvePlatformCapabilities(true, new Set())

    expect(caps.canViewClients).toBe(true)
    expect(caps.canCreateClients).toBe(true)
    expect(caps.canEditClients).toBe(true)
    expect(caps.canActivateClients).toBe(true)
    expect(caps.canDeactivateClients).toBe(true)
    expect(caps.canDeleteClients).toBe(true)
    expect(caps.canEnterClients).toBe(true)
    expect(caps.canViewOrganizations).toBe(true)
    expect(caps.canManageOrganizations).toBe(true)
    expect(caps.canDeleteOrganizations).toBe(true)
    expect(caps.canEnterEntityWorkspace).toBe(true)
    expect(caps.canViewCandidatesPool).toBe(true)
    expect(caps.canManageCandidatesPool).toBe(true)
    expect(caps.canViewDocuments).toBe(true)
    expect(caps.canManageDocuments).toBe(true)
    expect(caps.canViewHistory).toBe(true)
    expect(caps.canViewPlans).toBe(true)
    expect(caps.canManagePlans).toBe(true)
    expect(caps.canViewUsers).toBe(true)
    expect(caps.canManageUsers).toBe(true)
    expect(caps.canInviteUsers).toBe(true)
    expect(caps.canViewRoles).toBe(true)
    expect(caps.canManageRoles).toBe(true)
    expect(caps.canViewGlobalSalary).toBe(true)
    expect(caps.canManageGlobalSalary).toBe(true)
    expect(caps.canViewPlatformSettings).toBe(true)
    expect(caps.canManagePlatformSettings).toBe(true)
    expect(caps.canViewCrossTenantReports).toBe(true)
  })

  it("denies every capability when a non-SuperAdmin has no permissions", () => {
    const caps = resolvePlatformCapabilities(false, new Set())

    for (const value of Object.values(caps)) {
      expect(value).toBe(false)
    }
  })

  it("matches the exact 22-permission custom test role ('Para Pruebas') boundaries", () => {
    const testRoleCodes = new Set<string>([
      "tenants.view",
      "tenants.create",
      "tenants.edit",
      "tenants.activate",
      "tenants.enter",
      "organizations.view_all",
      "organizations.manage_all",
      "reports.cross_tenant",
      "platform_settings.view",
      "platform_settings.manage",
      "salary.view",
      "salary.manage",
      "entity_plans.view",
      "entity_plans.manage",
      "platform_documents.view",
      "platform_documents.manage",
      "platform_candidates.view",
      "platform_candidates.manage",
      "entity_settings.view",
      "entity_settings.manage",
      "entity_modules.view",
      "entity_modules.manage",
    ])

    const caps = resolvePlatformCapabilities(false, testRoleCodes)

    // Allowed capabilities
    expect(caps.canViewClients).toBe(true)
    expect(caps.canCreateClients).toBe(true)
    expect(caps.canEditClients).toBe(true)
    expect(caps.canActivateClients).toBe(true)
    expect(caps.canEnterClients).toBe(true)
    expect(caps.canViewOrganizations).toBe(true)
    expect(caps.canManageOrganizations).toBe(true)
    expect(caps.canEnterEntityWorkspace).toBe(true)
    expect(caps.canViewEntityUsers).toBe(true)
    expect(caps.canViewCandidatesPool).toBe(true)
    expect(caps.canManageCandidatesPool).toBe(true)
    expect(caps.canViewDocuments).toBe(true)
    expect(caps.canManageDocuments).toBe(true)
    expect(caps.canViewPlans).toBe(true)
    expect(caps.canManagePlans).toBe(true)
    expect(caps.canViewGlobalSalary).toBe(true)
    expect(caps.canManageGlobalSalary).toBe(true)
    expect(caps.canViewPlatformSettings).toBe(true)
    expect(caps.canManagePlatformSettings).toBe(true)
    expect(caps.canViewCrossTenantReports).toBe(true)

    // Strictly denied capabilities (not granted to this role)
    expect(caps.canDeactivateClients).toBe(false)
    expect(caps.canDeleteClients).toBe(false)
    expect(caps.canDeleteOrganizations).toBe(false)
    expect(caps.canViewHistory).toBe(false)
    expect(caps.canViewUsers).toBe(false)
    expect(caps.canManageUsers).toBe(false)
    expect(caps.canInviteUsers).toBe(false)
    expect(caps.canViewRoles).toBe(false)
    expect(caps.canManageRoles).toBe(false)

    // Active client cannot be deactivated, inactive client can be activated
    expect(canToggleClientActiveStatus(caps, true)).toBe(false)
    expect(canToggleClientActiveStatus(caps, false)).toBe(true)
    // Edit modal is still openable for both because tenants.edit is granted
    expect(canOpenEditClientModal(caps, true)).toBe(true)
    expect(canOpenEditClientModal(caps, false)).toBe(true)
  })

  it("separates read-only view permissions from manage permissions", () => {
    const viewOnly = resolvePlatformCapabilities(
      false,
      new Set([
        "tenants.view",
        "organizations.view_all",
        "platform_documents.view",
        "platform_candidates.view",
        "entity_plans.view",
        "salary.view",
        "users.view_all",
        "platform_roles.view",
        "platform_audit.view",
      ])
    )

    expect(viewOnly.canViewClients).toBe(true)
    expect(viewOnly.canCreateClients).toBe(false)
    expect(viewOnly.canEditClients).toBe(false)
    expect(viewOnly.canActivateClients).toBe(false)
    expect(viewOnly.canDeactivateClients).toBe(false)
    expect(viewOnly.canDeleteClients).toBe(false)
    expect(viewOnly.canManageOrganizations).toBe(false)
    expect(viewOnly.canDeleteOrganizations).toBe(false)
    expect(viewOnly.canViewDocuments).toBe(true)
    expect(viewOnly.canManageDocuments).toBe(false)
    expect(viewOnly.canViewCandidatesPool).toBe(true)
    expect(viewOnly.canManageCandidatesPool).toBe(false)
    expect(viewOnly.canViewPlans).toBe(true)
    expect(viewOnly.canManagePlans).toBe(false)
    expect(viewOnly.canViewGlobalSalary).toBe(true)
    expect(viewOnly.canManageGlobalSalary).toBe(false)
    expect(viewOnly.canViewUsers).toBe(true)
    expect(viewOnly.canManageUsers).toBe(false)
    expect(viewOnly.canViewRoles).toBe(true)
    expect(viewOnly.canManageRoles).toBe(false)
    expect(viewOnly.canViewHistory).toBe(true)
    expect(canOpenEditClientModal(viewOnly, true)).toBe(false)
    expect(canOpenEditClientModal(viewOnly, false)).toBe(false)
  })

  it("allows opening edit modal solely to activate/deactivate when only lifecycle permission is granted", () => {
    const activateOnly = resolvePlatformCapabilities(false, new Set(["tenants.activate"]))
    expect(canOpenEditClientModal(activateOnly, false)).toBe(true)
    expect(canOpenEditClientModal(activateOnly, true)).toBe(false)

    const deactivateOnly = resolvePlatformCapabilities(false, new Set(["tenants.deactivate"]))
    expect(canOpenEditClientModal(deactivateOnly, true)).toBe(true)
    expect(canOpenEditClientModal(deactivateOnly, false)).toBe(false)
  })

  it("includes all 31 official platform permission codes in the catalog constant", () => {
    expect(ALL_PLATFORM_PERMISSION_CODES.length).toBe(31)
    expect(new Set(ALL_PLATFORM_PERMISSION_CODES).size).toBe(31)
  })
})
