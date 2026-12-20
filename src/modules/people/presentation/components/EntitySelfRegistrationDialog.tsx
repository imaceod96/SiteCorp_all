import * as React from "react"
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  QrCode,
  RefreshCw,
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/components/ui/alert-dialog"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { SiteCorpLoading } from "@/shared/components/ui/sitecorp-loading"
import { Switch } from "@/shared/components/ui/switch"
import { QrCodeDisplay } from "@/shared/components/ui/qr-code-display"
import { renderQrPngBlob, renderQrSvgMarkup } from "@/shared/lib/qr-code"
import { showError, showSuccess } from "@/utils/toast"
import {
  buildSelfRegistrationPublicUrl,
  getCachedEntitySelfRegistrationLink,
  getOrCreateEntitySelfRegistrationLink,
  regenerateEntitySelfRegistrationToken,
  setEntitySelfRegistrationActive,
  type EntitySelfRegistrationLink,
} from "../../infrastructure/self-registration.repository"

interface EntitySelfRegistrationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  entityId: string
  entityName: string
  canManage: boolean
}

function sanitizeDownloadBaseName(entityName: string): string {
  const clean = entityName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return clean || "entidad"
}

export const EntitySelfRegistrationDialog: React.FC<
  EntitySelfRegistrationDialogProps
