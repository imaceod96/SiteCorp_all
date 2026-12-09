import type {
  AuditEvent,
  AuditHistoryFilters,
  AuditHistoryPage,
  AuditOperationCategory,
  AuditResult,
  AuditScope,
} from "./entities"

/**
 * Historial — Reglas puras (dominio).
 *
 * Normalización de filtros, clasificación exacta de módulo y acción (creó, modificó,
 * eliminó, etc.), etiquetas legibles y formatos. Nada de esto consulta Supabase.
 */

/** Tamaño de página del Historial (paginación de servidor). */
export const AUDIT_PAGE_SIZE = 20

/**
 * Módulos auditables. Es la lista CANÓNICA que comparten la interfaz de filtros y la
 * instrumentación del servidor: un evento sólo puede pertenecer a uno de ellos.
 */
export const AUDIT_MODULES = [
  "users",
  "roles",
  "entities",
  "entity_settings",
  "candidates",
  "workers",
  "contracts",
  "positions",
  "salary",
  "pluriempleo",
  "documents",
  "payroll",
  "vacations",
  "medical_certificates",
  "sst",
  "training",
  "system",
] as const

export type AuditModule = (typeof AUDIT_MODULES)[number]

export const AUDIT_MODULE_LABELS: Record<AuditModule, string> = {
  users: "Usuarios",
  roles: "Roles y permisos",
  entities: "Entidades",
  entity_settings: "Configuración de empresa",
  candidates: "Candidatos",
  workers: "Trabajadores",
  contracts: "Contratación y contratos",
  positions: "Plantilla y puestos",
  salary: "Salario",
  pluriempleo: "Pluriempleo",
  documents: "Documentos y plantillas",
  payroll: "Prenómina y movimientos",
  vacations: "Vacaciones",
  medical_certificates: "Certificados médicos",
  sst: "Seguridad y Salud (SST)",
  training: "Capacitación",
  system: "Sistema",
}

export const AUDIT_OPERATION_CATEGORIES: readonly AuditOperationCategory[] = [
  "create",
  "update",
  "delete",
  "movement",
  "status",
  "document",
  "import",
  "read",
  "other",
] as const

export const AUDIT_OPERATION_LABELS: Record<AuditOperationCategory, string> = {
  create: "Creación",
  update: "Modificación",
  delete: "Eliminación",
  movement: "Movimiento laboral",
  status: "Cambio de estado",
  document: "Documento / plantilla",
  import: "Importación / carga",
  read: "Consulta",
  other: "Otra operación",
}

export const AUDIT_SCOPE_LABELS: Record<AuditScope, string> = {
  SITECORP: "SiteCorp global",
  ENTITY: "Entidad",
}

export const AUDIT_RESULT_LABELS: Record<AuditResult, string> = {
  SUCCESS: "Correcto",
  FAILURE: "Fallido",
  DENIED: "Denegado",
}

const VALID_AUDIT_MODULE_SET = new Set<string>(AUDIT_MODULES)

