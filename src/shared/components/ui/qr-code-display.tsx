import * as React from "react"
import { buildQrSvgPath, encodeQrMatrix } from "@/shared/lib/qr-code"
import { cn } from "@/lib/utils"

interface QrCodeDisplayProps {
  value: string
  size?: number
  quietZone?: number
  className?: string
  label?: string
}

/**
 * Renderiza el código QR en SVG vectorial usando exclusivamente el motor propio local.
 */
export const QrCodeDisplay: React.FC<QrCodeDisplayProps> = ({
  value,
  size = 220,
  quietZone = 4,
  className,
  label = "Código QR de autoregistro de candidatos",
}) => {
  const { viewBoxSize, pathData } = React.useMemo(() => {
    const matrix = encodeQrMatrix(value)
    return {
      viewBoxSize: matrix.size + quietZone * 2,
      pathData: buildQrSvgPath(matrix, quietZone),
    }
  }, [value, quietZone])

  return (
    <div
      className={cn(
        "inline-flex items-center justify-center rounded-xl border border-border bg-white p-3",
        className
      )}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
        width={size}
        height={size}
        shapeRendering="crispEdges"
        role="img"
        aria-label={label}
        className="block h-auto w-full max-w-full"
      >
        <rect width={viewBoxSize} height={viewBoxSize} fill="#FFFFFF" />
        <path d={pathData} fill="#111827" />
      </svg>
    </div>
  )
}