> = ({ open, onOpenChange, entityId, entityName, canManage }) => {
  const [link, setLink] = React.useState<EntitySelfRegistrationLink | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [toggling, setToggling] = React.useState(false)
  const [regenerating, setRegenerating] = React.useState(false)
  const [confirmRegenerateOpen, setConfirmRegenerateOpen] = React.useState(false)
  const [copied, setCopied] = React.useState(false)
  const [downloadingPng, setDownloadingPng] = React.useState(false)

  const loadLink = React.useCallback(async () => {
    if (!entityId || !open) return
    const cached = getCachedEntitySelfRegistrationLink(entityId)
    if (cached) {
      setLink(cached)
      setLoading(false)
    } else {
      setLoading(true)
    }
    setError(null)
    try {
      const data = await getOrCreateEntitySelfRegistrationLink(entityId)
      setLink(data)
    } catch (err) {
      if (!cached) {
        setError(
          err instanceof Error
            ? err.message
            : "No se pudo cargar el enlace de autoregistro."
        )
      }
    } finally {
      setLoading(false)
    }
  }, [entityId, open])

  React.useEffect(() => {
    if (open) {
      setCopied(false)
      void loadLink()
    }
  }, [open, loadLink])

  const publicUrl = React.useMemo(
    () => (link?.token ? buildSelfRegistrationPublicUrl(link.token) : ""),
    [link?.token]
  )

  const handleToggleActive = async (checked: boolean) => {
    if (!entityId || !canManage || toggling) return
    setToggling(true)
    try {
      const updated = await setEntitySelfRegistrationActive(entityId, checked)
      setLink(updated)
      showSuccess(
        checked
          ? "Enlace de autoregistro activado."
          : "Enlace de autoregistro pausado."
      )
    } catch (err) {
      showError(
        err instanceof Error
          ? err.message
          : "No se pudo actualizar el estado del enlace."
      )
    } finally {
      setToggling(false)
    }
  }

  const handleRegenerate = async () => {
    if (!entityId || !canManage || regenerating) return
    setRegenerating(true)
    try {
      const updated = await regenerateEntitySelfRegistrationToken(entityId)
      setLink(updated)
      setConfirmRegenerateOpen(false)
      showSuccess("Se generó un nuevo enlace y código QR. El anterior quedó invalidado.")
    } catch (err) {
      showError(
        err instanceof Error ? err.message : "No se pudo regenerar el enlace."
      )
    } finally {
      setRegenerating(false)
    }
  }

  const handleCopyLink = async () => {
    if (!publicUrl) return
    try {
      await navigator.clipboard.writeText(publicUrl)
      setCopied(true)
      showSuccess("Enlace copiado al portapapeles.")
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      showError("No se pudo copiar automáticamente. Selecciona y copia el enlace manualmente.")
    }
  }

  const handleDownloadSvg = () => {
    if (!publicUrl) return
    try {
      const svg = renderQrSvgMarkup(publicUrl, { sizePx: 512 })
      const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = `qr-autoregistro-${sanitizeDownloadBaseName(entityName)}.svg`
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
      URL.revokeObjectURL(url)
    } catch {
      showError("No se pudo descargar el código QR en SVG.")
    }
  }

  const handleDownloadPng = async () => {
    if (!publicUrl || downloadingPng) return
    setDownloadingPng(true)
    try {
      const blob = await renderQrPngBlob(publicUrl, { sizePx: 1024 })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = `qr-autoregistro-${sanitizeDownloadBaseName(entityName)}.png`
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
      URL.revokeObjectURL(url)
    } catch {
      showError("No se pudo descargar el código QR en PNG.")
    } finally {
      setDownloadingPng(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-sitecorp-primary" />
              Enlace y código QR de autoregistro
            </DialogTitle>
            <DialogDescription>
              Comparte este enlace o código QR para que los candidatos se postulen directamente en{" "}
              <span className="font-medium text-ink">{entityName}</span>.
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <SiteCorpLoading rows={4} />
          ) : error ? (
            <div className="space-y-4">
              <SiteCorpAlert type="danger">{error}</SiteCorpAlert>
              <div className="flex justify-end">
                <SiteCorpButton variant="outline" onClick={() => void loadLink()}>
                  Reintentar
                </SiteCorpButton>
              </div>
            </div>
          ) : link ? (
            <div className="space-y-5">
              {/* Estado activo / pausado */}
              <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-sitecorp-background p-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">
                    {link.is_active ? "Enlace activo" : "Enlace pausado"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {link.is_active
                      ? "Cualquier persona con el enlace o QR puede enviar su ficha de candidato."
                      : "El formulario público mostrará que la convocatoria está pausada."}
                  </p>
                </div>
                <Switch
                  checked={link.is_active}
                  onCheckedChange={handleToggleActive}
                  disabled={!canManage || toggling || regenerating}
                  aria-label="Activar o pausar enlace de autoregistro"
                />
              </div>

              {/* QR generado localmente sin servicios externos */}
              <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-white p-4">
                <QrCodeDisplay
                  value={publicUrl}
                  size={210}
                  label={`Código QR de autoregistro de ${entityName}`}
                />
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <SiteCorpButton
                    type="button"
                    size="sm"
                    onClick={() => void handleDownloadPng()}
                    disabled={downloadingPng}
                    className="whitespace-nowrap shrink-0"
                  >
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    {downloadingPng ? "Generando..." : "Descargar PNG"}
                  </SiteCorpButton>
                  <SiteCorpButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadSvg}
                    className="whitespace-nowrap shrink-0"
                  >
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    Descargar SVG
                  </SiteCorpButton>
                </div>
              </div>

              {/* Enlace directo reutilizable */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-ink">
                  Enlace directo al formulario público
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <SiteCorpInput
                    value={publicUrl}
                    readOnly
                    onClick={(e) => e.currentTarget.select()}
                    className="font-mono text-xs"
                    aria-label="Enlace directo de autoregistro"
                  />
                  <SiteCorpButton
                    type="button"
                    variant="outline"
                    onClick={() => void handleCopyLink()}
                    className="whitespace-nowrap shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check className="mr-1.5 h-4 w-4 text-sitecorp-success" />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="mr-1.5 h-4 w-4" />
                        Copiar enlace
                      </>
                    )}
                  </SiteCorpButton>
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <p className="text-xs text-muted-foreground">
                    Enlace permanente y reutilizable por múltiples candidatos. Los registros entran
                    únicamente a esta entidad y a la Bolsa Global.
                  </p>
                  <a
                    href={publicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-sitecorp-primary hover:underline shrink-0"
                  >
                    Abrir
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              {/* Regenerar token */}
              {canManage && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                  <p className="text-xs text-muted-foreground">
                    ¿Necesitas invalidar el QR actual?
                  </p>
                  <SiteCorpButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmRegenerateOpen(true)}
                    disabled={regenerating}
                    className="whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    Regenerar enlace
                  </SiteCorpButton>
                </div>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmRegenerateOpen} onOpenChange={setConfirmRegenerateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Regenerar enlace y código QR</AlertDialogTitle>
            <AlertDialogDescription>
              Al regenerar el enlace, el código QR y la dirección web anteriores dejarán de
              funcionar de inmediato. Los candidatos que ya se hayan registrado se conservarán sin
              cambios.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={regenerating}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                void handleRegenerate()
              }}
              disabled={regenerating}
            >
              {regenerating ? "Regenerando..." : "Sí, regenerar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