/** Diccionario legible de tipos de registro/tablas para etiquetas de acción y detalle. */
export const AUDIT_ENTITY_TYPE_LABELS: Record<string, string> = {
  organization_entities: "entidad",
  organization_entity: "entidad",
  company_clients: "cliente empresarial",
  company_client: "cliente empresarial",
  tenants: "cliente empresarial",
  tenant: "cliente empresarial",
  entity_plans: "plan de entidad",
  entity_plan: "plan de entidad",
  entity_plan_history: "historial de plan de entidad",
  organization_areas: "área organizativa",
  organization_area: "área organizativa",
  organization_jobs: "cargo",
  organization_job: "cargo",
  organization_job_cla_night_segments: "horario nocturno CLA",
  organization_job_cla_night_segment: "horario nocturno CLA",
  organization_job_preparation_levels: "nivel de preparación del cargo",
  organization_job_preparation_level: "nivel de preparación del cargo",
  organization_positions: "puesto de plantilla",
  organization_position: "puesto de plantilla",
  position_schedule_segments: "horario de puesto",
  position_schedule_segment: "horario de puesto",
  position_work_contents: "perfil de funciones",
  position_work_content: "perfil de funciones",
  worker_position_assignments: "asignación de puesto",
  worker_position_assignment: "asignación de puesto",
  candidates: "candidato",
  candidate: "candidato",
  candidate_documents: "documento de candidato",
  candidate_document: "documento de candidato",
  candidate_additional_info: "información adicional de candidato",
  candidate_academic_formations: "formación académica de candidato",
  candidate_academic_formation: "formación académica de candidato",
  candidate_work_experiences: "experiencia laboral de candidato",
  candidate_work_experience: "experiencia laboral de candidato",
  candidate_notes: "nota de candidato",
  candidate_note: "nota de candidato",
  candidate_driving_license_categories: "licencia de conducción de candidato",
  workers: "trabajador",
  worker: "trabajador",
  worker_employment_movements: "movimiento laboral",
  worker_employment_movement: "movimiento laboral",
  worker_employment_periods: "período laboral",
  worker_employment_period: "período laboral",
  worker_driving_license_categories: "licencia de conducción de trabajador",
  worker_salary_history: "historial salarial de trabajador",
  worker_separation_reasons: "causal de baja",
  worker_separation_reason: "causal de baja",
  worker_migration: "carga inicial de trabajadores",
  employment_contracts: "contrato de trabajo",
  employment_contract: "contrato de trabajo",
  employment_contract_compensation_components: "concepto salarial de contrato",
  contract_addendums: "suplemento de contrato",
  contract_addendum: "suplemento de contrato",
  entity_contract_data: "datos contractuales",
  entity_representatives: "representante legal",
  entity_representative: "representante legal",
  organization_representative_positions: "cargo de representante",
  organization_representative_position: "cargo de representante",
  organization_representative_assignments: "asignación de representante",
  organization_representative_assignment: "asignación de representante",
  entity_annual_holidays: "feriado anual",
  entity_annual_holiday: "feriado anual",
  salary_scales: "escala salarial",
  salary_scale: "escala salarial",
  salary_groups: "grupo salarial",
  salary_group: "grupo salarial",
  salary_group_values: "importe de grupo salarial",
  salary_group_value: "importe de grupo salarial",
  tenure_salary_scales: "escala de antigüedad",
  tenure_salary_scale: "escala de antigüedad",
  tenure_payment_scales: "escala de antigüedad",
  tenure_payment_scale: "escala de antigüedad",
  entity_academic_payment_configs: "pago por categoría académica",
  entity_academic_payment_config: "pago por categoría académica",
  worker_vacations: "vacaciones",
  worker_vacation: "vacaciones",
  worker_vacation_movements: "movimiento de vacaciones",
  worker_vacation_movement: "movimiento de vacaciones",
  worker_medical_certificates: "certificado médico",
  worker_medical_certificate: "certificado médico",
  worker_payroll_movements: "movimiento de nómina",
  worker_payroll_movement: "movimiento de nómina",
  prenomina: "prenómina",
  prenomina_periods: "período de prenómina",
  prenomina_period: "período de prenómina",
  prenomina_entries: "registro de prenómina",
  prenomina_entry: "registro de prenómina",
  prenomina_worker_entries: "registro de prenómina",
  prenomina_worker_entry: "registro de prenómina",
  prenomina_holiday_entries: "feriado en prenómina",
  prenomina_holiday_entry: "feriado en prenómina",
  prenomina_night_entries: "nocturnidad en prenómina",
  prenomina_night_entry: "nocturnidad en prenómina",
  worker_resolutions: "resolución laboral",
  worker_resolution: "resolución laboral",
  worker_documents: "documento de expediente",
  worker_document: "documento de expediente",
  documents: "documento",
  document: "documento",
  document_batches: "lote de documentos",
  document_batch: "lote de documentos",
  document_batch_items: "elemento de lote documental",
  document_templates: "plantilla documental",
  document_template: "plantilla documental",
  document_template_versions: "versión de plantilla",
  document_template_version: "versión de plantilla",
  governing_documents: "documento rector",
  governing_document: "documento rector",
  platform_documents: "documento global",
  platform_document: "documento global",
  platform_document_folders: "carpeta de documentos globales",
  platform_document_folder: "carpeta de documentos globales",
  profiles: "perfil de usuario",
  profile: "perfil de usuario",
  user_account: "cuenta de usuario",
  platform_user: "usuario de plataforma",
  platform_roles: "rol de plataforma",
  platform_role: "rol de plataforma",
  platform_user_roles: "asignación de rol de plataforma",
  platform_user_role: "asignación de rol de plataforma",
  platform_role_permissions: "permiso de rol de plataforma",
  tenant_roles: "rol de organización",
  company_client_roles: "rol de cliente",
  entity_roles: "rol de entidad",
  entity_role: "rol de entidad",
  role: "rol y permisos",
  entity_user_access: "acceso de usuario a entidad",
  company_client_memberships: "membresía de usuario",
  tenant_memberships: "membresía de usuario",
  company_client_invitations: "invitación de usuario",
  tenant_invitations: "invitación de usuario",
  // SST
  sst_epp_catalog: "artículo de catálogo EPP",
  sst_job_epp_requirements: "requisito de EPP por cargo",
  sst_job_epp_requirement: "requisito de EPP por cargo",
  sst_worker_epp_deliveries: "entrega de EPP",
  sst_worker_epp_deliverie: "entrega de EPP",
  sst_worker_epp_delivery: "entrega de EPP",
  sst_risk_assessments: "evaluación de riesgo SST",
  sst_risk_assessment: "evaluación de riesgo SST",
  sst_inspections: "inspección SST",
  sst_inspection: "inspección SST",
  sst_inspection_findings: "hallazgo de inspección SST",
  sst_inspection_finding: "hallazgo de inspección SST",
  sst_preventive_actions: "acción preventiva SST",
  sst_preventive_action: "acción preventiva SST",
  sst_emergency_plans: "plan de emergencia SST",
  sst_emergency_plan: "plan de emergencia SST",
  sst_accidents_incidents: "accidente o incidente SST",
  sst_accidents_incident: "accidente o incidente SST",
  sst_committee_records: "acta de comité SST",
  sst_committee_record: "acta de comité SST",
  sst_safe_work_procedures: "procedimiento de trabajo seguro",
  sst_safe_work_procedure: "procedimiento de trabajo seguro",
  sst_worker_health_aptitude: "chequeo médico / aptitud SST",
  sst_onboarding_notifications: "notificación de inducción SST",
  sst_onboarding_notification: "notificación de inducción SST",
  sst_job_folders: "carpeta SST de cargo",
  sst_job_folder: "carpeta SST de cargo",
  sst_training_sessions: "sesión de capacitación SST",
  sst_training_session: "sesión de capacitación SST",
  sst_training_topics: "tema de capacitación SST",
  sst_training_topic: "tema de capacitación SST",
  sst_topic_documents: "documento de tema SST",
  sst_topic_document: "documento de tema SST",
  sst_worker_training_records: "registro de capacitación SST",
  sst_worker_training_record: "registro de capacitación SST",
  // Capacitación
  training_folders: "carpeta de capacitación",
  training_folder: "carpeta de capacitación",
  training_sessions: "sesión de capacitación",
  training_session: "sesión de capacitación",
  training_topics: "tema de capacitación",
  training_topic: "tema de capacitación",
  training_topic_documents: "documento de capacitación",
  training_topic_document: "documento de capacitación",
  training_initial_notifications: "notificación de capacitación inicial",
  training_initial_notification: "notificación de capacitación inicial",
  worker_training_records: "registro de capacitación",
  worker_training_record: "registro de capacitación",
  operation: "operación del sistema",
}

