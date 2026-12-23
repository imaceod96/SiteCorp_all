import * as React from "react"
import {
  ENTITY_MANUAL_METADATA,
  QUICK_TASK_ROUTES,
  ENTITY_CHAPTERS,
  type EntityChapter,
  type EntityGuide,
  type EntityManualBlock,
  type ChecklistGroup,
} from "../../domain/entity-manual-data"
import { EntityPdfGeneratorService } from "../../application/entity-pdf-generator.service"
import { EntityManualRichText } from "../components/EntityManualRichText"
import { EntityScreenshotViewer } from "../components/EntityScreenshotViewer"
import { SiteCorpBrand } from "@/shared/components/sitecorp-brand"
import { Button } from "@/shared/components/ui/button"
import { Input } from "@/shared/components/ui/input"
import { toast } from "sonner"
import {
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Info,
  Download,
  Printer,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Compass,
  RotateCcw,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"

const ENTITY_ROUTINES_STORAGE_KEY = "sitecorp_entity_manual_routines_v250"

interface SearchHit {
  chapterNumber: number
  chapterTitle: string
  guideId: string
  guideNumberLabel: string
  guideTitle: string
  snippet: string
}

function stripRichSyntax(text: string): string {
  return text.replace(/\*\*/g, "").replace(/`/g, "")
}

function extractBlockStrings(block: EntityManualBlock): string[] {
  switch (block.type) {
    case "paragraph":
    case "subheading":
      return [block.text]
    case "bullets":
      return block.items
    case "steps":
      return [block.title ?? "", ...block.items]
    case "table":
      return [
        block.title ?? "",
        ...block.headers,
        ...block.rows.flatMap((row) => row),
      ]
    case "screenshot":
      return [block.alt, block.caption ?? ""]
    case "screenshot_pair":
      return block.screenshots.flatMap((s) => [s.alt, s.caption ?? ""])
    case "callout":
      return [block.title, ...block.items]
    case "checklist":
      return block.groups.flatMap((g) => [g.title, ...g.items.map((i) => i.text)])
  }
}

export const EntityUserManualPage: React.FC = () => {
  // "inicio" muestra «Qué quiere hacer» y el mapa de los 19 capítulos; un número 1..19 muestra ese capítulo.
  const [activeView, setActiveView] = React.useState<"inicio" | number>("inicio")
  const [pendingGuideId, setPendingGuideId] = React.useState<string | null>(null)
  const [searchQuery, setSearchQuery] = React.useState("")
  const [sidebarOpen, setSidebarOpen] = React.useState(true)
  const [isGeneratingPdf, setIsGeneratingPdf] = React.useState(false)

  const [checkedRoutines, setCheckedRoutines] = React.useState<Record<string, boolean>>(() => {
    if (typeof window === "undefined") return {}
    try {
      const raw = window.localStorage.getItem(ENTITY_ROUTINES_STORAGE_KEY)
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {}
    } catch {
      return {}
    }
  })

  React.useEffect(() => {
    if (typeof window === "undefined") return
    try {
      window.localStorage.setItem(ENTITY_ROUTINES_STORAGE_KEY, JSON.stringify(checkedRoutines))
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }, [checkedRoutines])

  const navigateTo = React.useCallback((chapterNumber: number, guideId?: string) => {
    setActiveView(chapterNumber)
    setPendingGuideId(guideId ?? null)
    if (!guideId && typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" })
    }
  }, [])

  React.useEffect(() => {
    if (!pendingGuideId) return
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`guide-${pendingGuideId}`)
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" })
      }
      setPendingGuideId(null)
    }, 60)
    return () => window.clearTimeout(timer)
  }, [activeView, pendingGuideId])

  const activeChapterObj: EntityChapter | null = React.useMemo(() => {
    if (activeView === "inicio") return null
    return ENTITY_CHAPTERS.find((c) => c.number === activeView) ?? ENTITY_CHAPTERS[0]
  }, [activeView])

  const normalizedSearch = searchQuery.trim().toLowerCase()

  const searchHits = React.useMemo<SearchHit[]>(() => {
    if (!normalizedSearch) return []
    const hits: SearchHit[] = []

    for (const chapter of ENTITY_CHAPTERS) {
      const introText = (chapter.introBlocks ?? [])
        .flatMap(extractBlockStrings)
        .map(stripRichSyntax)
        .join(" ")

      for (const guide of chapter.guides) {
        const allLines = [
          chapter.title,
          chapter.summary,
          guide.numberLabel,
          guide.title,
          guide.where ?? "",
          guide.purpose ?? "",
          introText,
          ...guide.blocks.flatMap(extractBlockStrings),
        ].map(stripRichSyntax)

        const fullHaystack = allLines.join(" ").toLowerCase()
        if (!fullHaystack.includes(normalizedSearch)) continue

        const matchingLine =
          allLines.find((line) => line.toLowerCase().includes(normalizedSearch)) ??
          guide.purpose ??
          chapter.summary

        const cleanSnippet =
          matchingLine.length > 150 ? `${matchingLine.slice(0, 147)}...` : matchingLine

        hits.push({
          chapterNumber: chapter.number,
          chapterTitle: chapter.title,
          guideId: guide.id,
          guideNumberLabel: guide.numberLabel,
          guideTitle: guide.title,
          snippet: cleanSnippet,
        })
      }
    }

    return hits
  }, [normalizedSearch])

  const toggleRoutineItem = (id: string) => {
    setCheckedRoutines((prev) => ({
      ...prev,
      [id]: !prev[id],
    }))
  }

  const resetRoutines = () => {
    setCheckedRoutines({})
  }

  const handleDownloadPdf = async () => {
    try {
      setIsGeneratingPdf(true)
      toast.info("Generando el Manual de usuario en PDF, por favor espere...")
      await EntityPdfGeneratorService.generateAndDownload()
      toast.success("Manual descargado en PDF correctamente.")
    } catch (error) {
      console.error("Error generating entity manual PDF:", error)
      toast.error("No se pudo generar el documento PDF.")
    } finally {
      setIsGeneratingPdf(false)
    }
  }

  const renderChecklistBlock = (groups: ChecklistGroup[]) => {
    const allItems = groups.flatMap((g) => g.items)
    const completedCount = allItems.filter((item) => checkedRoutines[item.id]).length
    const progressPct = allItems.length > 0 ? Math.round((completedCount / allItems.length) * 100) : 0

    return (
      <div className="space-y-5">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-slate-900">
              Progreso de comprobación: {completedCount} de {allItems.length} tareas ({progressPct}%)
            </p>
            <div className="mt-2 h-2 w-56 max-w-full rounded-full bg-white border border-emerald-200 overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {completedCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetRoutines}
              className="self-start sm:self-center text-xs text-slate-700 bg-white"
            >
              <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
              Reiniciar lista
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {groups.map((group) => (
            <div
              key={group.id}
              className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs"
            >
              <h4 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
                {group.title}
              </h4>
              <div className="space-y-2">
                {group.items.map((item) => {
                  const checked = Boolean(checkedRoutines[item.id])
                  return (
                    <label
                      key={item.id}
                      className={cn(
                        "flex items-start gap-2.5 rounded-lg border p-2.5 text-sm cursor-pointer transition-colors",
                        checked
                          ? "border-emerald-300 bg-emerald-50/60 text-emerald-950"
                          : "border-slate-200 bg-slate-50/50 text-slate-800 hover:bg-slate-50"
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRoutineItem(item.id)}
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span className={cn("leading-relaxed", checked && "line-through text-slate-600")}>
                        {item.text}
                      </span>
                    </label>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  const renderBlock = (block: EntityManualBlock, keyPrefix: string) => {
    switch (block.type) {
      case "paragraph":
        return (
          <p key={keyPrefix} className="text-sm text-slate-800 leading-relaxed">
            <EntityManualRichText text={block.text} onNavigate={navigateTo} />
          </p>
        )

      case "subheading":
        return (
          <h4
            key={keyPrefix}
            className="text-sm font-bold text-slate-900 pt-2 border-b border-slate-100 pb-1.5"
          >
            {block.text}
          </h4>
        )

      case "bullets":
        return (
          <ul key={keyPrefix} className="space-y-2 pl-1">
            {block.items.map((item, i) => (
              <li key={i} className="flex items-start gap-2.5 text-sm text-slate-800 leading-relaxed">
                <span className="mt-2 h-1.5 w-1.5 rounded-full bg-blue-600 shrink-0" />
                <span>
                  <EntityManualRichText text={item} onNavigate={navigateTo} />
                </span>
              </li>
            ))}
          </ul>
        )

      case "steps":
        return (
          <div
            key={keyPrefix}
            className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
          >
            {block.title && (
              <h5 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                {block.title}
              </h5>
            )}
            <ol className="space-y-2.5">
              {block.items.map((item, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2.5 text-sm text-slate-800 leading-relaxed"
                >
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-blue-600 text-white font-bold text-xs mt-0.5">
                    {i + 1}
                  </span>
                  <span className="min-w-0">
                    <EntityManualRichText text={item} onNavigate={navigateTo} />
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )

      case "table":
        return (
          <div key={keyPrefix} className="space-y-2">
            {block.title && (
              <h5 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                {block.title}
              </h5>
            )}
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="min-w-full text-left text-xs sm:text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200">
                    {block.headers.map((header, hIdx) => (
                      <th
                        key={hIdx}
                        className="px-3.5 py-2.5 font-bold text-slate-900 whitespace-nowrap"
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {block.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50/70">
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className="px-3.5 py-2.5 text-slate-800 align-top leading-relaxed"
                        >
                          <EntityManualRichText text={cell} onNavigate={navigateTo} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )

      case "screenshot":
        return (
          <EntityScreenshotViewer
            key={keyPrefix}
            screenshots={[
              {
                src: block.src,
                alt: block.alt,
                caption: block.caption,
              },
            ]}
            onNavigate={navigateTo}
          />
        )

      case "screenshot_pair":
        return (
          <EntityScreenshotViewer
            key={keyPrefix}
            screenshots={block.screenshots}
            onNavigate={navigateTo}
          />
        )

      case "callout": {
        const styleMap = {
          check: {
            wrapper: "border-emerald-200 bg-emerald-50/80 text-emerald-950",
            title: "text-emerald-900",
            icon: <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />,
          },
          error: {
            wrapper: "border-red-200 bg-red-50/80 text-red-950",
            title: "text-red-900",
            icon: <AlertCircle className="h-4 w-4 text-red-700 shrink-0" />,
          },
          warning: {
            wrapper: "border-amber-300 bg-amber-50/80 text-amber-950",
            title: "text-amber-900",
            icon: <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />,
          },
          tip: {
            wrapper: "border-blue-200 bg-blue-50/80 text-blue-950",
            title: "text-blue-900",
            icon: <Info className="h-4 w-4 text-blue-700 shrink-0" />,
          },
        }[block.variant]

        return (
          <div
            key={keyPrefix}
            className={cn("rounded-xl border p-4 space-y-2", styleMap.wrapper)}
          >
            <div className={cn("flex items-center gap-2 text-xs font-bold uppercase tracking-wider", styleMap.title)}>
              {styleMap.icon}
              <span>{block.title}</span>
            </div>
            <ul className="space-y-1.5 text-xs sm:text-sm leading-relaxed">
              {block.items.map((item, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="font-bold opacity-70">•</span>
                  <span>
                    <EntityManualRichText text={item} onNavigate={navigateTo} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )
      }

      case "checklist":
        return <div key={keyPrefix}>{renderChecklistBlock(block.groups)}</div>
    }
  }

  const renderGuide = (guide: EntityGuide, showGuideHeading: boolean) => (
    <article
      key={guide.id}
      id={`guide-${guide.id}`}
      className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-2xs space-y-4 scroll-mt-24"
    >
      {showGuideHeading && (
        <div className="space-y-2 pb-3 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-bold text-xs">
              {guide.numberLabel}
            </span>
            <h3 className="text-lg sm:text-xl font-bold text-slate-900">{guide.title}</h3>
          </div>

          {(guide.where || guide.purpose) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs">
              {guide.where && (
                <div>
                  <span className="font-bold text-slate-800 block mb-0.5">Dónde</span>
                  <span className="text-slate-700">{guide.where}</span>
                </div>
              )}
              {guide.purpose && (
                <div>
                  <span className="font-bold text-slate-800 block mb-0.5">Para qué</span>
                  <span className="text-slate-700">{guide.purpose}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {!showGuideHeading && guide.purpose && (
        <p className="text-sm text-slate-700 border-b border-slate-100 pb-3">{guide.purpose}</p>
      )}

      <div className="space-y-4">
        {guide.blocks.map((block, bIdx) => renderBlock(block, `${guide.id}-b-${bIdx}`))}
      </div>
    </article>
  )

  return (
    <div className="min-h-dvh bg-slate-50 pb-16 text-slate-900">
      {/* Cabecera superior */}
      <header className="border-b border-slate-200 bg-white md:sticky md:top-0 z-30 shadow-2xs print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <SiteCorpBrand variant="isotype" size="sm" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                    Manual de usuario · SiteCorp
                  </h1>
                  <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                    v{ENTITY_MANUAL_METADATA.version}
                  </span>
                </div>
                <p className="text-xs text-slate-600 truncate">
                  {ENTITY_MANUAL_METADATA.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                className="hidden sm:flex items-center gap-1.5 text-xs text-slate-700"
              >
                <Printer className="h-4 w-4" />
                Imprimir
              </Button>

              <Button
                type="button"
                size="sm"
                onClick={handleDownloadPdf}
                disabled={isGeneratingPdf}
                className="bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs flex items-center gap-2 shadow-2xs"
              >
                <Download className="h-4 w-4" />
                {isGeneratingPdf ? "Generando PDF..." : "Descargar Manual en PDF"}
              </Button>
            </div>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        {/* Portada de alto contraste */}
        <section className="rounded-2xl border border-slate-800 bg-gradient-to-r from-slate-900 via-slate-800 to-blue-950 p-5 sm:p-8 text-white shadow-md">
          <div className="max-w-4xl space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-blue-500/20 text-blue-100 border border-blue-400/40 text-xs font-semibold">
              <BookOpen className="h-3.5 w-3.5" />
              Guía completa en 19 capítulos · Versión {ENTITY_MANUAL_METADATA.version}
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                {ENTITY_MANUAL_METADATA.title}
              </h2>
              <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
                {ENTITY_MANUAL_METADATA.subtitle}
              </p>
            </div>

            <div className="rounded-xl bg-white/10 border border-white/20 p-4 text-xs sm:text-sm text-slate-100 leading-relaxed">
              <span className="font-bold text-white block mb-1">Cómo leer las capturas</span>
              <span>
                Cada captura incluye números en círculos rojos como{" "}
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 mx-0.5 rounded-full bg-red-600 text-white font-bold text-[11px] align-middle">
                  1
                </span>{" "}
                o{" "}
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 mx-0.5 rounded-full bg-red-600 text-white font-bold text-[11px] align-middle">
                  2
                </span>{" "}
                que coinciden con los corchetes del texto. Cuando un formulario largo ocupa varias capturas seguidas, la numeración continúa de una imagen a la siguiente. Los campos con * son obligatorios.
              </span>
            </div>
          </div>
        </section>

        {/* Barra de búsqueda y selector móvil */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs print:hidden">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              type="text"
              placeholder="Buscar tema, botón, campo o problema (ej. Anexo, SC-4-04, Feriados, CLA)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-8 text-xs sm:text-sm h-9 bg-slate-50/70"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Limpiar búsqueda"
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Selector de capítulo en móvil/tablet */}
            <div className="relative lg:hidden flex-1">
              <select
                aria-label="Ir a capítulo"
                value={activeView === "inicio" ? "inicio" : String(activeView)}
                onChange={(e) => {
                  const val = e.target.value
                  if (val === "inicio") {
                    setActiveView("inicio")
                    setPendingGuideId(null)
                  } else {
                    navigateTo(Number(val))
                  }
                }}
                className="w-full appearance-none rounded-lg border border-slate-300 bg-white px-3 py-2 pr-8 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="inicio">Inicio · Qué quiere hacer</option>
                {ENTITY_CHAPTERS.map((ch) => (
                  <option key={ch.id} value={ch.number}>
                    {ch.number}. {ch.title}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-slate-500" />
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSidebarOpen((prev) => !prev)}
              className="hidden lg:inline-flex items-center gap-1.5 text-xs text-slate-700"
            >
              {sidebarOpen ? (
                <>
                  <PanelLeftClose className="h-4 w-4" />
                  Ocultar índice
                </>
              ) : (
                <>
                  <PanelLeftOpen className="h-4 w-4" />
                  Mostrar índice
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Resultados de búsqueda */}
        {normalizedSearch && (
          <section className="rounded-2xl border border-blue-200 bg-white p-4 sm:p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="text-sm font-bold text-slate-900">
                Resultados para «{searchQuery.trim()}» ({searchHits.length})
              </h3>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-xs font-medium text-blue-700 hover:underline"
              >
                Cerrar resultados
              </button>
            </div>

            {searchHits.length === 0 ? (
              <p className="text-sm text-slate-600 py-3">
                No se encontraron coincidencias. Pruebe con otro término, como «contrato», «anexo», «prenómina» o «vacaciones».
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-80 overflow-y-auto pr-1">
                {searchHits.map((hit) => (
                  <button
                    key={`${hit.chapterNumber}-${hit.guideId}`}
                    type="button"
                    onClick={() => {
                      navigateTo(hit.chapterNumber, hit.guideId)
                    }}
                    className="text-left rounded-xl border border-slate-200 bg-slate-50/70 p-3 hover:bg-blue-50/70 hover:border-blue-300 transition-colors space-y-1"
                  >
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold">
                        Cap. {hit.chapterNumber}
                      </span>
                      <span className="text-xs font-bold text-slate-900">
                        {hit.guideNumberLabel}. {hit.guideTitle}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-2">{hit.snippet}</p>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Layout principal: Índice colapsable + Visor de capítulo único */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {sidebarOpen && (
            <aside className="hidden lg:block lg:col-span-4 space-y-4 lg:sticky lg:top-20 print:hidden">
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <Compass className="h-4 w-4 text-blue-600" />
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Capítulos del manual
                    </h3>
                  </div>
                  <span className="text-[11px] text-slate-500">19 capítulos</span>
                </div>

                <nav className="mt-3 space-y-1 max-h-[calc(100dvh-250px)] overflow-y-auto pr-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView("inicio")
                      setPendingGuideId(null)
                      window.scrollTo({ top: 0, behavior: "smooth" })
                    }}
                    className={cn(
                      "w-full text-left flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors",
                      activeView === "inicio"
                        ? "bg-blue-600 text-white font-semibold"
                        : "text-slate-800 hover:bg-slate-100 font-medium"
                    )}
                  >
                    <span>Inicio · Qué quiere hacer</span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  </button>

                  {ENTITY_CHAPTERS.map((chapter) => {
                    const isActiveChapter = activeView === chapter.number
                    return (
                      <div key={chapter.id} className="space-y-1">
                        <button
                          type="button"
                          onClick={() => navigateTo(chapter.number)}
                          className={cn(
                            "w-full text-left flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors",
                            isActiveChapter
                              ? "bg-blue-50 text-blue-900 font-bold border border-blue-200"
                              : "text-slate-700 hover:bg-slate-100 font-medium"
                          )}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className={cn(
                                "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                                isActiveChapter
                                  ? "bg-blue-600 text-white"
                                  : "bg-slate-100 text-slate-700"
                              )}
                            >
                              {chapter.number}
                            </span>
                            <span className="truncate">{chapter.title}</span>
                          </span>
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        </button>

                        {isActiveChapter && chapter.guides.length > 1 && (
                          <div className="ml-6 pl-2 border-l border-blue-200 space-y-0.5 py-1">
                            {chapter.guides.map((guide) => (
                              <button
                                key={guide.id}
                                type="button"
                                onClick={() => navigateTo(chapter.number, guide.id)}
                                className="w-full text-left px-2 py-1 rounded text-[11px] text-slate-700 hover:bg-blue-50 hover:text-blue-800 transition-colors"
                              >
                                <span className="font-semibold text-blue-700 mr-1">
                                  {guide.numberLabel}
                                </span>
                                {guide.title}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </nav>
              </div>
            </aside>
          )}

          {/* Área de lectura principal */}
          <main className={cn("space-y-6", sidebarOpen ? "lg:col-span-8" : "lg:col-span-12")}>
            {activeView === "inicio" || !activeChapterObj ? (
              <div className="space-y-6">
                {/* Tabla Qué quiere hacer */}
                <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-2xs space-y-4">
                  <div className="border-b border-slate-100 pb-3">
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                      Qué quiere hacer
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                      Elija su tarea en la tabla para abrir directamente la guía correspondiente.
                    </p>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="min-w-full text-left text-xs sm:text-sm border-collapse">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-200">
                          <th className="px-4 py-2.5 font-bold text-slate-900">Necesito…</th>
                          <th className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                            Ir a
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {QUICK_TASK_ROUTES.map((row) => (
                          <tr
                            key={row.id}
                            onClick={() => navigateTo(row.targetChapter, row.targetGuideId)}
                            className="hover:bg-blue-50/70 cursor-pointer transition-colors group"
                          >
                            <td className="px-4 py-2.5 text-slate-800 group-hover:text-slate-900">
                              {row.need}
                            </td>
                            <td className="px-4 py-2.5 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 font-semibold text-blue-700 group-hover:text-blue-900">
                                {row.targetLabel}
                                <ChevronRight className="h-3.5 w-3.5" />
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Índice visual de los 19 capítulos */}
                <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-2xs space-y-4">
                  <div className="border-b border-slate-100 pb-3">
                    <h2 className="text-lg font-bold text-slate-900">Todos los capítulos</h2>
                    <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                      Explore cualquier módulo paso a paso o empiece por el capítulo 1.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {ENTITY_CHAPTERS.map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => navigateTo(ch.number)}
                        className="text-left rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 hover:bg-blue-50/60 hover:border-blue-300 transition-colors group space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-blue-700">
                            Capítulo {ch.number}
                          </span>
                          <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-blue-600" />
                        </div>
                        <h3 className="text-sm font-bold text-slate-900">{ch.title}</h3>
                        <p className="text-xs text-slate-600 line-clamp-2">{ch.summary}</p>
                      </button>
                    ))}
                  </div>

                  <div className="pt-2 flex justify-end">
                    <Button
                      type="button"
                      onClick={() => navigateTo(1)}
                      className="bg-blue-600 hover:bg-blue-700 text-white text-xs"
                    >
                      Empezar por 1. Primeros pasos
                      <ChevronRight className="h-4 w-4 ml-1" />
                    </Button>
                  </div>
                </section>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Encabezado del capítulo actual */}
                <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-2xs space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="px-2.5 py-1 rounded-md bg-slate-900 text-white text-xs font-bold">
                      Capítulo {activeChapterObj.number} de {ENTITY_CHAPTERS.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView("inicio")
                        setPendingGuideId(null)
                      }}
                      className="text-xs font-medium text-blue-700 hover:underline"
                    >
                      Volver a Qué quiere hacer
                    </button>
                  </div>

                  <div>
                    <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                      {activeChapterObj.number}. {activeChapterObj.title}
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600 mt-1">
                      {activeChapterObj.summary}
                    </p>
                  </div>

                  {activeChapterObj.guides.length > 1 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {activeChapterObj.guides.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => navigateTo(activeChapterObj.number, g.id)}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-800 transition-colors"
                        >
                          {g.numberLabel} {g.title}
                        </button>
                      ))}
                    </div>
                  )}

                  {activeChapterObj.introBlocks && activeChapterObj.introBlocks.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-4">
                      {activeChapterObj.introBlocks.map((b, idx) =>
                        renderBlock(b, `${activeChapterObj.id}-intro-${idx}`)
                      )}
                    </div>
                  )}
                </section>

                {/* Guías del capítulo actual */}
                <div className="space-y-6">
                  {activeChapterObj.guides.map((guide) =>
                    renderGuide(guide, activeChapterObj.guides.length > 1 || activeChapterObj.number < 17)
                  )}
                </div>

                {/* Navegación Anterior / Siguiente */}
                <nav className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-2xs print:hidden">
                  {activeChapterObj.number > 1 ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => navigateTo(activeChapterObj.number - 1)}
                      className="justify-start text-xs sm:text-sm text-slate-800"
                    >
                      <ChevronLeft className="h-4 w-4 mr-1.5 shrink-0" />
                      <span>
                        Anterior:{" "}
                        {ENTITY_CHAPTERS[activeChapterObj.number - 2].number}.{" "}
                        {ENTITY_CHAPTERS[activeChapterObj.number - 2].title}
                      </span>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setActiveView("inicio")
                        setPendingGuideId(null)
                      }}
                      className="justify-start text-xs sm:text-sm text-slate-800"
                    >
                      <ChevronLeft className="h-4 w-4 mr-1.5 shrink-0" />
                      <span>Inicio · Qué quiere hacer</span>
                    </Button>
                  )}

                  {activeChapterObj.number < ENTITY_CHAPTERS.length && (
                    <Button
                      type="button"
                      onClick={() => navigateTo(activeChapterObj.number + 1)}
                      className="justify-end bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm"
                    >
                      <span>
                        Siguiente:{" "}
                        {ENTITY_CHAPTERS[activeChapterObj.number].number}.{" "}
                        {ENTITY_CHAPTERS[activeChapterObj.number].title}
                      </span>
                      <ChevronRight className="h-4 w-4 ml-1.5 shrink-0" />
                    </Button>
                  )}
                </nav>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  )
}

export default EntityUserManualPage
