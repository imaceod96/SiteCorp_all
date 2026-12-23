import * as React from "react"
import { Dialog, DialogContent, DialogTitle } from "@/shared/components/ui/dialog"
import { ZoomIn, ImageOff } from "lucide-react"
import type { EntityScreenshotItem } from "../../domain/entity-manual-types"
import { EntityManualRichText } from "./EntityManualRichText"

interface SingleScreenshotCardProps {
  item: EntityScreenshotItem
  onNavigate?: (chapterNumber: number, guideId?: string) => void
  compact?: boolean
}

const SingleScreenshotCard: React.FC<SingleScreenshotCardProps> = ({
  item,
  onNavigate,
  compact = false,
}) => {
  const [zoomOpen, setZoomOpen] = React.useState(false)
  const [hasError, setHasError] = React.useState(false)

  return (
    <>
      <figure className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs flex flex-col">
        {!hasError ? (
          <button
            type="button"
            onClick={() => setZoomOpen(true)}
            className="group relative block w-full bg-slate-100 text-left focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-zoom-in"
            aria-label={`Ampliar captura: ${item.alt}`}
          >
            <img
              src={item.src}
              alt={item.alt}
              loading="lazy"
              onError={() => setHasError(true)}
              className={
                compact
                  ? "w-full h-auto max-h-[340px] object-contain mx-auto bg-white"
                  : "w-full h-auto max-h-[460px] object-contain mx-auto bg-white"
              }
            />
            <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-md bg-slate-900/85 px-2.5 py-1 text-[11px] font-medium text-white opacity-90 group-hover:opacity-100 shadow-xs transition-opacity">
              <ZoomIn className="h-3.5 w-3.5" />
              Ampliar
            </span>
          </button>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 py-10 px-4 bg-slate-50 text-slate-500 text-xs">
            <ImageOff className="h-5 w-5" />
            <span>No se pudo cargar la captura ({item.alt}).</span>
          </div>
        )}

        {item.caption && (
          <figcaption className="border-t border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 leading-relaxed">
            <EntityManualRichText text={item.caption} onNavigate={onNavigate} />
          </figcaption>
        )}
      </figure>

      <Dialog open={zoomOpen} onOpenChange={setZoomOpen}>
        <DialogContent className="sm:max-w-5xl w-[95vw] p-3 sm:p-5 bg-white">
          <DialogTitle className="text-sm font-semibold text-slate-900 pr-6">
            {item.alt}
          </DialogTitle>
          <div className="mt-2 max-h-[78dvh] overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-1">
            <img
              src={item.src}
              alt={item.alt}
              className="w-full h-auto object-contain mx-auto"
            />
          </div>
          {item.caption && (
            <p className="text-xs text-slate-700 leading-relaxed pt-1">
              <EntityManualRichText text={item.caption} onNavigate={onNavigate} />
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

interface EntityScreenshotViewerProps {
  screenshots: EntityScreenshotItem[]
  onNavigate?: (chapterNumber: number, guideId?: string) => void
}

export const EntityScreenshotViewer: React.FC<EntityScreenshotViewerProps> = ({
  screenshots,
  onNavigate,
}) => {
  if (screenshots.length === 0) return null

  if (screenshots.length === 1) {
    return (
      <div className="my-1">
        <SingleScreenshotCard item={screenshots[0]} onNavigate={onNavigate} />
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 my-1 items-start">
      {screenshots.map((item, idx) => (
        <SingleScreenshotCard
          key={`${item.src}-${idx}`}
          item={item}
          onNavigate={onNavigate}
          compact
        />
      ))}
    </div>
  )
}