/** Mapa exacto de acción/RPC/tabla → módulo canónico (corrige eventos históricos en "system" u otros). */
const ACTION_OR_ENTITY_TO_MODULE: Record<string, AuditModule> = {
  // Entidades y planes
  save_entity_plan: "entities",
  entity_plan_updated: "entities",
  entity_plans: "entities",
  entity_plan_history: "entities",
  create_company_client: "entities",
  company_client_created: "entities",
  delete_workspace: "entities",
  workspace_deleted: "entities",
  delete_organization_entity: "entities",
  organization_entity_deleted: "entities",
  entity_created: "entities",
  entity_updated: "entities",
  organization_entities: "entities",
  organization_entity: "entities",
  company_clients: "entities",
  tenants: "entities",

  // Configuración de empresa
  entity_annual_holidays: "entity_settings",
  entity_annual_holiday_created: "entity_settings",
  entity_annual_holiday_updated: "entity_settings",
  entity_annual_holiday_deleted: "entity_settings",
  organization_areas: "entity_settings",
  organization_area: "entity_settings",
  area_created: "entity_settings",
  organization_area_created: "entity_settings",
  organization_area_updated: "entity_settings",
  organization_area_deleted: "entity_settings",
  entity_contract_data: "entity_settings",
  entity_contract_data_saved: "entity_settings",
  save_entity_contract_data: "entity_settings",
  entity_representatives: "entity_settings",
  organization_representative_positions: "entity_settings",
  organization_representative_assignments: "entity_settings",
  create_representative_position: "entity_settings",
  update_representative_position: "entity_settings",
  set_entity_representative: "entity_settings",

  // Plantilla y puestos
  organization_jobs: "positions",
  organization_job: "positions",
  organization_positions: "positions",
  organization_position: "positions",
  position_schedule_segments: "positions",
  position_work_contents: "positions",
  position_work_content_created: "positions",
  position_work_content_updated: "positions",
  position_work_content_deleted: "positions",
  set_worker_assignment_work_content: "positions",
  update_position_work_content: "positions",
  update_job_work_content: "positions",
  organization_job_preparation_levels: "positions",
  organization_job_preparation_level_created: "positions",
  organization_job_preparation_level_updated: "positions",
  organization_job_preparation_level_deleted: "positions",
  organization_job_cla_night_segments: "positions",
  organization_job_cla_night_segment_created: "positions",
  organization_job_cla_night_segment_deleted: "positions",
  worker_position_assignments: "positions",
  worker_position_assignment: "positions",
  worker_assigned_to_position: "positions",
  worker_position_changed: "positions",
  change_worker_position: "positions",
  link_worker_to_position: "positions",
  save_position_with_schedule: "positions",
  entity_positions_anexo14: "positions",

  // Candidatos
  candidates: "candidates",
  candidate: "candidates",
  candidate_documents: "candidates",
  candidate_document_created: "candidates",
  candidate_document_deleted: "candidates",
  candidate_additional_info: "candidates",
  candidate_additional_info_created: "candidates",
  candidate_additional_info_updated: "candidates",
  candidate_additional_info_deleted: "candidates",
  candidate_academic_formations: "candidates",
  candidate_work_experiences: "candidates",
  candidate_notes: "candidates",
  candidate_driving_license_categories: "candidates",
  save_candidate_driving_licenses: "candidates",

  // Trabajadores
  workers: "workers",
  worker: "workers",
  worker_employment_movements: "workers",
  worker_employment_movement: "workers",
  worker_employment_periods: "workers",
  worker_driving_license_categories: "workers",
  worker_separation_reasons: "workers",
  save_worker_driving_licenses: "workers",
  update_worker_employment_period_hire_number: "workers",
  update_worker_employment_period_separation_number: "workers",
  update_worker_employment_period_source_origin: "workers",
  apply_due_scheduled_separations: "workers",
  cancel_scheduled_worker_separation: "workers",
  register_worker_separation: "workers",
  reincorporate_worker: "workers",
  hire_candidate: "workers",
  create_worker_with_position: "workers",
  migration_create_single_worker: "workers",
  migration_import_rows: "workers",

  // Contratos
  employment_contracts: "contracts",
  employment_contract: "contracts",
  employment_contract_compensation_components: "contracts",
  contract_addendums: "contracts",
  contract_addendum: "contracts",
  worker_formalized_conditions: "contracts",
  change_worker_contract: "contracts",
  complete_worker_contract: "contracts",
  create_contract_addendum: "contracts",
  formalize_contract_addendum: "contracts",
  cancel_contract_addendum: "contracts",

  // Salario
  salary_scales: "salary",
  salary_scale: "salary",
  salary_groups: "salary",
  salary_group_values: "salary",
  tenure_salary_scales: "salary",
  tenure_payment_scales: "salary",
  tenure_payment_scale_created: "salary",
  tenure_payment_scale_updated: "salary",
  tenure_payment_scale_deleted: "salary",
  entity_academic_payment_configs: "salary",
  save_academic_category_payment: "salary",
  create_entity_empresarial_scale: "salary",
  apply_salary_group_value_change: "salary",
  finalize_salary_change_event: "salary",
  worker_salary_history: "salary",

  // Pluriempleo
  create_worker_pluriemploy: "pluriempleo",
  pluriempleo_created: "pluriempleo",
  movement_pluriempleo: "pluriempleo",

  // Documentos y plantillas
  documents: "documents",
  document_batches: "documents",
  document_batch_items: "documents",
  document_templates: "documents",
  document_template: "documents",
  document_template_versions: "documents",
  governing_documents: "documents",
  platform_documents: "documents",
  platform_document_folders: "documents",
  platform_document_folder_created: "documents",
  platform_document_folder_updated: "documents",
  platform_document_folder_deleted: "documents",
  worker_documents: "documents",
  worker_resolutions: "documents",
  worker_resolution: "documents",
  process_document_jobs: "documents",
  analyze_document_template: "documents",
  save_document_template_analysis: "documents",
  create_document_template: "documents",
  create_document_template_version: "documents",
  set_document_template_version_file: "documents",
  activate_document_template_version: "documents",
  deactivate_document_template_version: "documents",
  set_contract_document_status: "documents",
  set_contract_document_template_version: "documents",
  begin_document_generation: "documents",
  complete_document_generation: "documents",
  fail_document_generation: "documents",
  create_document_batches_for_event: "documents",
  generate_document_batch_zip: "documents",
  begin_resolution_generation: "documents",
  create_worker_resolution: "documents",
  begin_sc404_generation: "documents",

  // Prenómina y movimientos
  prenomina: "payroll",
  prenomina_periods: "payroll",
  prenomina_entries: "payroll",
  prenomina_worker_entries: "payroll",
  prenomina_holiday_entries: "payroll",
  prenomina_night_entries: "payroll",
  worker_payroll_movements: "payroll",
  begin_payroll_movement_generation: "payroll",

  // Vacaciones
  worker_vacations: "vacations",
  worker_vacation: "vacations",
  worker_vacation_movements: "vacations",
  register_worker_vacation: "vacations",
  cancel_worker_vacation: "vacations",
  run_worker_vacation_catchup: "vacations",
  worker_vacation_summary: "vacations",

  // Certificados médicos
  worker_medical_certificates: "medical_certificates",
  worker_medical_certificate: "medical_certificates",
  create_worker_medical_certificate: "medical_certificates",
  update_worker_medical_certificate: "medical_certificates",
  medical_certificate_registered: "medical_certificates",

  // Usuarios
  profiles: "users",
  entity_user_access: "users",
  company_client_memberships: "users",
  tenant_memberships: "users",
  company_client_invitations: "users",
  tenant_invitations: "users",
  create_sitecorp_user: "users",
  delete_platform_user: "users",
  update_platform_user_email: "users",
  change_initial_password: "users",

  // Roles
  platform_roles: "roles",
  platform_user_roles: "roles",
  platform_role_permissions: "roles",
  entity_roles: "roles",
  tenant_roles: "roles",
  company_client_roles: "roles",
  save_platform_role: "roles",
  save_entity_role: "roles",
  delete_entity_role: "roles",

  // Capacitación
  worker_training_records: "training",
  worker_training_record_created: "training",
  worker_training_record_updated: "training",
  worker_training_record_deleted: "training",
}

