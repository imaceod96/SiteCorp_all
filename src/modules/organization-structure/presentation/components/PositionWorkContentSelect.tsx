import * as React from "react"
import { Link } from "react-router-dom"
import { Info, Loader2 } from "lucide-react"
import { Label } from "@/shared/components/ui/label"
import { SiteCorpSelect } from "@/shared/components/ui/sitecorp-select"
import { SelectItem } from "@/shared/components/ui/select"
import {
  fetchPositionActiveWorkContents,
  type PositionWorkContentOption,
} from "../../infrastructure/position-work-contents.repository"

export interface PositionWorkContentSelectProps {
  positionId: string
  value: string
  onChange: (id: string, option: PositionWorkContentOption | null) => void
  disabled?: boolean
  label?: string
  id?: string
}

/**
 * Selector reutilizable de «Funciones / contenido de trabajo» filtrado por puesto.
 *
 * Comportamiento determinista:
 *  - Sin puesto seleccionado: permanece deshabilitado indicando elegir un puesto.
 *  - 0 perfiles activos: muestra un aviso claro no bloqueante y permite continuar sin selección.
 *  - 1 perfil activo: se preselecciona automáticamente y muestra su vista previa.
 *  - 2+ perfiles activos: permite elegir cualquiera de los perfiles configurados para el puesto.
 */
export const PositionWorkContentSelect: React.FC<PositionWorkContentSelectProps> = ({
  positionId,
  value,
  onChange,
  disabled = false,
  label = "Funciones / contenido de trabajo",
  id = "position-work-content-select",
}) => {
  const [options, setOptions] = React.useState<PositionWorkContentOption[]>([])
  const [loading, setLoading] = React.useState(false)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [showPreview, setShowPreview] = React.useState(false)

  const onChangeRef = React.useRef(onChange)
  onChangeRef.current = onChange
  const valueRef = React.useRef(value)
  valueRef.current = value

  React.useEffect(() => {
    setShowPreview(false)
    if (!positionId) {
      setOptions([])
      setLoadError(null)
      setLoading(false)
      if (valueRef.current) {
        onChangeRef.current("", null)
      }
      return
    }

    let cancelled = false
    setLoading(true)
    setLoadError(null)

    fetchPositionActiveWorkContents(positionId)
      .then((rows) => {
        if (cancelled) return
        setOptions(rows)

        if (rows.length === 0) {
          if (valueRef.current !== "") {
            onChangeRef.current("", null)
          }
          return
        }

        const existingMatch = rows.find((item) => item.id === valueRef.current)
        if (existingMatch) {
          onChangeRef.current(existingMatch.id, existingMatch)
          return
        }

        if (rows.length === 1) {
          onChangeRef.current(rows[0].id, rows[0])
        } else {
          onChangeRef.current("", null)
        }
      })
      .catch((err) => {
        if (cancelled) return
        setOptions([])
        setLoadError(
          err instanceof Error
            ? err.message
            : "No se pudieron cargar las funciones configuradas para este puesto."
        )
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [positionId])

  const selectedOption = options.find((item) => item.id === value) ?? null

  if (!positionId) {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>{label}</Label>
        <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          Selecciona un puesto para elegir las funciones correspondientes.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        {!loading && options.length > 0 && (
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {options.length === 1
              ? "1 perfil configurado"
              : `${options.length} perfiles disponibles`}
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Cargando funciones del puesto...</span>
        </div>
      ) : loadError ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {loadError}
        </p>
      ) : options.length === 0 ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-300/70 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div className="space-y-1">
            <p className="font-medium">
              Este puesto aún no tiene Funciones / contenido de trabajo configuradas.
            </p>
            <p className="text-amber-800/90">
              Puedes continuar sin seleccionarlas ahora y configurarlas luego en{" "}
              <Link
                to={`/settings/work-contents?positionId=${positionId}`}
                className="font-medium underline underline-offset-2 hover:text-amber-950"
              >
                Ajustes · Funciones / contenido de trabajo
              </Link>
              .
            </p>
          </div>
        </div>
      ) : (
        <>
          <SiteCorpSelect
            value={value || "__none__"}
            onValueChange={(next) => {
              if (next === "__none__") {
                onChange("", null)
                return
              }
              const found = options.find((item) => item.id === next) ?? null
              onChange(found ? found.id : "", found)
            }}
            disabled={disabled}
          >
            {options.length > 1 && (
              <SelectItem value="__none__">Seleccionar funciones del puesto...</SelectItem>
            )}
            {options.map((opt) => (
              <SelectItem key={opt.id} value={opt.id}>
                {opt.name}
              </SelectItem>
            ))}
          </SiteCorpSelect>

          {selectedOption && (
            <div className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-ink">{selectedOption.name}</span>
                <button
                  type="button"
                  onClick={() => setShowPreview((prev) => !prev)}
                  className="font-medium text-sitecorp-primary hover:underline whitespace-nowrap shrink-0"
                >
                  {showPreview ? "Ocultar contenido" : "Ver contenido"}
                </button>
              </div>
              {showPreview ? (
                <p className="mt-1.5 whitespace-pre-line text-muted-foreground">
                  {selectedOption.work_content}
                </p>
              ) : (
                <p className="mt-1 line-clamp-2 text-muted-foreground">
                  {selectedOption.work_content}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
