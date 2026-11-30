import type {
  PlanCombination,
  PlanOperationType,
  PlanPackageStatus,
} from "./entities"

export const PLAN_COMBINATION_LABELS: Record<PlanCombination, string> = {
  BASIC: "Básico",
  BASIC_PRENOMINA: "Básico + Prenómina",
  BASIC_TRAINING_SST: "Básico + Capacitación y SST",
  BASIC_FULL: "Básico + Prenómina + Capacitación y SST",
}

export const PLAN_COMBINATION_BADGE_VARIANTS: Record<
  PlanCombination,
  "default" | "secondary" | "outline" | "success"
> = {
  BASIC: "outline",
  BASIC_PRENOMINA: "secondary",
  BASIC_TRAINING_SST: "secondary",
  BASIC_FULL: "success",
}

/**
 * Calcula de manera determinista la combinación permitida según los paquetes seleccionados.
 * El paquete Básico siempre es obligatorio e inmutable.
 */
export function calculatePlanCombination(
  prenomina: boolean,
  trainingSst: boolean
): PlanCombination {
  if (prenomina && trainingSst) {
    return "BASIC_FULL"
  }
  if (prenomina) {
    return "BASIC_PRENOMINA"
  }
  if (trainingSst) {
    return "BASIC_TRAINING_SST"
  }
  return "BASIC"
}

/**
 * Valida si una entidad es apta para recibir un plan en SiteCorp.
 * Requisito §3: Debe existir y estar identificada con is_sitecorp_account === true.
 */
export function canEntityHavePlan(
  entity: { is_sitecorp_account?: boolean | null } | null | undefined
): boolean {
  return entity?.is_sitecorp_account === true
}

/**
 * Valida y genera los mensajes de error normativos según el estado de la entidad (§3.3).
 */
export function validateEntityForPlanAssignment(
  entity: { id?: string; is_sitecorp_account?: boolean | null } | null | undefined
): { valid: boolean; error?: string } {
  if (!entity || !entity.id) {
    return {
      valid: false,
      error: "Error: la entidad seleccionada no existe. Debes crearla antes de asignarle un plan.",
    }
  }
  if (entity.is_sitecorp_account !== true) {
    return {
      valid: false,
      error:
        "Error: esta entidad no está registrada como cuenta SiteCorp. No es posible asignarle un plan.",
    }
  }
  return { valid: true }
}

/**
 * Determina qué paquetes se agregan, se retiran y el tipo de operación ante un cambio.
 */
export function diffPlanPackages(
  previous: { prenomina: boolean; trainingSst: boolean } | null,
  next: { prenomina: boolean; trainingSst: boolean }
): {
  isChanged: boolean
  operationType: PlanOperationType
  addedPackages: string[]
  removedPackages: string[]
} {
  if (!previous) {
    const added: string[] = []
    if (next.prenomina) added.push("Prenómina")
    if (next.trainingSst) added.push("Capacitación y SST")
    return {
      isChanged: true,
      operationType: "CREACION",
      addedPackages: added,
      removedPackages: [],
    }
  }

  const isChanged =
    previous.prenomina !== next.prenomina || previous.trainingSst !== next.trainingSst

  if (!isChanged) {
    return {
      isChanged: false,
      operationType: "AMPLIACION",
      addedPackages: [],
      removedPackages: [],
    }
  }

  const added: string[] = []
  const removed: string[] = []

  if (!previous.prenomina && next.prenomina) added.push("Prenómina")
  if (previous.prenomina && !next.prenomina) removed.push("Prenómina")

  if (!previous.trainingSst && next.trainingSst) added.push("Capacitación y SST")
  if (previous.trainingSst && !next.trainingSst) removed.push("Capacitación y SST")

  let operationType: PlanOperationType = "AMPLIACION"
  if (removed.length > 0 && added.length === 0) {
    operationType = "REDUCCION"
  } else if (added.length > 0 && removed.length === 0) {
    operationType = "AMPLIACION"
  } else {
    operationType = "AMPLIACION"
  }

  return {
    isChanged,
    operationType,
    addedPackages: added,
    removedPackages: removed,
  }
}

/**
 * Mapeo de módulos internos por paquete comercial (§4).
 */
export const PACKAGE_MODULE_MAP = {
  basic: [
    "summary",
    "candidates",
    "workers",
    "reentries",
    "hiring",
    "staffing",
    "vacations",
    "medical-certificates",
    "contract-alerts",
    "pending-documents",
    "settings",
    "manual",
  ],
  prenomina: ["prenomina"],
  training_sst: ["training", "sst"],
} as const