/**
 * Resuelve el módulo CANÓNICO de un evento, reclasificando registros históricos
 * que se guardaron genéricamente bajo `"system"`, `"organization"` o `"users"`.
 */
export function resolveAuditEventModule(
  event: Pick<AuditEvent, "module" | "action" | "entity_type">
): AuditModule {
  const rawModule = (event.module || "").toLowerCase().trim()
  const rawAction = (event.action || "").toLowerCase().trim()
  const rawEntity = (event.entity_type || "").toLowerCase().trim()

  // 1. Reglas de corrección prioritaria (p. ej. Edge Functions de documentos que antes caían en "users")
  if (rawAction && ACTION_OR_ENTITY_TO_MODULE[rawAction]) {
    return ACTION_OR_ENTITY_TO_MODULE[rawAction]
  }
  if (rawEntity && ACTION_OR_ENTITY_TO_MODULE[rawEntity]) {
    return ACTION_OR_ENTITY_TO_MODULE[rawEntity]
  }

  // 2. Prefijos inequívocos por dominio (SST, Capacitación, Prenómina, etc.)
  if (rawEntity.startsWith("sst_") || rawAction.startsWith("sst_")) {
    return "sst"
  }
  if (
    rawEntity.startsWith("training_") ||
    rawAction.startsWith("training_") ||
    rawEntity.includes("training_record") ||
    rawAction.includes("training_record")
  ) {
    return "training"
  }
  if (rawAction.startsWith("prenomina_") || rawEntity.startsWith("prenomina_")) {
    return "payroll"
  }
  if (rawEntity.startsWith("candidate_") || rawAction.startsWith("candidate_")) {
    return "candidates"
  }
  if (rawAction.includes("medical_certificate") || rawEntity.includes("medical_certificate")) {
    return "medical_certificates"
  }
  if (rawAction.includes("vacation") || rawEntity.includes("vacation")) {
    return "vacations"
  }
  if (
    rawAction.includes("work_content") ||
    rawEntity.includes("work_content") ||
    rawAction.includes("position_") ||
    rawEntity.startsWith("organization_job") ||
    rawEntity.startsWith("organization_position")
  ) {
    return "positions"
  }
  if (
    rawAction.includes("template") ||
    rawAction.includes("document_") ||
    rawAction.includes("resolution") ||
    rawEntity.includes("document")
  ) {
    return "documents"
  }
  if (rawAction.includes("salary") || rawAction.includes("tenure") || rawAction.includes("academic_category")) {
    return "salary"
  }
  if (rawAction.includes("addendum") || rawAction.includes("contract_")) {
    return "contracts"
  }
  if (rawAction.includes("pluriemploy") || rawAction.includes("pluriempleo")) {
    return "pluriempleo"
  }
  if (rawAction.includes("role")) {
    return "roles"
  }
  if (rawAction.includes("representative") || rawAction.includes("holiday") || rawAction.includes("area_")) {
    return "entity_settings"
  }

  // 3. Normalización de módulos heredados
  if (rawModule === "organization") return "entities"
  if (rawModule === "settings") return "entity_settings"

  if (VALID_AUDIT_MODULE_SET.has(rawModule)) {
    return rawModule as AuditModule
  }

  return "system"
}

/** Etiqueta de un módulo, tolerante a módulos no listados (histórico antiguo). */
export function auditModuleLabel(module: string | null | undefined): string {
  if (!module) return "—"
  const normalized = module.toLowerCase().trim()
  if (normalized === "organization") return AUDIT_MODULE_LABELS.entities
  if (normalized === "settings") return AUDIT_MODULE_LABELS.entity_settings
  return AUDIT_MODULE_LABELS[normalized as AuditModule] ?? module
}

/** Etiqueta legible en español del tipo de registro (`entity_type`). */
export function auditEntityTypeLabel(entityType: string | null | undefined): string {
  if (!entityType) return "—"
  const key = entityType.toLowerCase().trim()
  if (AUDIT_ENTITY_TYPE_LABELS[key]) {
    const label = AUDIT_ENTITY_TYPE_LABELS[key]
    return label.charAt(0).toUpperCase() + label.slice(1)
  }
  return key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())
}

export interface ResolvedAuditAction {
  category: AuditOperationCategory
  verb: string
  operationLabel: string
  summary: string
}

interface ExactActionMeta {
  category: AuditOperationCategory
  verb: string
  summary: string
}

