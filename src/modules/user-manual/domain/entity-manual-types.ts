/**
 * Tipos del Manual de usuario de la entidad de SiteCorp.
 */

export interface EntityManualMetadata {
  title: string
  subtitle: string
  version: string
  editionDate: string
  audienceLabel: string
  howToReadScreenshots: string
}

export interface QuickTaskRoute {
  id: string
  need: string
  targetLabel: string
  targetChapter: number
  targetGuideId?: string
}

export interface EntityScreenshotItem {
  src: string
  alt: string
  caption?: string
}

export interface ChecklistGroup {
  id: string
  title: string
  items: {
    id: string
    text: string
  }[]
}

export type EntityManualBlock =
  | { type: "paragraph"; text: string }
  | { type: "subheading"; text: string }
  | { type: "bullets"; items: string[] }
  | { type: "steps"; title?: string; items: string[] }
  | { type: "table"; title?: string; headers: string[]; rows: string[][] }
  | { type: "screenshot"; src: string; alt: string; caption?: string }
  | { type: "screenshot_pair"; screenshots: EntityScreenshotItem[] }
  | {
      type: "callout"
      variant: "check" | "error" | "tip" | "warning"
      title: string
      items: string[]
    }
  | { type: "checklist"; groups: ChecklistGroup[] }

export interface EntityGuide {
  id: string
  numberLabel: string
  title: string
  where?: string
  purpose?: string
  blocks: EntityManualBlock[]
}

export interface EntityChapter {
  number: number
  id: string
  title: string
  summary: string
  introBlocks?: EntityManualBlock[]
  guides: EntityGuide[]
}