export type PlanPackageFlags = {
  packageBasic?: boolean
  packagePrenomina: boolean
  packageTrainingSst: boolean
}

/**
 * Determina si una entidad ya tiene un plan asignado explícitamente.
 * Sin plan asignado no se puede ingresar a gestionar la entidad ni habilitar módulos.
 */
export function hasAssignedEntityPlan(
  plan: PlanPackageFlags | null | undefined
): plan is PlanPackageFlags {
  return Boolean(plan)
}

/**
 * Evalúa si una clave de módulo de entidad está habilitada en base al plan activo.
 * Regla estricta: si la entidad aún no tiene plan asignado (`null`), ningún módulo está habilitado.
 */
export function isModuleEnabledInPlan(
  moduleKey: string,
  plan: PlanPackageFlags | null | undefined
): boolean {
  if (!plan) {
    return false
  }

  if ((PACKAGE_MODULE_MAP.basic as readonly string[]).includes(moduleKey)) {
    return plan.packageBasic !== false
  }

  if ((PACKAGE_MODULE_MAP.prenomina as readonly string[]).includes(moduleKey)) {
    return plan.packagePrenomina === true
  }

  if ((PACKAGE_MODULE_MAP.training_sst as readonly string[]).includes(moduleKey)) {
    return plan.packageTrainingSst === true
  }

  return false
}

/**
 * Evalúa si un código de permiso interno de entidad está habilitado según el plan activo.
 * Regla estricta: sin plan asignado no se habilita ningún permiso interno; con plan asignado,
 * Prenómina y Capacitación/SST solo están disponibles cuando su paquete está activo.
 */
export function isEntityPermissionEnabledInPlan(
  permissionCode: string,
  plan: PlanPackageFlags | null | undefined
): boolean {
  if (!plan) {
    return false
  }

  if (permissionCode === "prenomina.view" || permissionCode === "prenomina.manage") {
    return isModuleEnabledInPlan("prenomina", plan)
  }

  if (permissionCode === "training.view" || permissionCode === "training.manage") {
    return isModuleEnabledInPlan("training", plan)
  }

  if (permissionCode === "sst.view" || permissionCode === "sst.manage") {
    return isModuleEnabledInPlan("sst", plan)
  }

  return plan.packageBasic !== false
}

export type EntityRoutePlanBlock =
  | { kind: "missing_plan" }
  | { kind: "module_disabled"; moduleName: string; packageName: string }

/**
 * Evalúa si una ruta interna de entidad debe bloquearse por ausencia de plan
 * o por pertenecer a un paquete no contratado en el plan activo.
 */
export function getEntityRoutePlanBlock(
  pathname: string,
  plan: PlanPackageFlags | null | undefined
): EntityRoutePlanBlock | null {
  if (!plan) {
    return { kind: "missing_plan" }
  }

  if (pathname.includes("/payroll-preparation") && plan.packagePrenomina !== true) {
    return {
      kind: "module_disabled",
      moduleName: "El módulo de Prenómina",
      packageName: "Prenómina",
    }
  }

  if (
    (pathname.includes("/training") || pathname.includes("/sst")) &&
    plan.packageTrainingSst !== true
  ) {
    return {
      kind: "module_disabled",
      moduleName: pathname.includes("/sst")
        ? "El módulo de Seguridad y Salud en el Trabajo (SST)"
        : "El módulo de Capacitación",
      packageName: "Capacitación y SST",
    }
  }

  return null
}

/**
 * Evalúa si un código de permiso interno de entidad está habilitado según el plan activo.
 * Garantiza que módulos opcionales (Prenómina, Capacitación y SST) nunca aparezcan ni se
 * puedan asignar cuando el cliente no los tiene contratados.
 */
export function isEntityPermissionEnabledInPlan(
  permissionCode: string,
  plan: { packagePrenomina: boolean; packageTrainingSst: boolean } | null | undefined
): boolean {
  if (!plan) {
    return true
  }

  if (permissionCode === "prenomina.view" || permissionCode === "prenomina.manage") {
    return isModuleEnabledInPlan("prenomina", plan)
  }

  if (permissionCode === "training.view" || permissionCode === "training.manage") {
    return isModuleEnabledInPlan("training", plan)
  }

  if (permissionCode === "sst.view" || permissionCode === "sst.manage") {
    return isModuleEnabledInPlan("sst", plan)
  }

  return true
}