/** Catálogo exacto de acciones de negocio y RPCs en español natural. */
const EXACT_ACTION_CATALOG: Record<string, ExactActionMeta> = {
  // Personal y movimientos laborales
  worker_hired: { category: "movement", verb: "Contrató", summary: "Contrató trabajador" },
  hire_candidate: { category: "movement", verb: "Contrató", summary: "Contrató candidato" },
  create_worker_with_position: { category: "create", verb: "Creó", summary: "Creó trabajador en plantilla" },
  worker_migrated: { category: "import", verb: "Importó", summary: "Importó trabajador (carga inicial)" },
  migration_create_single_worker: { category: "import", verb: "Importó", summary: "Importó trabajador (carga inicial)" },
  migration_import_rows: { category: "import", verb: "Importó", summary: "Importó trabajadores por lote" },
  worker_separated: { category: "movement", verb: "Dio de baja", summary: "Registró baja laboral" },
  register_worker_separation: { category: "movement", verb: "Dio de baja", summary: "Registró baja laboral" },
  cancel_scheduled_worker_separation: { category: "status", verb: "Canceló", summary: "Canceló baja programada" },
  apply_due_scheduled_separations: { category: "status", verb: "Aplicó", summary: "Aplicó bajas programadas" },
  worker_reincorporated: { category: "movement", verb: "Reincorporó", summary: "Reincorporó trabajador" },
  reincorporate_worker: { category: "movement", verb: "Reincorporó", summary: "Reincorporó trabajador" },
  movement_alta: { category: "movement", verb: "Registró alta", summary: "Registró alta laboral" },
  movement_baja: { category: "movement", verb: "Dio de baja", summary: "Registró baja laboral" },
  movement_reincorporacion: { category: "movement", verb: "Reincorporó", summary: "Registró reincorporación" },
  movement_cambio_puesto: { category: "movement", verb: "Cambió", summary: "Cambió puesto de trabajador" },
  movement_cambio_contrato: { category: "movement", verb: "Modificó", summary: "Cambió condiciones de contrato" },
  movement_pluriempleo: { category: "movement", verb: "Creó", summary: "Registró vínculo de pluriempleo" },
  pluriempleo_created: { category: "create", verb: "Creó", summary: "Creó contrato de pluriempleo" },
  create_worker_pluriemploy: { category: "create", verb: "Creó", summary: "Creó contrato de pluriempleo" },
  save_worker_driving_licenses: { category: "update", verb: "Modificó", summary: "Modificó licencias de conducción" },
  update_worker_employment_period_hire_number: {
    category: "update",
    verb: "Modificó",
    summary: "Modificó número de alta",
  },
  update_worker_employment_period_separation_number: {
    category: "update",
    verb: "Modificó",
    summary: "Modificó número de baja",
  },
  update_worker_employment_period_source_origin: {
    category: "update",
    verb: "Modificó",
    summary: "Modificó origen del alta",
  },

  // Plantilla, puestos y funciones
  worker_assigned_to_position: { category: "movement", verb: "Asignó", summary: "Asignó trabajador a puesto" },
  link_worker_to_position: { category: "movement", verb: "Asignó", summary: "Asignó trabajador a puesto" },
  worker_position_changed: { category: "movement", verb: "Cambió", summary: "Cambió puesto de trabajador" },
  change_worker_position: { category: "movement", verb: "Cambió", summary: "Cambió puesto de trabajador" },
  position_created: { category: "create", verb: "Creó", summary: "Creó puesto de plantilla" },
  position_updated: { category: "update", verb: "Modificó", summary: "Modificó puesto de plantilla" },
  position_deleted: { category: "delete", verb: "Eliminó", summary: "Eliminó puesto de plantilla" },
  job_created: { category: "create", verb: "Creó", summary: "Creó cargo" },
  job_updated: { category: "update", verb: "Modificó", summary: "Modificó cargo" },
  job_deleted: { category: "delete", verb: "Eliminó", summary: "Eliminó cargo" },
  set_worker_assignment_work_content: {
    category: "update",
    verb: "Asignó",
    summary: "Asignó perfil de funciones al trabajador",
  },
  update_position_work_content: {
    category: "update",
    verb: "Modificó",
    summary: "Modificó funciones del puesto",
  },
  update_job_work_content: {
    category: "update",
    verb: "Modificó",
    summary: "Modificó funciones del cargo",
  },
  entity_positions_anexo14: {
    category: "read",
    verb: "Consultó",
    summary: "Consultó Anexo 14 de puestos",
  },

  // Candidatos
  candidate_registered: { category: "create", verb: "Creó", summary: "Registró candidato" },
  save_candidate_driving_licenses: {
    category: "update",
    verb: "Modificó",
    summary: "Modificó licencias de candidato",
  },

  // Contratos y suplementos
  contract_formalized: { category: "movement", verb: "Formalizó", summary: "Formalizó contrato laboral" },
  contract_updated: { category: "update", verb: "Modificó", summary: "Modificó contrato laboral" },
  change_worker_contract: { category: "update", verb: "Modificó", summary: "Modificó contrato laboral" },
  complete_worker_contract: { category: "update", verb: "Modificó", summary: "Completó contrato laboral" },
  create_contract_addendum: { category: "create", verb: "Creó", summary: "Creó suplemento de contrato" },
  formalize_contract_addendum: { category: "movement", verb: "Formalizó", summary: "Formalizó suplemento de contrato" },
  cancel_contract_addendum: { category: "status", verb: "Anuló", summary: "Anuló suplemento de contrato" },
  worker_formalized_conditions: {
    category: "read",
    verb: "Consultó",
    summary: "Consultó condiciones formalizadas",
  },

  // Entidades y planes
  entity_created: { category: "create", verb: "Creó", summary: "Creó entidad" },
  entity_updated: { category: "update", verb: "Modificó", summary: "Modificó entidad" },
  organization_entity_deleted: { category: "delete", verb: "Eliminó", summary: "Eliminó entidad" },
  delete_organization_entity: { category: "delete", verb: "Eliminó", summary: "Eliminó entidad" },
  save_entity_plan: { category: "update", verb: "Modificó", summary: "Modificó plan de entidad" },
  entity_plan_updated: { category: "update", verb: "Modificó", summary: "Modificó plan de entidad" },
  create_company_client: { category: "create", verb: "Creó", summary: "Creó cliente empresarial" },
  company_client_created: { category: "create", verb: "Creó", summary: "Creó cliente empresarial" },
  delete_workspace: { category: "delete", verb: "Eliminó", summary: "Eliminó espacio de trabajo" },
  workspace_deleted: { category: "delete", verb: "Eliminó", summary: "Eliminó espacio de trabajo" },

  // Configuración de empresa
  area_created: { category: "create", verb: "Creó", summary: "Creó área organizativa" },
  entity_contract_data_saved: { category: "update", verb: "Modificó", summary: "Modificó datos contractuales" },
  save_entity_contract_data: { category: "update", verb: "Modificó", summary: "Modificó datos contractuales" },
  create_representative_position: { category: "create", verb: "Creó", summary: "Creó cargo de representante" },
  update_representative_position: { category: "update", verb: "Modificó", summary: "Modificó cargo de representante" },
  set_entity_representative: { category: "update", verb: "Asignó", summary: "Asignó representante legal" },

  // Salario
  apply_salary_group_value_change: {
    category: "update",
    verb: "Modificó",
    summary: "Modificó importe de grupo salarial",
  },
  finalize_salary_change_event: {
    category: "status",
    verb: "Finalizó",
    summary: "Finalizó proceso de cambio salarial",
  },
  create_entity_empresarial_scale: {
    category: "create",
    verb: "Creó",
    summary: "Creó escala salarial empresarial",
  },
  save_academic_category_payment: {
    category: "update",
    verb: "Modificó",
    summary: "Modificó pago por categoría académica",
  },

  // Documentos y plantillas
  create_document_template: { category: "create", verb: "Creó", summary: "Creó plantilla documental" },
  create_document_template_version: { category: "create", verb: "Creó", summary: "Creó versión de plantilla" },
  set_document_template_version_file: { category: "document", verb: "Subió", summary: "Subió archivo de plantilla" },
  analyze_document_template: { category: "document", verb: "Analizó", summary: "Analizó plantilla documental" },
  save_document_template_analysis: {
    category: "update",
    verb: "Guardó",
    summary: "Guardó análisis de plantilla",
  },
  activate_document_template_version: {
    category: "status",
    verb: "Activó",
    summary: "Activó versión de plantilla",
  },
  deactivate_document_template_version: {
    category: "status",
    verb: "Desactivó",
    summary: "Desactivó versión de plantilla",
  },
  set_contract_document_status: {
    category: "status",
    verb: "Cambió estado",
    summary: "Cambió estado de documento contractual",
  },
  set_contract_document_template_version: {
    category: "update",
    verb: "Asignó",
    summary: "Asignó versión de plantilla al documento",
  },
  begin_document_generation: { category: "document", verb: "Generó", summary: "Inició generación de documento" },
  complete_document_generation: { category: "document", verb: "Generó", summary: "Generó documento laboral" },
  fail_document_generation: { category: "document", verb: "Falló", summary: "Falló generación de documento" },
  process_document_jobs: { category: "document", verb: "Procesó", summary: "Procesó cola de documentos" },
  create_document_batches_for_event: {
    category: "document",
    verb: "Generó",
    summary: "Creó lote de documentos",
  },
  generate_document_batch_zip: { category: "document", verb: "Descargó", summary: "Generó paquete ZIP de documentos" },
  begin_resolution_generation: { category: "document", verb: "Generó", summary: "Generó resolución laboral" },
  create_worker_resolution: { category: "create", verb: "Creó", summary: "Creó resolución laboral" },
  begin_sc404_generation: { category: "document", verb: "Generó", summary: "Generó modelo SC-4-04" },

  // Prenómina y movimientos
  prenomina_create_period: { category: "create", verb: "Creó", summary: "Creó período de prenómina" },
  prenomina_close_period: { category: "status", verb: "Cerró", summary: "Cerró período de prenómina" },
  prenomina_reopen_period: { category: "status", verb: "Reabrió", summary: "Reabrió período de prenómina" },
  prenomina_delete_period: { category: "delete", verb: "Eliminó", summary: "Eliminó período de prenómina" },
  prenomina_refresh_workers: { category: "update", verb: "Actualizó", summary: "Actualizó trabajadores en prenómina" },
  prenomina_upsert_inputs: { category: "update", verb: "Modificó", summary: "Modificó incidencias de prenómina" },
  prenomina_save_holiday_entries: { category: "update", verb: "Modificó", summary: "Modificó feriados en prenómina" },
  prenomina_save_cla: { category: "update", verb: "Modificó", summary: "Modificó CLA en prenómina" },
  prenomina_save_night: { category: "update", verb: "Modificó", summary: "Modificó nocturnidad en prenómina" },
  prenomina_delete_night: { category: "delete", verb: "Eliminó", summary: "Eliminó nocturnidad en prenómina" },
  begin_payroll_movement_generation: {
    category: "document",
    verb: "Generó",
    summary: "Generó movimiento de nómina",
  },

  // Vacaciones
  vacation_registered: { category: "create", verb: "Registró", summary: "Registró vacaciones" },
  register_worker_vacation: { category: "create", verb: "Registró", summary: "Registró vacaciones" },
  cancel_worker_vacation: { category: "status", verb: "Canceló", summary: "Canceló vacaciones" },
  run_worker_vacation_catchup: {
    category: "update",
    verb: "Actualizó",
    summary: "Actualizó acumulado de vacaciones",
  },
  worker_vacation_summary: {
    category: "read",
    verb: "Consultó",
    summary: "Consultó resumen de vacaciones",
  },

  // Certificados médicos
  medical_certificate_registered: { category: "create", verb: "Creó", summary: "Registró certificado médico" },
  create_worker_medical_certificate: { category: "create", verb: "Creó", summary: "Creó certificado médico" },
  update_worker_medical_certificate: { category: "update", verb: "Modificó", summary: "Modificó certificado médico" },

  // Usuarios y roles
  create_sitecorp_user: { category: "create", verb: "Creó", summary: "Creó usuario" },
  delete_platform_user: { category: "delete", verb: "Eliminó", summary: "Eliminó usuario" },
  update_platform_user_email: { category: "update", verb: "Modificó", summary: "Modificó correo de usuario" },
  change_initial_password: { category: "update", verb: "Cambió", summary: "Cambió contraseña inicial" },
  save_platform_role: { category: "update", verb: "Guardó", summary: "Guardó rol de plataforma" },
  save_entity_role: { category: "update", verb: "Guardó", summary: "Guardó rol de entidad" },
  delete_entity_role: { category: "delete", verb: "Eliminó", summary: "Eliminó rol de entidad" },
  platform_initialized: { category: "status", verb: "Inicializó", summary: "Inicializó la plataforma" },
}

