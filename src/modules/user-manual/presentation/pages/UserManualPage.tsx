import * as React from "react"
import { useLocation } from "react-router-dom"
import { EntityUserManualPage } from "./EntityUserManualPage"
import {
  MANUAL_METADATA,
  BEFORE_YOU_START_ITEMS,
  SETUP_PHASES,
  SETUP_GUIDE_STEPS,
  CLOSING_CHECKLIST_ITEMS,
  MANUAL_SECTIONS,
  GLOSSARY_TERMS,
  ROLES_MATRIX,
  type SetupPhaseId,
} from "../../domain/manual-data"
import { ManualViewWireframe } from "../components/ManualViewWireframe"
import { SetupStepScreenshotsGallery } from "../components/SetupStepScreenshotsGallery"
import { UserManualPdfService } from "../../application/pdf-generator.service"
import { SiteCorpBrand } from "@/shared/components/sitecorp-brand"
import { Button } from "@/shared/components/ui/button"
import { Input } from "@/shared/components/ui/input"
import { Badge } from "@/shared/components/ui/badge"
import { toast } from "sonner"
import {
  Search,
  Download,
  BookOpen,
  Layers,
  Shield,
  CheckCircle2,
  Printer,
  ChevronRight,
  HelpCircle,
  FileText,
  ClipboardList,
  AlertCircle,
  CheckSquare,
  RotateCcw,
  ListChecks,
  Repeat,
} from "lucide-react"
import { cn } from "@/lib/utils"

interface UserManualPageProps {
  mode?: "global" | "entity"
}

type ManualFilterId = "all" | "guia" | "phase_A" | "phase_B" | "phase_C" | "phase_D" | "referencia"

const CHECKLIST_STORAGE_KEY = "sitecorp_manual_closing_checklist_v250"

/**
 * Resalta marcadores entre corchetes como [1], [2], [6-8] en el texto del paso
 * para que coincidan visualmente con los círculos rojos de las capturas.
 */
function renderStepTextWithMarkers(text: string): React.ReactNode {
  const parts = text.split(/(\[[0-9]+(?:-[0-9]+)?\])/g)
  return parts.map((part, idx) => {
    const match = part.match(/^\[([0-9]+(?:-[0-9]+)?)\]$/)
    if (!match) {
      return <React.Fragment key={idx}>{part}</React.Fragment>
    }
    return (
      <span
        key={idx}
        className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 mx-0.5 rounded-full bg-red-600 text-white font-bold text-[11px] align-middle shadow-xs"
      >
        {match[1]}
      </span>
    )
  })
}

export const UserManualPage: React.FC<UserManualPageProps> = ({ mode }) => {
  const location = useLocation()
  const resolvedMode =
    mode ??
    (location.pathname === "/admin/manual" || location.pathname.startsWith("/admin/")
      ? "global"
      : "entity")

  if (resolvedMode === "entity") {
    return <EntityUserManualPage />
  }

  return <GlobalGestorManualView />
}

