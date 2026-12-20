import * as React from "react"
import { Building2, ImagePlus, Trash2 } from "lucide-react"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { showError, showSuccess } from "@/utils/toast"
import {
  removeEntityLogoFile,
  resolveEntityLogoUrl,
  uploadEntityLogoFile,
  validateEntityLogoFile,
} from "../../infrastructure/entity-logo.repository"

interface EntityLogoManagerProps {
  entityId: string
  entityName: string
  logoStoragePath: string | null | undefined
  canManage: boolean
  onLogoChanged?: (newStoragePath: string | null) => void
}

function getEntityInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return "SC"
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return `${words[0][0]}${words[1][0]}`.toUpperCase()
}

export const EntityLogoManager: React.FC<EntityLogoManagerProps> = ({
  entityId,
  entityName,
  logoStoragePath,
  canManage,
  onLogoChanged,
}) => {
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [imgError, setImgError] = React.useState(false)

  const logoUrl = React.useMemo(
    () => resolveEntityLogoUrl(logoStoragePath),
    [logoStoragePath]
  )

  React.useEffect(() => {
    setImgError(false)
  }, [logoUrl])

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file || !entityId || busy) return

    const validationError = validateEntityLogoFile(file)
    if (validationError) {
      showError(validationError)
      return
    }

    setBusy(true)
    try {
      const nextPath = await uploadEntityLogoFile(entityId, file, logoStoragePath)
      onLogoChanged?.(nextPath)
      showSuccess("Logotipo de la entidad actualizado.")
    } catch (err) {
      showError(err instanceof Error ? err.message : "No se pudo subir el logotipo.")
    } finally {
      setBusy(false)
    }
  }

  const handleRemove = async () => {
    if (!entityId || !logoStoragePath || busy) return
    setBusy(true)
    try {
      await removeEntityLogoFile(entityId, logoStoragePath)
      onLogoChanged?.(null)
      showSuccess("Logotipo eliminado.")
    } catch (err) {
      showError(err instanceof Error ? err.message : "No se pudo eliminar el logotipo.")
    } finally {
      setBusy(false)
    }
  }

  const hasVisibleLogo = Boolean(logoUrl) && !imgError

  return (
    <div className="rounded-xl border border-border bg-sitecorp-background/60 p-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-white p-1.5">
            {hasVisibleLogo && logoUrl ? (
              <img
                src={logoUrl}
                alt={`Logotipo de ${entityName || "la entidad"}`}
                className="h-full w-full object-contain"
                onError={() => setImgError(true)}
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center rounded-lg bg-sitecorp-primary/10 text-sitecorp-primary">
                <Building2 className="h-5 w-5" />
                <span className="mt-0.5 text-[10px] font-bold tracking-wider">
                  {getEntityInitials(entityName)}
                </span>
              </div>
            )}
          </div>

          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold text-ink">Logotipo de la entidad</p>
            <p className="text-xs text-muted-foreground">
              PNG, JPG o WebP (máx. 5 MB). Se mostrará en el encabezado del formulario público de
              autoregistro de candidatos.
            </p>
          </div>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={inputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handleFileChange}
              disabled={busy}
            />
            <SiteCorpButton
              type="button"
              variant="outline"
              size="sm"
              className="whitespace-nowrap shrink-0"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
            >
              <ImagePlus className="mr-2 h-4 w-4" />
              {busy
                ? "Procesando..."
                : logoStoragePath
                  ? "Cambiar logotipo"
                  : "Subir logotipo"}
            </SiteCorpButton>

            {logoStoragePath && (
              <SiteCorpButton
                type="button"
                variant="outline"
                size="sm"
                className="whitespace-nowrap shrink-0 text-destructive hover:text-destructive"
                onClick={handleRemove}
                disabled={busy}
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Quitar
              </SiteCorpButton>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