function resolveEntityNoun(rawTarget: string, fallbackEntityType?: string | null): string {
  const candidates = [rawTarget, `${rawTarget}s`, `${rawTarget}es`, fallbackEntityType || ""]
    .map((s) => s.toLowerCase().trim())
    .filter(Boolean)

  for (const key of candidates) {
    if (AUDIT_ENTITY_TYPE_LABELS[key]) {
      return AUDIT_ENTITY_TYPE_LABELS[key]
    }
  }
  return rawTarget.replace(/_/g, " ").trim()
}

/**
 * Clasifica con precisión la operación de un evento: categoría (creación, modificación,
 * eliminación, movimiento laboral, etc.), verbo en pasado y resumen legible en español.
 */
export function resolveAuditAction(
  event: Pick<AuditEvent, "action" | "entity_type" | "old_values" | "new_values">
): ResolvedAuditAction {
  const rawAction = (event.action || "").toLowerCase().trim()
  const newVals =
    event.new_values && typeof event.new_values === "object"
      ? (event.new_values as Record<string, unknown>)
      : null

  // 1. Casos upsert donde podemos distinguir exactamente Creó vs Modificó según ID en payload
  if (rawAction === "save_platform_role" || rawAction === "save_entity_role") {
    const isEntityRole = rawAction === "save_entity_role"
    const target = isEntityRole ? "rol de entidad" : "rol de plataforma"
    const hasId = Boolean(newVals?.p_role_id || newVals?.role_id || newVals?.id)
    const category: AuditOperationCategory = hasId ? "update" : "create"
    const verb = hasId ? "Modificó" : "Creó"
    return {
      category,
      verb,
      operationLabel: AUDIT_OPERATION_LABELS[category],
      summary: `${verb} ${target}`,
    }
  }

  if (rawAction === "save_position_with_schedule") {
    const hasId = Boolean(newVals?.p_position_id || newVals?.position_id)
    const category: AuditOperationCategory = hasId ? "update" : "create"
    const verb = hasId ? "Modificó" : "Creó"
    return {
      category,
      verb,
      operationLabel: AUDIT_OPERATION_LABELS[category],
      summary: `${verb} puesto de plantilla`,
    }
  }

  // 2. Catálogo exacto
  const exact = EXACT_ACTION_CATALOG[rawAction]
  if (exact) {
    return {
      category: exact.category,
      verb: exact.verb,
      operationLabel: AUDIT_OPERATION_LABELS[exact.category],
      summary: exact.summary,
    }
  }

  // 3. Patrones estándar `<entidad>_created` / `_updated` / `_deleted` / `_saved` / `_cancelled`
  const suffixMatch =
    /^(.+?)_(created|registered|added|inserted|updated|saved|edited|changed|modified|deleted|removed|cancelled|canceled|activated|deactivated|closed|reopened)$/.exec(
      rawAction
    )
  if (suffixMatch) {
    const [, rawTarget, suffix] = suffixMatch
    const noun = resolveEntityNoun(rawTarget, event.entity_type)
    if (suffix === "created" || suffix === "registered" || suffix === "added" || suffix === "inserted") {
      return {
        category: "create",
        verb: "Creó",
        operationLabel: AUDIT_OPERATION_LABELS.create,
        summary: `Creó ${noun}`,
      }
    }
    if (suffix === "deleted" || suffix === "removed") {
      return {
        category: "delete",
        verb: "Eliminó",
        operationLabel: AUDIT_OPERATION_LABELS.delete,
        summary: `Eliminó ${noun}`,
      }
    }
    if (suffix === "cancelled" || suffix === "canceled") {
      return {
        category: "status",
        verb: "Canceló",
        operationLabel: AUDIT_OPERATION_LABELS.status,
        summary: `Canceló ${noun}`,
      }
    }
    if (suffix === "activated") {
      return {
        category: "status",
        verb: "Activó",
        operationLabel: AUDIT_OPERATION_LABELS.status,
        summary: `Activó ${noun}`,
      }
    }
    if (suffix === "deactivated") {
      return {
        category: "status",
        verb: "Desactivó",
        operationLabel: AUDIT_OPERATION_LABELS.status,
        summary: `Desactivó ${noun}`,
      }
    }
    if (suffix === "closed") {
      return {
        category: "status",
        verb: "Cerró",
        operationLabel: AUDIT_OPERATION_LABELS.status,
        summary: `Cerró ${noun}`,
      }
    }
    if (suffix === "reopened") {
      return {
        category: "status",
        verb: "Reabrió",
        operationLabel: AUDIT_OPERATION_LABELS.status,
        summary: `Reabrió ${noun}`,
      }
    }
    return {
      category: "update",
      verb: "Modificó",
      operationLabel: AUDIT_OPERATION_LABELS.update,
      summary: `Modificó ${noun}`,
    }
  }

  // 4. Patrones por prefijo `create_*`, `update_*`, `save_*`, `delete_*`, `cancel_*`, etc.
  const prefixMatch =
    /^(create|insert|add|register|update|save|set|edit|modify|delete|remove|cancel|activate|deactivate|close|reopen|generate|begin|complete|import|migrate)_(.+)$/.exec(
      rawAction
    )
  if (prefixMatch) {
    const [, prefix, rawTarget] = prefixMatch
    const noun = resolveEntityNoun(rawTarget, event.entity_type)
    if (prefix === "create" || prefix === "insert" || prefix === "add" || prefix === "register") {
      return {
        category: "create",
        verb: "Creó",
        operationLabel: AUDIT_OPERATION_LABELS.create,
        summary: `Creó ${noun}`,
      }
    }
    if (prefix === "delete" || prefix === "remove") {
      return {
        category: "delete",
        verb: "Eliminó",
        operationLabel: AUDIT_OPERATION_LABELS.delete,
        summary: `Eliminó ${noun}`,
      }
    }
    if (prefix === "cancel") {
      return {
        category: "status",
        verb: "Canceló",
        operationLabel: AUDIT_OPERATION_LABELS.status,
        summary: `Canceló ${noun}`,
      }
    }
    if (prefix === "activate") {
      return {
        category: "status",
        verb: "Activó",
        operationLabel: AUDIT_OPERATION_LABELS.status,
        summary: `Activó ${noun}`,
      }
    }
    if (prefix === "deactivate") {
      return {
        category: "status",
        verb: "Desactivó",
        operationLabel: AUDIT_OPERATION_LABELS.status,
        summary: `Desactivó ${noun}`,
      }
    }
    if (prefix === "close") {
      return {
        category: "status",
        verb: "Cerró",
        operationLabel: AUDIT_OPERATION_LABELS.status,
        summary: `Cerró ${noun}`,
      }
    }
    if (prefix === "reopen") {
      return {
        category: "status",
        verb: "Reabrió",
        operationLabel: AUDIT_OPERATION_LABELS.status,
        summary: `Reabrió ${noun}`,
      }
    }
    if (prefix === "generate" || prefix === "begin" || prefix === "complete") {
      return {
        category: "document",
        verb: "Generó",
        operationLabel: AUDIT_OPERATION_LABELS.document,
        summary: `Generó ${noun}`,
      }
    }
    if (prefix === "import" || prefix === "migrate") {
      return {
        category: "import",
        verb: "Importó",
        operationLabel: AUDIT_OPERATION_LABELS.import,
        summary: `Importó ${noun}`,
      }
    }
    return {
      category: "update",
      verb: "Modificó",
      operationLabel: AUDIT_OPERATION_LABELS.update,
      summary: `Modificó ${noun}`,
    }
  }

  // 5. Fallback seguro: inferir si existe old_values/new_values y humanizar texto
  const humanized = rawAction ? rawAction.replace(/_/g, " ") : "operación"
  if (event.old_values && !event.new_values) {
    return {
      category: "delete",
      verb: "Eliminó",
      operationLabel: AUDIT_OPERATION_LABELS.delete,
      summary: `Eliminó (${humanized})`,
    }
  }
  if (event.old_values && event.new_values) {
    return {
      category: "update",
      verb: "Modificó",
      operationLabel: AUDIT_OPERATION_LABELS.update,
      summary: `Modificó (${humanized})`,
    }
  }

  return {
    category: "other",
    verb: "Ejecutó",
    operationLabel: AUDIT_OPERATION_LABELS.other,
    summary: humanized.charAt(0).toUpperCase() + humanized.slice(1),
  }
}

