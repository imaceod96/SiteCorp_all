import * as React from "react"
import { getChapterForGuide } from "../../domain/entity-manual-data"

interface EntityManualRichTextProps {
  text: string
  onNavigate?: (chapterNumber: number, guideId?: string) => void
}

/**
 * Formatea negritas (**texto**), código (`texto`), marcadores rojos de capturas ([1])
 * y convierte referencias cruzadas (por ejemplo «4.4», «15.6» o «capítulo 15») en enlaces navegables.
 */
export const EntityManualRichText: React.FC<EntityManualRichTextProps> = ({
  text,
  onNavigate,
}) => {
  const tokens = React.useMemo(() => {
    const pattern =
      /(\*\*[^*]+\*\*|`[^`]+`|\[[0-9]{1,2}\]|cap[íi]tulos?\s+\d+(?:\s+y\s+\d+)?|(?<![\d/.,])\b\d{1,2}\.\d{1,2}\b(?![\d]))/gi
    return text.split(pattern)
  }, [text])

  return (
    <>
      {tokens.map((part, idx) => {
        if (!part) return null

        // Negritas **...**
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return (
            <strong key={idx} className="font-semibold text-slate-900">
              {part.slice(2, -2)}
            </strong>
          )
        }

        // Código inline `...`
        if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
          return (
            <code
              key={idx}
              className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.88em] text-slate-800 border border-slate-200"
            >
              {part.slice(1, -1)}
            </code>
          )
        }

        // Marcador numérico rojo [1], [12]
        const markerMatch = part.match(/^\[([0-9]{1,2})\]$/)
        if (markerMatch) {
          return (
            <span
              key={idx}
              className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 mx-0.5 rounded-full bg-red-600 text-white font-bold text-[11px] leading-none align-middle shadow-2xs"
            >
              {markerMatch[1]}
            </span>
          )
        }

        // Referencia a capítulos: «capítulos 9 y 10» o «capítulo 15»
        const chaptersMatch = part.match(/^cap[íi]tulos?\s+(\d+)(?:\s+y\s+(\d+))?$/i)
        if (chaptersMatch && onNavigate) {
          const firstChapter = Number(chaptersMatch[1])
          const secondChapter = chaptersMatch[2] ? Number(chaptersMatch[2]) : null
          if (firstChapter >= 1 && firstChapter <= 19) {
            return (
              <React.Fragment key={idx}>
                <span>{secondChapter ? "capítulos " : "capítulo "}</span>
                <button
                  type="button"
                  onClick={() => onNavigate(firstChapter)}
                  className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 cursor-pointer"
                >
                  {firstChapter}
                </button>
                {secondChapter && secondChapter >= 1 && secondChapter <= 19 && (
                  <>
                    <span> y </span>
                    <button
                      type="button"
                      onClick={() => onNavigate(secondChapter)}
                      className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 cursor-pointer"
                    >
                      {secondChapter}
                    </button>
                  </>
                )}
              </React.Fragment>
            )
          }
        }

        // Referencia exacta a una guía X.Y (ej. 4.4, 15.6)
        if (/^\d{1,2}\.\d{1,2}$/.test(part) && onNavigate) {
          const targetChapter = getChapterForGuide(part)
          if (targetChapter !== null) {
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onNavigate(targetChapter, part)}
                className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 cursor-pointer"
                title={`Ir a ${part}`}
              >
                {part}
              </button>
            )
          }
        }

        return <React.Fragment key={idx}>{part}</React.Fragment>
      })}
    </>
  )
}
