import fs from "fs"
import { describe, it, expect } from "vitest"
import {
  calculatePlanCombination,
  canEntityHavePlan,
  diffPlanPackages,
  getEntityRoutePlanBlock,
  hasAssignedEntityPlan,
  isEntityPermissionEnabledInPlan,
  isModuleEnabledInPlan,
  validateEntityForPlanAssignment,
  PLAN_COMBINATION_LABELS,
} from "../domain/plan.rules"

describe("Módulo de Planes por Entidad (SiteCorp)", () => {
  describe("Combinaciones de planes permitidas (§5)", () => {
    it("Combinación 1: Básico", () => {
      expect(calculatePlanCombination(false, false)).toBe("BASIC")
      expect(PLAN_COMBINATION_LABELS.BASIC).toBe("Básico")
    })

    it("Combinación 2: Básico + Prenómina", () => {
      expect(calculatePlanCombination(true, false)).toBe("BASIC_PRENOMINA")
      expect(PLAN_COMBINATION_LABELS.BASIC_PRENOMINA).toBe("Básico + Prenómina")
    })

    it("Combinación 3: Básico + Capacitación y SST", () => {
      expect(calculatePlanCombination(false, true)).toBe("BASIC_TRAINING_SST")
      expect(PLAN_COMBINATION_LABELS.BASIC_TRAINING_SST).toBe("Básico + Capacitación y SST")
    })

    it("Combinación 4: Básico + Prenómina + Capacitación y SST", () => {
      expect(calculatePlanCombination(true, true)).toBe("BASIC_FULL")
      expect(PLAN_COMBINATION_LABELS.BASIC_FULL).toBe("Básico + Prenómina + Capacitación y SST")
    })
  })

  describe("Requisitos obligatorios y validación de Cuenta SiteCorp (§3)", () => {
    it("Permite plan si la entidad existe y es cuenta SiteCorp", () => {
      const entity = { id: "ent-1", is_sitecorp_account: true }
      expect(canEntityHavePlan(entity)).toBe(true)
      const res = validateEntityForPlanAssignment(entity)
      expect(res.valid).toBe(true)
      expect(res.error).toBeUndefined()
    })

    it("Rechaza si la entidad existe pero no es cuenta SiteCorp", () => {
      const entity = { id: "ent-2", is_sitecorp_account: false }
      expect(canEntityHavePlan(entity)).toBe(false)
      const res = validateEntityForPlanAssignment(entity)
      expect(res.valid).toBe(false)
      expect(res.error).toBe(
        "Error: esta entidad no está registrada como cuenta SiteCorp. No es posible asignarle un plan."
      )
    })

    it("Rechaza si la entidad no existe", () => {
      expect(canEntityHavePlan(null)).toBe(false)
      const res = validateEntityForPlanAssignment(null)
      expect(res.valid).toBe(false)
      expect(res.error).toBe(
        "Error: la entidad seleccionada no existe. Debes crearla antes de asignarle un plan."
      )
    })
  })

  describe("Cálculo de transiciones de plan e historial (§10)", () => {
    it("Detecta alta inicial como CREACION", () => {
      const diff = diffPlanPackages(null, { prenomina: true, trainingSst: false })
      expect(diff.isChanged).toBe(true)
      expect(diff.operationType).toBe("CREACION")
      expect(diff.addedPackages).toContain("Prenómina")
      expect(diff.removedPackages).toHaveLength(0)
    })

    it("Detecta AMPLIACION al incorporar un paquete opcional", () => {
      const previous = { prenomina: false, trainingSst: false }
      const next = { prenomina: true, trainingSst: false }
      const diff = diffPlanPackages(previous, next)
      expect(diff.isChanged).toBe(true)
      expect(diff.operationType).toBe("AMPLIACION")
      expect(diff.addedPackages).toEqual(["Prenómina"])
      expect(diff.removedPackages).toHaveLength(0)
    })

    it("Detecta REDUCCION al retirar un paquete opcional", () => {
      const previous = { prenomina: true, trainingSst: true }
      const next = { prenomina: false, trainingSst: true }
      const diff = diffPlanPackages(previous, next)
      expect(diff.isChanged).toBe(true)
      expect(diff.operationType).toBe("REDUCCION")
      expect(diff.removedPackages).toEqual(["Prenómina"])
      expect(diff.addedPackages).toHaveLength(0)
    })

    it("No genera cambios ni historial si la configuración es idéntica (§10.4)", () => {
      const state = { prenomina: true, trainingSst: true }
      const diff = diffPlanPackages(state, state)
      expect(diff.isChanged).toBe(false)
      expect(diff.addedPackages).toHaveLength(0)
      expect(diff.removedPackages).toHaveLength(0)
    })
  })

  describe("Visibilidad de módulos según plan (§7)", () => {
    it("Entidad SIN plan asignado no habilita ningún módulo ni permiso y bloquea el ingreso", () => {
      expect(hasAssignedEntityPlan(null)).toBe(false)
      expect(hasAssignedEntityPlan(undefined)).toBe(false)

      expect(isModuleEnabledInPlan("summary", null)).toBe(false)
      expect(isModuleEnabledInPlan("workers", null)).toBe(false)
      expect(isModuleEnabledInPlan("settings", null)).toBe(false)
      expect(isModuleEnabledInPlan("prenomina", null)).toBe(false)
      expect(isModuleEnabledInPlan("training", null)).toBe(false)
      expect(isModuleEnabledInPlan("sst", null)).toBe(false)

      expect(isEntityPermissionEnabledInPlan("workers.view", null)).toBe(false)
      expect(isEntityPermissionEnabledInPlan("prenomina.view", null)).toBe(false)
      expect(isEntityPermissionEnabledInPlan("training.manage", null)).toBe(false)

      expect(getEntityRoutePlanBlock("/home", null)).toEqual({ kind: "missing_plan" })
      expect(getEntityRoutePlanBlock("/workers", null)).toEqual({ kind: "missing_plan" })
      expect(getEntityRoutePlanBlock("/payroll-preparation", null)).toEqual({
        kind: "missing_plan",
      })
    })

    it("Entidad con plan Básico solo accede a módulos básicos", () => {
      const basicPlan = { packagePrenomina: false, packageTrainingSst: false }
      expect(hasAssignedEntityPlan(basicPlan)).toBe(true)

      // Básico siempre permitido
      expect(isModuleEnabledInPlan("summary", basicPlan)).toBe(true)
      expect(isModuleEnabledInPlan("candidates", basicPlan)).toBe(true)
      expect(isModuleEnabledInPlan("workers", basicPlan)).toBe(true)
      expect(isModuleEnabledInPlan("hiring", basicPlan)).toBe(true)
      expect(isModuleEnabledInPlan("staffing", basicPlan)).toBe(true)
      expect(isModuleEnabledInPlan("vacations", basicPlan)).toBe(true)
      expect(isModuleEnabledInPlan("settings", basicPlan)).toBe(true)
      expect(isModuleEnabledInPlan("manual", basicPlan)).toBe(true)

      // Prenómina, Capacitación y SST bloqueados
      expect(isModuleEnabledInPlan("prenomina", basicPlan)).toBe(false)
      expect(isModuleEnabledInPlan("training", basicPlan)).toBe(false)
      expect(isModuleEnabledInPlan("sst", basicPlan)).toBe(false)

      expect(getEntityRoutePlanBlock("/home", basicPlan)).toBeNull()
      expect(getEntityRoutePlanBlock("/payroll-preparation", basicPlan)).toEqual({
        kind: "module_disabled",
        moduleName: "El módulo de Prenómina",
        packageName: "Prenómina",
      })
      expect(getEntityRoutePlanBlock("/training", basicPlan)).toEqual({
        kind: "module_disabled",
        moduleName: "El módulo de Capacitación",
        packageName: "Capacitación y SST",
      })
      expect(getEntityRoutePlanBlock("/sst", basicPlan)).toEqual({
        kind: "module_disabled",
        moduleName: "El módulo de Seguridad y Salud en el Trabajo (SST)",
        packageName: "Capacitación y SST",
      })
    })

    it("Entidad con Básico + Prenómina accede a prenómina pero no a Capacitación/SST", () => {
      const plan = { packagePrenomina: true, packageTrainingSst: false }
      expect(isModuleEnabledInPlan("prenomina", plan)).toBe(true)
      expect(isModuleEnabledInPlan("training", plan)).toBe(false)
      expect(isModuleEnabledInPlan("sst", plan)).toBe(false)
      expect(getEntityRoutePlanBlock("/payroll-preparation", plan)).toBeNull()
      expect(getEntityRoutePlanBlock("/sst", plan)?.kind).toBe("module_disabled")
    })

    it("Entidad con Básico + Capacitación y SST accede conjuntamente a ambos pero no a prenómina", () => {
      const plan = { packagePrenomina: false, packageTrainingSst: true }
      expect(isModuleEnabledInPlan("training", plan)).toBe(true)
      expect(isModuleEnabledInPlan("sst", plan)).toBe(true)
      expect(isModuleEnabledInPlan("prenomina", plan)).toBe(false)
      expect(getEntityRoutePlanBlock("/training", plan)).toBeNull()
      expect(getEntityRoutePlanBlock("/sst", plan)).toBeNull()
      expect(getEntityRoutePlanBlock("/payroll-preparation", plan)?.kind).toBe("module_disabled")
    })

    it("Entidad con los 3 paquetes accede a todos los módulos", () => {
      const fullPlan = { packagePrenomina: true, packageTrainingSst: true }
      expect(isModuleEnabledInPlan("summary", fullPlan)).toBe(true)
      expect(isModuleEnabledInPlan("prenomina", fullPlan)).toBe(true)
      expect(isModuleEnabledInPlan("training", fullPlan)).toBe(true)
      expect(isModuleEnabledInPlan("sst", fullPlan)).toBe(true)
      expect(getEntityRoutePlanBlock("/payroll-preparation", fullPlan)).toBeNull()
      expect(getEntityRoutePlanBlock("/training", fullPlan)).toBeNull()
      expect(getEntityRoutePlanBlock("/sst", fullPlan)).toBeNull()
    })
  })

  describe("Bloqueo de Gestionar y botón destacado Plan en entidades SiteCorp sin plan inicial", () => {
    it("Organizations.tsx deshabilita Gestionar y muestra botón destacado Plan hasta que exista plan configurado", () => {
      const source = fs.readFileSync(
        "src/modules/access-control/presentation/pages/Organizations.tsx",
        "utf8"
      )
      expect(source).toContain("loadEntityPlansMap")
      expect(source).toContain("SITECORP_PLAN_CHANGED_EVENT")
      expect(source).toContain("bg-sitecorp-secondary-orange text-white")
      expect(source).toContain("navigate(`/admin/plans?entityId=${entity.id}`)")
      expect(source).toContain("disabled={!plansLoaded || !plansByEntityId[entity.id]}")
    })

    it("OrganizationDetail.tsx deshabilita Gestionar módulos internos y muestra botón Plan hasta configurar plan", () => {
      const source = fs.readFileSync(
        "src/modules/organization-structure/presentation/pages/OrganizationDetail.tsx",
        "utf8"
      )
      expect(source).toContain("useEntityPlan")
      expect(source).toContain("bg-sitecorp-secondary-orange text-white")
      expect(source).toContain("navigate(`/admin/plans?entityId=${entity.id}`)")
      expect(source).toContain("disabled={entityPlanLoading || !entityPlan}")
    })

    it("EntityRouteWrapper bloquea el acceso a rutas de entidad cuando el plan inicial no ha sido configurado", () => {
      const source = fs.readFileSync(
        "src/modules/access-control/presentation/components/entity-route-wrapper.tsx",
        "utf8"
      )
      expect(source).toContain("getEntityRoutePlanBlock(location.pathname, entityPlan)")
      expect(source).toContain('planRestriction.kind === "missing_plan"')
      expect(source).toContain("Plan inicial pendiente de configuración")
    })
  })
})