/**
 * Mejora la legibilidad de descripciones históricas que contienen nombres técnicos
 * de tablas o funciones RPC (p. ej. `Ejecución de operación "save_entity_plan"` o
 * `Creación de sst_epp_catalog "Botas de goma"`).
 */
export function formatAuditDescription(
  event: Pick<AuditEvent, "action" | "entity_type" | "description" | "old_values" | "new_values">
): string {
  const raw = (event.description || "").trim()
  const resolved = resolveAuditAction(event)
  if (!raw) return resolved.summary

  // 1. Reemplazar "Ejecución de operación \"rpc_name\"" o "Ejecución de servicio \"fn-name\""
  const execOpMatch = /^Ejecución de (?:operación|servicio) "([^"]+)"(.*)$/i.exec(raw)
  if (execOpMatch) {
    const rest = execOpMatch[2] || ""
    return `${resolved.summary}${rest}`
  }

  // 2. Reemplazar nombres técnicos de tablas en "Creación/Actualización/Eliminación de <tabla_tecnica> ..."
  const crudTableMatch = /^(Creación|Actualización|Eliminación) de ([a-z0-9_]+)(.*)$/.exec(raw)
  if (crudTableMatch) {
    const [, prefix, tableName, rest] = crudTableMatch
    const friendly = AUDIT_ENTITY_TYPE_LABELS[tableName.toLowerCase()]
    if (friendly) {
      return `${prefix} de ${friendly}${rest}`
    }
  }

  // 3. Limpiar paréntesis con código técnico redundante p. ej. "Operación de prenómina (prenomina_reopen_period) en Empresa..."
  const parenTechMatch =
    /^(?:Operación|Configuración|Actualización)[^()]*\(([a-z0-9_]+)\)(.*)$/i.exec(raw)
  if (parenTechMatch) {
    const rest = parenTechMatch[2] || ""
    return `${resolved.summary}${rest}`
  }

  return raw
}

