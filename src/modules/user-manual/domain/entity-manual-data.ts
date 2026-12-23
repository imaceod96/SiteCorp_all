import { ENTITY_CHAPTERS_1_TO_8 } from "./entity-manual-chapters-1-to-8"
import { ENTITY_CHAPTERS_9_TO_14 } from "./entity-manual-chapters-9-to-14"
import { ENTITY_CHAPTERS_15_TO_19 } from "./entity-manual-chapters-15-to-19"
import type {
  EntityChapter,
  EntityGuide,
  EntityManualMetadata,
  QuickTaskRoute,
} from "./entity-manual-types"

export type {
  EntityChapter,
  EntityGuide,
  EntityManualBlock,
  EntityManualMetadata,
  EntityScreenshotItem,
  QuickTaskRoute,
  ChecklistGroup,
} from "./entity-manual-types"

export const ENTITY_MANUAL_METADATA: EntityManualMetadata = {
  title: "Manual de usuario de SiteCorp",
  subtitle:
    "Guía de uso diario para el personal de la entidad: recursos humanos, nómina, capacitación, seguridad y administración.",
  version: "2.5.0",
  editionDate: "Diciembre 2026",
  audienceLabel: "Personal operativo y administración de la entidad",
  howToReadScreenshots:
    "Cada captura incluye números en círculos rojos que coinciden con los números entre corchetes del texto: [1], [2]… Cuando un formulario largo ocupa varias capturas seguidas, la numeración continúa de una imagen a la siguiente. Los campos con * son obligatorios.",
}

export const QUICK_TASK_ROUTES: QuickTaskRoute[] = [
  { id: "qt-1", need: "Saber qué tengo pendiente hoy", targetLabel: "2.1", targetChapter: 2, targetGuideId: "2.1" },
  { id: "qt-2", need: "Registrar a un candidato o recibir solicitudes por QR", targetLabel: "3.1 y 3.2", targetChapter: 3, targetGuideId: "3.1" },
  { id: "qt-3", need: "Contratar a alguien", targetLabel: "4.1", targetChapter: 4, targetGuideId: "4.1" },
  { id: "qt-4", need: "Incorporar a quien ya trabajaba aquí antes de usar SiteCorp", targetLabel: "4.3", targetChapter: 4, targetGuideId: "4.3" },
  { id: "qt-5", need: "Corregir los datos de un trabajador o subirle un documento", targetLabel: "5.2 y 5.3", targetChapter: 5, targetGuideId: "5.2" },
  { id: "qt-6", need: "Cambiar a alguien de puesto", targetLabel: "6.1", targetChapter: 6, targetGuideId: "6.1" },
  { id: "qt-7", need: "Cambiar la forma de pago, la jornada u otra condición", targetLabel: "6.2", targetChapter: 6, targetGuideId: "6.2" },
  { id: "qt-8", need: "Pasar de contrato determinado a indeterminado", targetLabel: "6.4", targetChapter: 6, targetGuideId: "6.4" },
  { id: "qt-9", need: "Dar un segundo puesto a un trabajador", targetLabel: "6.5", targetChapter: 6, targetGuideId: "6.5" },
  { id: "qt-10", need: "Ver qué contratos vencen", targetLabel: "6.6", targetChapter: 6, targetGuideId: "6.6" },
  { id: "qt-11", need: "Dar de baja o reincorporar", targetLabel: "7.1 y 7.2", targetChapter: 7, targetGuideId: "7.1" },
  { id: "qt-12", need: "Registrar vacaciones", targetLabel: "9.2", targetChapter: 9, targetGuideId: "9.2" },
  { id: "qt-13", need: "Registrar un certificado médico", targetLabel: "10.1", targetChapter: 10, targetGuideId: "10.1" },
  { id: "qt-14", need: "Preparar la prenómina del mes", targetLabel: "11", targetChapter: 11, targetGuideId: "11.1" },
  { id: "qt-15", need: "Programar una capacitación y pasar lista", targetLabel: "12", targetChapter: 12, targetGuideId: "12.1" },
  { id: "qt-16", need: "Registrar un riesgo, un EPP, una inspección o un accidente", targetLabel: "13", targetChapter: 13, targetGuideId: "13.1" },
  { id: "qt-17", need: "Generar un contrato u otro documento", targetLabel: "14.1", targetChapter: 14, targetGuideId: "14.1" },
  { id: "qt-18", need: "Cambiar un salario, un cargo, un puesto o un horario", targetLabel: "15", targetChapter: 15, targetGuideId: "15.1" },
  { id: "qt-19", need: "Dar acceso a un compañero", targetLabel: "16", targetChapter: 16, targetGuideId: "16.1" },
]

export const ENTITY_CHAPTERS: EntityChapter[] = [
  ...ENTITY_CHAPTERS_1_TO_8,
  ...ENTITY_CHAPTERS_9_TO_14,
  ...ENTITY_CHAPTERS_15_TO_19,
]

export interface FlattenedGuideEntry {
  chapterNumber: number
  chapterTitle: string
  guide: EntityGuide
}

export const FLATTENED_ENTITY_GUIDES: FlattenedGuideEntry[] = ENTITY_CHAPTERS.flatMap((chapter) =>
  chapter.guides.map((guide) => ({
    chapterNumber: chapter.number,
    chapterTitle: chapter.title,
    guide,
  }))
)

export const VALID_ENTITY_GUIDE_TO_CHAPTER: Record<string, number> = FLATTENED_ENTITY_GUIDES.reduce(
  (acc, entry) => {
    acc[entry.guide.id] = entry.chapterNumber
    return acc
  },
  {} as Record<string, number>
)

export function getChapterForGuide(guideId: string): number | null {
  return VALID_ENTITY_GUIDE_TO_CHAPTER[guideId] ?? null
}
