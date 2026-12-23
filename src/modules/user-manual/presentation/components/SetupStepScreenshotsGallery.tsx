import * as React from "react"
import { Camera, ChevronLeft, ChevronRight, Maximize2 } from "lucide-react"
import { Button } from "@/shared/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog"
import { cn } from "@/lib/utils"
import { type SetupScreenshot } from "../../domain/manual-data"

interface SetupStepScreenshotsGalleryProps {
  stepNumber: number
  stepTitle: string
  screenshots: SetupScreenshot[]
}

export const SetupStepScreenshotsGallery: React.FC<SetupStepScreenshotsGalleryProps> = ({
  stepNumber,
  stepTitle,
  screenshots,
}) => {
  const [activeIndex, setActiveIndex] = React.useState(0)
  const [modalOpen, setModalOpen] = React.useState(false)

  React.useEffect(() => {
    setActiveIndex(0)
  }, [stepNumber])

  if (!screenshots || screenshots.length === 0) return null

  const active = screenshots[activeIndex] ?? screenshots[0]

  const goPrev = () => {
    setActiveIndex((prev) => (prev === 0 ? screenshots.length - 1 : prev - 1))
  }

  const goNext = () => {
    setActiveIndex((prev) => (prev === screenshots.length - 1 ? 0 : prev + 1))
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
      {/* Barra superior estilo ventana */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100 px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Camera className="h-4 w-4 text-blue-600 shrink-0" />
          <span className="text-xs font-semibold text-slate-800 truncate">
            Captura {active.code} · {active.title}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {screenshots.length > 1 && (
            <span className="text-[11px] font-medium text-slate-600 px-2 py-0.5 rounded bg-white border border-slate-200">
              {activeIndex + 1} de {screenshots.length}
            </span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setModalOpen(true)}
            className="h-7 px-2 text-xs text-slate-700 hover:text-slate-950 hover:bg-slate-200/70"
          >
            <Maximize2 className="h-3.5 w-3.5 mr-1" />
            Ampliar
          </Button>
        </div>
      </div>

      {/* Selector de pestañas cuando el paso tiene varias capturas */}
      {screenshots.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-3.5 py-2">
          {screenshots.map((shot, idx) => (
            <button
              key={shot.code}
              type="button"
              onClick={() => setActiveIndex(idx)}
              className={cn(
                "px-2.5 py-1 rounded-md text-xs font-medium transition-colors text-left",
                idx === activeIndex
                  ? "bg-blue-600 text-white shadow-sm"
                  : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
              )}
            >
              {shot.code}
            </button>
          ))}
        </div>
      )}

      {/* Imagen principal */}
      <div className="relative group bg-slate-100/70 p-2.5 sm:p-4 flex items-center justify-center">
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="relative w-full rounded-lg overflow-hidden border border-slate-200 bg-white shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
          aria-label={`Ampliar captura ${active.code}`}
        >
          <img
            src={active.imagePath}
            alt={`Paso ${stepNumber}: ${active.title}`}
            loading="lazy"
            className="w-full h-auto object-contain max-h-[460px] mx-auto"
          />
          <span className="pointer-events-none absolute bottom-3 right-3 bg-slate-900/85 text-white text-xs font-medium px-3 py-1.5 rounded-md shadow flex items-center gap-1.5 opacity-90 group-hover:opacity-100 transition-opacity">
            <Maximize2 className="h-3.5 w-3.5" />
            Clic para ampliar
          </span>
        </button>
      </div>

      {/* Pie de captura y leyenda de marcadores rojos */}
      <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-3 space-y-2.5">
        <p className="text-xs text-slate-700 leading-relaxed">{active.caption}</p>

        {active.markers.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {active.markers.map((marker) => (
              <div
                key={`${active.code}-${marker.number}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800"
              >
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full bg-red-600 text-white font-bold text-[11px]">
                  {marker.number}
                </span>
                <span>{marker.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal de ampliación con navegación entre capturas del paso */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-6xl p-3 bg-slate-950 border-slate-800 text-white">
          <DialogHeader className="px-2 py-2 border-b border-slate-800">
            <DialogTitle className="text-sm font-semibold flex flex-wrap items-center justify-between gap-2 text-slate-100">
              <span className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-blue-400 shrink-0" />
                Paso {stepNumber} · {stepTitle} — {active.code}
              </span>
              {screenshots.length > 1 && (
                <span className="text-xs font-normal text-slate-300">
                  Captura {activeIndex + 1} de {screenshots.length}
                </span>
              )}
            </DialogTitle>
          </DialogHeader>

          <div className="relative flex items-center justify-center bg-slate-900/60 rounded-lg p-2 max-h-[75dvh] overflow-auto">
            <img
              src={active.imagePath}
              alt={`Paso ${stepNumber}: ${active.title}`}
              className="w-full h-auto rounded shadow-2xl object-contain"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-2 pt-1">
            <p className="text-xs text-slate-300">{active.caption}</p>
            {screenshots.length > 1 && (
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={goPrev}
                  className="bg-slate-900 border-slate-700 text-slate-100 hover:bg-slate-800 text-xs"
                >
                  <ChevronLeft className="h-4 w-4 mr-1" />
                  Anterior
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={goNext}
                  className="bg-slate-900 border-slate-700 text-slate-100 hover:bg-slate-800 text-xs"
                >
                  Siguiente
                  <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
