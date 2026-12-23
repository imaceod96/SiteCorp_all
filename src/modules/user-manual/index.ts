/**
 * Barrel público del módulo de Manual de Gestor de SiteCorp.
 */

export { UserManualPage } from "./presentation/pages/UserManualPage"
export { EntityUserManualPage } from "./presentation/pages/EntityUserManualPage"
export { UserManualPdfService } from "./application/pdf-generator.service"
export { EntityPdfGeneratorService } from "./application/entity-pdf-generator.service"
export {
  ENTITY_MANUAL_METADATA,
  QUICK_TASK_ROUTES,
  ENTITY_CHAPTERS,
  FLATTENED_ENTITY_GUIDES,
  getChapterForGuide,
  type EntityManualMetadata,
  type QuickTaskRoute,
  type EntityScreenshotItem,
  type EntityManualBlock,
  type EntityGuide,
  type EntityChapter,
  type ChecklistGroup,
} from "./domain/entity-manual-data"
export {
  MANUAL_METADATA,
  BEFORE_YOU_START_ITEMS,
  SETUP_PHASES,
  SETUP_GUIDE_STEPS,
  CLOSING_CHECKLIST_ITEMS,
  MANUAL_SECTIONS,
  ROLES_MATRIX,
  GLOSSARY_TERMS,
  type SetupPhase,
  type SetupPhaseId,
  type SetupScreenshot,
  type SetupGuideStep,
  type ClosingChecklistItem,
  type ManualSection,
} from "./domain/manual-data"