const GlobalGestorManualView: React.FC = () => {
  const isEntityMode = false
  const [searchTerm, setSearchTerm] = React.useState("")
  const [selectedFilter, setSelectedFilter] = React.useState<ManualFilterId>("all")
  const [isGeneratingPdf, setIsGeneratingPdf] = React.useState(false)
  const [activeAnchorId, setActiveAnchorId] = React.useState<string>("ruta-completa")

  const [checkedItems, setCheckedItems] = React.useState<Record<string, boolean>>(() => {
    if (typeof window === "undefined") return {}
    try {
      const raw = window.localStorage.getItem(CHECKLIST_STORAGE_KEY)
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {}
    } catch {
      return {}
    }
  })

  React.useEffect(() => {
    if (typeof window === "undefined") return
    try {
      window.localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(checkedItems))
    } catch {
      // Ignorar si el almacenamiento local está deshabilitado
    }
  }, [checkedItems])

  const toggleChecklistItem = (id: string) => {
    setCheckedItems((prev) => ({
      ...prev,
      [id]: !prev[id],
    }))
  }

  const resetChecklist = () => {
    setCheckedItems({})
  }

  const completedChecklistCount = React.useMemo(
    () => CLOSING_CHECKLIST_ITEMS.filter((item) => checkedItems[item.id]).length,
    [checkedItems]
  )

  const handleDownloadPdf = async () => {
    try {
      setIsGeneratingPdf(true)
      toast.info("Generando el Manual de Gestor en PDF, por favor espere...")
      await UserManualPdfService.generateAndDownload("global")
      toast.success("Manual descargado en PDF correctamente.")
    } catch (error) {
      console.error("Error generating manual PDF:", error)
      toast.error("No se pudo generar el documento PDF.")
    } finally {
      setIsGeneratingPdf(false)
    }
  }

  const normalizedQuery = searchTerm.trim().toLowerCase()

  const filteredSteps = React.useMemo(() => {
    return SETUP_GUIDE_STEPS.filter((step) => {
      if (selectedFilter === "referencia") return false
      if (selectedFilter.startsWith("phase_")) {
        const targetPhase = selectedFilter.replace("phase_", "") as SetupPhaseId
        if (step.phaseId !== targetPhase) return false
      }
      if (!normalizedQuery) return true
      const haystack = [
        `paso ${step.stepNumber}`,
        step.title,
        step.where,
        step.purpose,
        step.needsBefore,
        ...step.procedures.flatMap((p) => [p.title ?? "", ...p.items]),
        ...step.checkResult,
        ...step.keepInMind,
      ]
        .join(" ")
        .toLowerCase()
      return haystack.includes(normalizedQuery)
    })
  }, [selectedFilter, normalizedQuery])

  const baseReferenceSections = React.useMemo(() => {
    return isEntityMode
      ? MANUAL_SECTIONS.filter((sec) => sec.category !== "global")
      : MANUAL_SECTIONS
  }, [isEntityMode])

  const filteredReferenceSections = React.useMemo(() => {
    if (
      selectedFilter === "guia" ||
      selectedFilter === "phase_A" ||
      selectedFilter === "phase_B" ||
      selectedFilter === "phase_C" ||
      selectedFilter === "phase_D"
    ) {
      return []
    }
    return baseReferenceSections.filter((sec) => {
      if (!normalizedQuery) return true
      const haystack = [
        sec.title,
        sec.subtitle,
        sec.purpose,
        sec.description,
        sec.route ?? "",
        ...sec.keyElements.map((k) => `${k.name} ${k.description}`),
        ...sec.workflows.flatMap((w) => [w.title, ...w.steps]),
      ]
        .join(" ")
        .toLowerCase()
      return haystack.includes(normalizedQuery)
    })
  }, [baseReferenceSections, selectedFilter, normalizedQuery])

  const filterButtons: { id: ManualFilterId; label: string; count: number }[] = [
    {
      id: "all",
      label: "Todo el manual",
      count: SETUP_GUIDE_STEPS.length + baseReferenceSections.length,
    },
    {
      id: "guia",
      label: "Configuración Inicial (16 Pasos)",
      count: SETUP_GUIDE_STEPS.length,
    },
    {
      id: "phase_A",
      label: "Fase A (1–4)",
      count: SETUP_GUIDE_STEPS.filter((s) => s.phaseId === "A").length,
    },
    {
      id: "phase_B",
      label: "Fase B (5–9)",
      count: SETUP_GUIDE_STEPS.filter((s) => s.phaseId === "B").length,
    },
    {
      id: "phase_C",
      label: "Fase C (10–13)",
      count: SETUP_GUIDE_STEPS.filter((s) => s.phaseId === "C").length,
    },
    {
      id: "phase_D",
      label: "Fase D (14–16)",
      count: SETUP_GUIDE_STEPS.filter((s) => s.phaseId === "D").length,
    },
    {
      id: "referencia",
      label: "Referencia de pantallas",
      count: baseReferenceSections.length,
    },
  ]

  const jumpToAnchor = (id: string) => {
    setActiveAnchorId(id)
    const el = document.getElementById(id)
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" })
    }
  }

  return (
    <div className="min-h-dvh bg-slate-50 pb-16 text-slate-900">
      {/* Cabecera superior fija */}
      <header className="border-b border-slate-200 bg-white md:sticky md:top-0 z-30 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <SiteCorpBrand variant="isotype" size="sm" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-bold text-slate-900 tracking-tight">
                    {isEntityMode ? "Manual de Gestor · Entidad" : "Manual de Gestor · SiteCorp"}
                  </h1>
                  <Badge variant="outline" className="bg-blue-50 text-blue-800 border-blue-200 text-xs">
                    {isEntityMode ? "Entidad Operativa" : "Administración Global"}
                  </Badge>
                  <span className="text-xs text-slate-500 font-mono">
                    v{MANUAL_METADATA.version}
                  </span>
                </div>
                <p className="text-xs text-slate-600">{MANUAL_METADATA.subtitle}</p>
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
                className="bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs flex items-center gap-2 shadow-xs"
              >
                <Download className="h-4 w-4" />
                {isGeneratingPdf ? "Generando PDF..." : "Descargar Manual en PDF"}
              </Button>
            </div>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        {/* Portada / Banner principal con alto contraste */}
        <section className="rounded-2xl border border-slate-800 bg-gradient-to-r from-slate-900 via-slate-800 to-blue-950 p-5 sm:p-8 text-white shadow-md">
          <div className="max-w-4xl space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-blue-500/20 text-blue-100 border border-blue-400/40 text-xs font-semibold">
              <BookOpen className="h-3.5 w-3.5" />
              Guía Completa en 4 Fases y 16 Pasos · Versión {MANUAL_METADATA.version}
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                {MANUAL_METADATA.title}
              </h2>
              <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
                {MANUAL_METADATA.subtitle} Siga esta ruta de principio a fin para dejar un cliente
                nuevo listo para contratar y procesar su operación diaria.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="rounded-xl bg-white/10 border border-white/15 p-3.5 text-xs text-slate-100 leading-relaxed">
                <span className="font-bold text-white block mb-1">Cómo leer las capturas</span>
                {MANUAL_METADATA.howToReadScreenshots}
              </div>

              <div className="rounded-xl bg-amber-500/15 border border-amber-300/35 p-3.5 text-xs text-amber-50 leading-relaxed flex items-start gap-2.5">
                <Repeat className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-amber-200 block mb-1">Importante por entidad</span>
                  {MANUAL_METADATA.repeatRule}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Antes de empezar: qué pedirle al cliente */}
        <section
          id="antes-empezar"
          className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs space-y-4 scroll-mt-24"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                <ClipboardList className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  Antes de empezar: qué pedirle al cliente
                </h3>
                <p className="text-xs text-slate-600">
                  Reúna esta información antes del Paso 1 para avanzar sin interrupciones.
                </p>
              </div>
            </div>
            <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 text-xs self-start sm:self-center">
              {BEFORE_YOU_START_ITEMS.length} requisitos previos
            </Badge>
          </div>

          <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {BEFORE_YOU_START_ITEMS.map((item, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-800 leading-relaxed"
              >
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white font-bold text-[11px]">
                  {idx + 1}
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* La ruta completa: lista vertical agrupada por fase, sin cortes ni "..." */}
        <section
          id="ruta-completa"
          className="rounded-2xl border-2 border-blue-200 bg-gradient-to-b from-blue-50/50 to-white p-5 sm:p-6 shadow-xs space-y-5 scroll-mt-24"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-blue-100">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white font-bold text-sm shadow-xs shrink-0">
                16
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  La ruta completa (4 fases · 16 pasos)
                </h3>
                <p className="text-xs text-slate-600">
                  Pulse cualquier paso para ir directamente a sus instrucciones y capturas.
                </p>
              </div>
            </div>
            <Badge className="bg-blue-600 text-white hover:bg-blue-700 text-xs self-start sm:self-center">
              Orden recomendado
            </Badge>
          </div>

          <div className="space-y-5">
            {SETUP_PHASES.map((phase) => {
              const phaseSteps = SETUP_GUIDE_STEPS.filter((s) => s.phaseId === phase.id)
              return (
                <div
                  key={phase.id}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 bg-slate-100 px-4 py-3 border-b border-slate-200">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-xs font-bold">
                        {phase.code}
                      </span>
                      <h4 className="text-sm font-bold text-slate-900">{phase.title}</h4>
                    </div>
                    <span className="text-xs text-slate-600">{phase.subtitle}</span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {phaseSteps.map((step) => (
                      <a
                        key={step.id}
                        href={`#${step.id}`}
                        onClick={(e) => {
                          e.preventDefault()
                          if (selectedFilter === "referencia") setSelectedFilter("all")
                          jumpToAnchor(step.id)
                        }}
                        className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 px-4 py-3 hover:bg-blue-50/70 transition-colors group"
                      >
                        <div className="flex items-start sm:items-center gap-3">
                          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-800 font-bold text-xs group-hover:bg-blue-600 group-hover:text-white transition-colors">
                            {step.stepNumber}
                          </span>
                          <div>
                            <div className="text-sm font-semibold text-slate-900 group-hover:text-blue-700">
                              {step.title}
                            </div>
                            <div className="text-xs text-slate-600">{step.purpose}</div>
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 lg:gap-4 pl-10 lg:pl-0 shrink-0 text-xs">
                          <span className="text-slate-700 font-medium">{step.where}</span>
                          <span className="text-slate-500">Necesita: {step.needsBefore}</span>
                          <ChevronRight className="hidden lg:block h-4 w-4 text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all" />
                        </div>
                      </a>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {/* Buscador y Filtros */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              type="text"
              placeholder="Buscar paso, botón, campo o pantalla (ej. Plan, Escala, Anexo, CLA)..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 text-xs h-9 bg-slate-50/70"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
            {filterButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setSelectedFilter(btn.id)}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-1.5",
                  selectedFilter === btn.id
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-slate-700 bg-slate-100/70 hover:bg-slate-200/70"
                )}
              >
                <span>{btn.label}</span>
                <span
                  className={cn(
                    "text-[10px] px-1.5 py-0.5 rounded-full font-semibold",
                    selectedFilter === btn.id
                      ? "bg-blue-500 text-white"
                      : "bg-white text-slate-700"
                  )}
                >
                  {btn.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Layout principal: Índice lateral + Contenido */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Columna Izquierda: Índice rápido */}
          <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-20">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-blue-600" />
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Índice del Manual
                  </h3>
                </div>
                <span className="text-[11px] text-slate-500">Salto rápido</span>
              </div>

              <nav className="mt-3 space-y-3 max-h-[60dvh] lg:max-h-[calc(100dvh-260px)] overflow-y-auto pr-1">
                <div className="space-y-1">
                  <a
                    href="#antes-empezar"
                    onClick={(e) => {
                      e.preventDefault()
                      jumpToAnchor("antes-empezar")
                    }}
                    className={cn(
                      "block px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors",
                      activeAnchorId === "antes-empezar"
                        ? "bg-blue-50 text-blue-700 font-semibold"
                        : "text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    Antes de empezar: qué pedirle al cliente
                  </a>
                  <a
                    href="#ruta-completa"
                    onClick={(e) => {
                      e.preventDefault()
                      jumpToAnchor("ruta-completa")
                    }}
                    className={cn(
                      "block px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors",
                      activeAnchorId === "ruta-completa"
                        ? "bg-blue-50 text-blue-700 font-semibold"
                        : "text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    La ruta completa (4 fases · 16 pasos)
                  </a>
                </div>

                {SETUP_PHASES.map((phase) => {
                  const steps = filteredSteps.filter((s) => s.phaseId === phase.id)
                  if (steps.length === 0) return null
                  return (
                    <div key={phase.id} className="space-y-1 pt-2 border-t border-slate-100">
                      <div className="px-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        {phase.code}. {phase.title}
                      </div>
                      {steps.map((step) => {
                        const isActive = activeAnchorId === step.id
                        return (
                          <a
                            key={step.id}
                            href={`#${step.id}`}
                            onClick={(e) => {
                              e.preventDefault()
                              jumpToAnchor(step.id)
                            }}
                            className={cn(
                              "flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors",
                              isActive
                                ? "bg-blue-50 text-blue-700 font-semibold"
                                : "text-slate-700 hover:bg-slate-50"
                            )}
                          >
                            <span className="flex items-center gap-2">
                              <span
                                className={cn(
                                  "w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0",
                                  isActive
                                    ? "bg-blue-600 text-white"
                                    : "bg-slate-100 text-slate-700"
                                )}
                              >
                                {step.stepNumber}
                              </span>
                              <span>{step.title}</span>
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                          </a>
                        )
                      })}
                    </div>
                  )
                })}

                <div className="space-y-1 pt-2 border-t border-slate-100">
                  <a
                    href="#lista-cierre"
                    onClick={(e) => {
                      e.preventDefault()
                      jumpToAnchor("lista-cierre")
                    }}
                    className={cn(
                      "block px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors",
                      activeAnchorId === "lista-cierre"
                        ? "bg-emerald-50 text-emerald-800 font-semibold"
                        : "text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    Lista de cierre ({completedChecklistCount}/{CLOSING_CHECKLIST_ITEMS.length})
                  </a>
                </div>

                {filteredReferenceSections.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-slate-100">
                    <div className="px-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Referencia de pantallas ({filteredReferenceSections.length})
                    </div>
                    {filteredReferenceSections.map((sec) => {
                      const anchor = `sec-${sec.id}`
                      const isActive = activeAnchorId === anchor
                      return (
                        <a
                          key={sec.id}
                          href={`#${anchor}`}
                          onClick={(e) => {
                            e.preventDefault()
                            jumpToAnchor(anchor)
                          }}
                          className={cn(
                            "flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors",
                            isActive
                              ? "bg-blue-50 text-blue-700 font-semibold"
                              : "text-slate-700 hover:bg-slate-50"
                          )}
                        >
                          <span>{sec.title}</span>
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                        </a>
                      )
                    })}
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100">
                  <a
                    href="#glosario"
                    onClick={(e) => {
                      e.preventDefault()
                      jumpToAnchor("glosario")
                    }}
                    className="block px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Glosario y Roles del sistema
                  </a>
                </div>
              </nav>
            </div>

            {/* Tarjeta de descarga lateral */}
            <div className="rounded-xl border border-blue-200 bg-blue-50/80 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-blue-950 font-semibold text-xs">
                <FileText className="h-4 w-4 text-blue-600" />
                <span>Manual completo en PDF</span>
              </div>
              <p className="text-xs text-blue-900 leading-relaxed">
                Exporte el Manual de Gestor v{MANUAL_METADATA.version} con los 16 pasos, sus
                capturas numeradas, la lista de cierre y la referencia de pantallas.
              </p>
              <Button
                type="button"
                size="sm"
                onClick={handleDownloadPdf}
                disabled={isGeneratingPdf}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white text-xs h-8"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" />
                {isGeneratingPdf ? "Generando PDF..." : "Descargar Manual en PDF"}
              </Button>
            </div>
          </aside>

          {/* Columna Derecha: Pasos detallados, Lista de cierre y Referencia */}
          <main className="lg:col-span-8 space-y-8">
            {/* Guías paso a paso por fase */}
            {SETUP_PHASES.map((phase) => {
              const steps = filteredSteps.filter((s) => s.phaseId === phase.id)
              if (steps.length === 0) return null

              return (
                <div key={phase.id} className="space-y-6">
                  <div className="rounded-xl border border-slate-300 bg-slate-900 px-5 py-3.5 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <span className="text-xs uppercase tracking-wider text-blue-300 font-bold">
                        {phase.code} · {phase.stepRange}
                      </span>
                      <h3 className="text-lg font-bold text-white">{phase.title}</h3>
                    </div>
                    <p className="text-xs text-slate-300">{phase.subtitle}</p>
                  </div>

                  {steps.map((step) => (
                    <article
                      key={step.id}
                      id={step.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-5 scroll-mt-24"
                    >
                      {/* Encabezado del paso */}
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-slate-100">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-md bg-blue-600 text-white font-bold text-xs">
                              Paso {step.stepNumber} de 16
                            </span>
                            <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 text-xs">
                              {step.phaseTitle}
                            </Badge>
                          </div>
                          <h4 className="text-xl font-bold text-slate-900">
                            Paso {step.stepNumber}. {step.title}
                          </h4>
                        </div>

                        <div className="inline-flex items-center px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-mono text-xs border border-slate-200 self-start">
                          {step.route}
                        </div>
                      </div>

                      {/* Ficha rápida: Dónde / Para qué / Necesita antes */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs">
                        <div>
                          <span className="font-bold text-slate-800 block mb-0.5">Dónde</span>
                          <span className="text-slate-700">{step.where}</span>
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 block mb-0.5">Para qué</span>
                          <span className="text-slate-700">{step.purpose}</span>
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 block mb-0.5">Necesita antes</span>
                          <span className="text-slate-700">{step.needsBefore}</span>
                        </div>
                      </div>

                      {/* Capturas numeradas interactivas */}
                      <SetupStepScreenshotsGallery
                        stepNumber={step.stepNumber}
                        stepTitle={step.title}
                        screenshots={step.screenshots}
                      />

                      {/* Procedimientos */}
                      <div className="space-y-4">
                        {step.procedures.map((proc, pIdx) => (
                          <div
                            key={pIdx}
                            className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                          >
                            {proc.title && (
                              <h5 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                                {proc.title}
                              </h5>
                            )}
                            <ol className="space-y-2.5">
                              {proc.items.map((item, iIdx) => (
                                <li
                                  key={iIdx}
                                  className="flex items-start gap-2.5 text-sm text-slate-800 leading-relaxed"
                                >
                                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-bold text-xs mt-0.5">
                                    {iIdx + 1}
                                  </span>
                                  <span>{renderStepTextWithMarkers(item)}</span>
                                </li>
                              ))}
                            </ol>
                          </div>
                        ))}
                      </div>

                      {/* Compruebe y Tenga en cuenta */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2">
                          <h5 className="text-xs font-bold uppercase tracking-wider text-emerald-900 flex items-center gap-1.5">
                            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                            Compruebe
                          </h5>
                          <ul className="space-y-1.5 text-xs text-emerald-950 leading-relaxed">
                            {step.checkResult.map((chk, cIdx) => (
                              <li key={cIdx} className="flex items-start gap-1.5">
                                <span className="text-emerald-700 font-bold">•</span>
                                <span>{renderStepTextWithMarkers(chk)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2">
                          <h5 className="text-xs font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                            <AlertCircle className="h-4 w-4 text-amber-700 shrink-0" />
                            Tenga en cuenta
                          </h5>
                          <ul className="space-y-1.5 text-xs text-amber-950 leading-relaxed">
                            {step.keepInMind.map((tip, tIdx) => (
                              <li key={tIdx} className="flex items-start gap-1.5">
                                <span className="text-amber-700 font-bold">•</span>
                                <span>{renderStepTextWithMarkers(tip)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )
            })}

            {filteredSteps.length === 0 && selectedFilter !== "referencia" && (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No se encontraron pasos de configuración que coincidan con «{searchTerm}».
              </div>
            )}

            {/* Lista de cierre interactiva */}
            {selectedFilter !== "referencia" && (
              <section
                id="lista-cierre"
                className="rounded-2xl border-2 border-emerald-200 bg-white p-5 sm:p-6 shadow-xs space-y-4 scroll-mt-24"
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-emerald-100">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
                      <ListChecks className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-base sm:text-lg font-bold text-slate-900">
                        Lista de cierre de la entidad
                      </h3>
                      <p className="text-xs text-slate-600">
                        Marque cada punto al terminar para confirmar que el cliente quedó listo para operar.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Badge className="bg-emerald-600 text-white text-xs">
                      {completedChecklistCount} de {CLOSING_CHECKLIST_ITEMS.length} completados
                    </Badge>
                    {completedChecklistCount > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetChecklist}
                        className="h-7 px-2.5 text-xs text-slate-700"
                      >
                        <RotateCcw className="h-3.5 w-3.5 mr-1" />
                        Reiniciar
                      </Button>
                    )}
                  </div>
                </div>

                {/* Barra de progreso */}
                <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        (completedChecklistCount / CLOSING_CHECKLIST_ITEMS.length) * 100
                      )}%`,
                    }}
                  />
                </div>

                <div className="space-y-2">
                  {CLOSING_CHECKLIST_ITEMS.map((item) => {
                    const checked = Boolean(checkedItems[item.id])
                    return (
                      <label
                        key={item.id}
                        className={cn(
                          "flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition-colors",
                          checked
                            ? "border-emerald-300 bg-emerald-50/70"
                            : "border-slate-200 bg-slate-50/40 hover:bg-slate-50"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleChecklistItem(item.id)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={cn(
                                "text-sm font-semibold",
                                checked ? "text-emerald-950 line-through" : "text-slate-900"
                              )}
                            >
                              {item.label}
                            </span>
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                              Paso {item.stepRef}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-0.5">{item.detail}</p>
                        </div>
                        {checked && (
                          <CheckSquare className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                        )}
                      </label>
                    )
                  })}
                </div>
              </section>
            )}

            {/* Referencia de pantallas (vistas de consulta y operación diaria) */}
            {filteredReferenceSections.length > 0 && (
              <section id="referencia-pantallas" className="space-y-6 pt-4 scroll-mt-24">
                <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-2xs">
                  <div className="flex items-center gap-2 text-blue-700 text-xs font-bold uppercase tracking-wider mb-1">
                    <Layers className="h-4 w-4" />
                    Referencia de pantallas
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">
                    Pantallas de consulta y operación diaria
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Una vez terminada la configuración inicial, estas son las vistas que el equipo
                    usa en la operación cotidiana del sistema.
                  </p>
                </div>

                {filteredReferenceSections.map((sec, idx) => (
                  <div
                    key={sec.id}
                    id={`sec-${sec.id}`}
                    className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-5 scroll-mt-24"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-slate-100">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white font-mono text-[10px] font-bold">
                            PANTALLA {(idx + 1).toString().padStart(2, "0")}
                          </span>
                          <Badge
                            variant="secondary"
                            className={cn(
                              "text-[10px] font-semibold uppercase tracking-wider",
                              sec.category === "global" && "bg-purple-50 text-purple-800 border-purple-200",
                              sec.category === "operativa" && "bg-blue-50 text-blue-800 border-blue-200",
                              sec.category === "sst_bienestar" && "bg-emerald-50 text-emerald-800 border-emerald-200"
                            )}
                          >
                            {sec.category === "global" ? "Administración Global" : "Entidad Operativa"}
                          </Badge>
                        </div>
                        <h4 className="text-xl font-bold text-slate-900">{sec.title}</h4>
                        <p className="text-xs text-slate-600">{sec.subtitle}</p>
                      </div>

                      {sec.route && (
                        <div className="inline-flex items-center px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-mono text-xs border border-slate-200">
                          {sec.route}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs">
                      <div className="space-y-1">
                        <span className="font-semibold text-slate-800 block">Para qué sirve:</span>
                        <p className="text-slate-700 leading-relaxed">{sec.purpose}</p>
                      </div>
                      <div className="space-y-1">
                        <span className="font-semibold text-slate-800 block">Quién accede:</span>
                        <p className="text-slate-700">{sec.rolesAllowed.join(", ")}</p>
                        <p className="text-slate-500 font-mono text-[11px] break-words">
                          Permisos: {sec.permissionsRequired.join(", ")}
                        </p>
                      </div>
                    </div>

                    <ManualViewWireframe section={sec} />

                    <div className="space-y-2.5">
                      <h5 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                        Elementos de la pantalla
                      </h5>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {sec.keyElements.map((elem, eidx) => (
                          <div
                            key={eidx}
                            className="p-3 rounded-lg border border-slate-200 bg-white"
                          >
                            <span className="font-semibold text-xs text-blue-700 block">
                              {elem.name}
                            </span>
                            <p className="text-xs text-slate-600 mt-0.5">{elem.description}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {sec.workflows.length > 0 && (
                      <div className="space-y-3">
                        <h5 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                          Uso paso a paso
                        </h5>
                        {sec.workflows.map((wf, widx) => (
                          <div
                            key={widx}
                            className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2.5"
                          >
                            <h6 className="font-semibold text-xs text-slate-900">{wf.title}</h6>
                            <ol className="space-y-1.5 pl-3 border-l-2 border-blue-200">
                              {wf.steps.map((st, sidx) => (
                                <li key={sidx} className="text-xs text-slate-700 leading-relaxed">
                                  <span className="font-bold text-blue-700 mr-1.5">{sidx + 1}.</span>
                                  {st}
                                </li>
                              ))}
                            </ol>
                          </div>
                        ))}
                      </div>
                    )}

                    {sec.businessRules.length > 0 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-1.5">
                        <h6 className="font-semibold text-xs text-amber-900 flex items-center gap-1.5">
                          <Shield className="h-4 w-4 text-amber-700" />
                          Reglas importantes
                        </h6>
                        <ul className="space-y-1 pl-4 list-disc text-xs text-amber-950">
                          {sec.businessRules.map((br, bidx) => (
                            <li key={bidx}>{br}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ))}
              </section>
            )}
          </main>
        </div>

        {/* Roles y Glosario */}
        <section
          id="glosario"
          className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8 space-y-6 scroll-mt-24"
        >
          <div className="space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <Shield className="h-5 w-5 text-blue-600" />
              <div>
                <h3 className="text-lg font-bold text-slate-900">Roles principales en SiteCorp</h3>
                <p className="text-xs text-slate-600">
                  Separación entre Administración Global y operación dentro de cada entidad
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {ROLES_MATRIX.map((role, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs text-slate-900">{role.roleName}</span>
                    <Badge variant="outline" className="text-[10px] bg-white">
                      {role.tier}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{role.description}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4 pt-2">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <HelpCircle className="h-5 w-5 text-blue-600" />
              <div>
                <h3 className="text-lg font-bold text-slate-900">Glosario de términos clave</h3>
                <p className="text-xs text-slate-600">
                  Definiciones prácticas utilizadas a lo largo de esta guía
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {GLOSSARY_TERMS.map((term, tidx) => (
                <div
                  key={tidx}
                  className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40 space-y-1"
                >
                  <span className="font-bold text-xs text-blue-900 block">{term.term}</span>
                  <p className="text-xs text-slate-700 leading-relaxed">{term.definition}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="text-xs text-slate-500">
              © 2026 SiteCorp · Versión {MANUAL_METADATA.version} ({MANUAL_METADATA.editionDate})
            </div>
            <Button
              type="button"
              size="sm"
              onClick={handleDownloadPdf}
              disabled={isGeneratingPdf}
              className="bg-blue-600 hover:bg-blue-700 text-white text-xs h-9 px-4"
            >
              <Download className="h-4 w-4 mr-2" />
              {isGeneratingPdf ? "Generando PDF..." : "Descargar Manual Completo en PDF"}
            </Button>
          </div>
        </section>
      </div>
    </div>
  )
}

export default UserManualPage