/** Filtros vacíos (estado inicial de la pantalla). */
export function emptyAuditFilters(): AuditHistoryFilters {
  return {
    scope: "",
    entityId: "",
    actor: "",
    module: "",
    operation: "",
    action: "",
    recordId: "",
    year: "",
    dateFrom: "",
    dateTo: "",
    result: "",
  }
}

/** Número de filtros activos (para indicar que la vista está acotada). */
export function countActiveAuditFilters(filters: AuditHistoryFilters): number {
  return Object.values(filters).filter((value) => value !== "").length
}

/** Años disponibles para el filtro (año actual y los cinco anteriores). */
export function availableAuditYears(now: Date = new Date()): number[] {
  const current = now.getFullYear()
  return Array.from({ length: 6 }, (_, index) => current - index)
}

/* --------------------------- Formato de fechas --------------------------- */

function twoDigits(value: number): string {
  return String(value).padStart(2, "0")
}

/** Fecha y hora exactas en formato local `dd/mm/aaaa hh:mm`. */
export function formatAuditDateTime(iso: string | null | undefined): string {
  if (!iso) return "—"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "—"
  return `${twoDigits(date.getDate())}/${twoDigits(
    date.getMonth() + 1
  )}/${date.getFullYear()} ${twoDigits(date.getHours())}:${twoDigits(
    date.getMinutes()
  )}`
}

/** Fecha `dd/mm/aaaa`. */
export function formatAuditDate(iso: string | null | undefined): string {
  if (!iso) return "—"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "—"
  return `${twoDigits(date.getDate())}/${twoDigits(
    date.getMonth() + 1
  )}/${date.getFullYear()}`
}

/** Resumen legible del ejecutor: nombre y usuario, o «Sistema» si no hay actor. */
export function auditActorLabel(event: {
  actor_full_name: string | null
  actor_username: string | null
}): string {
  const name = event.actor_full_name?.trim()
  const username = event.actor_username?.trim()
  if (name && username) return `${name} · ${username}`
  return name || username || "Sistema"
}

/** Número total de páginas de un resultado paginado. */
export function auditTotalPages(total: number, pageSize: number): number {
  if (pageSize <= 0) return 1
  return Math.max(1, Math.ceil(total / pageSize))
}

/** Página válida dentro del rango disponible (evita páginas vacías tras filtrar). */
export function clampAuditPage(page: number, totalPages: number): number {
  if (page < 1) return 1
  if (page > totalPages) return totalPages
  return page
}

/** Página vacía: estado inicial mientras carga la primera consulta. */
export function emptyAuditPage(pageSize = AUDIT_PAGE_SIZE): AuditHistoryPage {
  return { events: [], total: 0, page: 1, pageSize }
}
