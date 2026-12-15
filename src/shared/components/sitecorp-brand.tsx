import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Identidad visual oficial de SiteCorp.
 *
 * Esta es la ÚNICA implementación de la marca: cualquier layout o pantalla debe
 * reutilizarla en lugar de repetir el logo.
 *
 * Variante `full`: logotipo completo oficial a color («SITECORP · Servicios de Capital Humano»).
 * Variante `isotype`: isotipo oficial a color (Rr Hh) para espacios reducidos.
 */
const SITECORP_BRAND = {
  /** Isotipo oficial a color (símbolo Rr Hh sin texto). Recurso principal en UI compacta. */
  isotype: "/brand/isotipo-sitecorp.png?v=20261215",
  /** Logo completo oficial a color (isotipo + nombre y subtítulo). */
  full: "/assets/aistudio/Logo_Sitecorp_sin_MIPYME_transparente_01dd5b2d.png",
} as const

export type SiteCorpBrandVariant = "full" | "isotype"

// Alturas que conservan la proporción original (object-contain + width auto).
const VARIANT_HEIGHT: Record<SiteCorpBrandVariant, { sm: string; md: string; lg: string }> = {
  // El logo completo es 1614 × 1239 (~1.30:1): con object-contain + width auto
  // conserva su proporción exacta.
  full: { sm: "h-12", md: "h-16", lg: "h-24 sm:h-28" },
  isotype: { sm: "h-9", md: "h-10", lg: "h-16 sm:h-20" },
}

export interface SiteCorpBrandProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  variant?: SiteCorpBrandVariant
  size?: "sm" | "md" | "lg"
}

export function SiteCorpBrand({
  variant = "isotype",
  size = "sm",
  alt = "SiteCorp",
  className,
  ...props
}: SiteCorpBrandProps) {
  return (
    <img
      src={SITECORP_BRAND[variant]}
      alt={alt}
      draggable={false}
      className={cn("w-auto max-w-full object-contain select-none", VARIANT_HEIGHT[variant][size], className)}
      {...props}
    />
  )
}

export default SiteCorpBrand
