import * as React from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import {
  ArrowLeft,
  ClipboardCheck,
  Loader2,
  Pencil,
  Plus,
  Power,
  Search,
  Trash2,
} from "lucide-react"
import { useActiveEntityId, useCurrentEntity } from "@/contexts/CurrentEntityContext"
import { useEntityPermissions } from "@/modules/access-control/presentation/hooks/use-entity-permissions"
import { SiteCorpPageHeader } from "@/shared/components/ui/sitecorp-page-header"
import { SiteCorpCard } from "@/shared/components/ui/sitecorp-card"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { SiteCorpSelect } from "@/shared/components/ui/sitecorp-select"
import { SelectItem } from "@/shared/components/ui/select"
import { SiteCorpLoading } from "@/shared/components/ui/sitecorp-loading"
import { Label } from "@/shared/components/ui/label"
import { Textarea } from "@/shared/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components/ui/table"
import { showError, showSuccess } from "@/utils/toast"
import { loadStaffingConfiguration } from "../../application/staffing-configuration.queries"
import type { OrganizationArea, OrganizationJob, OrganizationPosition } from "../../domain/entities"
import {
  createPositionWorkContent,
  deletePositionWorkContent,
  fetchEntityPositionWorkContents,
  setPositionWorkContentActive,
  updatePositionWorkContent,
  type PositionWorkContentItem,
} from "../../infrastructure/position-work-contents.repository"

type StatusFilter = "ACTIVE" | "ALL" | "INACTIVE"

interface PositionSelectable {
  id: string
  name: string
  jobName: string
  areaName: string
  isActive: boolean
}

const EntitySettingsWorkContents: React.FC = () => {
  const entityId = useActiveEntityId()
  const { currentEntity } = useCurrentEntity()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { permissions, loading: permissionsLoading } = useEntityPermissions(entityId)

  const canManage = permissions.includes("staffing.manage")
  const canView = canManage || permissions.includes("staffing.view")

  const [items, setItems] = React.useState<PositionWorkContentItem[]>([])
  const [positions, setPositions] = React.useState<PositionSelectable[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const [search, setSearch] = React.useState("")
  const [positionFilter, setPositionFilter] = React.useState<string>(
    () => searchParams.get("positionId") || "ALL"
  )
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("ACTIVE")

  // Modal Crear / Editar
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [editingItem, setEditingItem] = React.useState<PositionWorkContentItem | null>(null)
  const [formPositionId, setFormPositionId] = React.useState("")
  const [formName, setFormName] = React.useState("")
  const [nameManuallyEdited, setNameManuallyEdited] = React.useState(false)
  const [formContent, setFormContent] = React.useState("")
  const [formError, setFormError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  // Confirmación de eliminación
  const [deletingItem, setDeletingItem] = React.useState<PositionWorkContentItem | null>(null)
  const [deleting, setDeleting] = React.useState(false)

  // Vista completa de contenido
  const [viewingItem, setViewingItem] = React.useState<PositionWorkContentItem | null>(null)

  const fetchData = React.useCallback(async () => {
    if (!entityId || !canView) return
    setLoading(true)
    setError(null)
    try {
      const [workContents, staffing] = await Promise.all([
        fetchEntityPositionWorkContents(entityId),
        loadStaffingConfiguration(entityId),
      ])

      const areaById = new Map<string, OrganizationArea>()
      for (const area of staffing.areas) areaById.set(area.id, area)

      const jobById = new Map<string, OrganizationJob>()
      for (const job of staffing.jobs) jobById.set(job.id, job)

      const selectablePositions: PositionSelectable[] = staffing.positions.map(
        (pos: OrganizationPosition) => {
          const job = jobById.get(pos.job_id)
          const area = job ? areaById.get(job.area_id) : undefined
          return {
            id: pos.id,
            name: pos.name,
            jobName: job?.name || "—",
            areaName: area?.name || "—",
            isActive: pos.is_active,
          }
        }
      )

      setItems(workContents)
      setPositions(selectablePositions)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudieron cargar las Funciones / contenido de trabajo."
      )
    } finally {
      setLoading(false)
    }
  }, [entityId, canView])

  React.useEffect(() => {
    if (permissionsLoading) return
    if (!canView) {
      setLoading(false)
      return
    }
    void fetchData()
  }, [permissionsLoading, canView, fetchData])

  const activePositions = React.useMemo(
    () => positions.filter((p) => p.isActive),
    [positions]
  )

  const handlePositionFilterChange = (next: string) => {
    setPositionFilter(next)
    if (next === "ALL") {
      searchParams.delete("positionId")
      setSearchParams(searchParams, { replace: true })
    } else {
      setSearchParams({ positionId: next }, { replace: true })
    }
  }

  const filteredItems = React.useMemo(() => {
    const term = search.trim().toLowerCase()
    return items.filter((item) => {
      if (statusFilter === "ACTIVE" && !item.is_active) return false
      if (statusFilter === "INACTIVE" && item.is_active) return false
      if (positionFilter !== "ALL" && item.position_id !== positionFilter) return false
      if (!term) return true
      const haystack = [
        item.name,
        item.work_content,
        item.position_name || "",
        item.job_name || "",
        item.area_name || "",
      ]
        .join(" ")
        .toLowerCase()
      return haystack.includes(term)
    })
  }, [items, search, positionFilter, statusFilter])

  const stats = React.useMemo(() => {
    const activeItems = items.filter((i) => i.is_active)
    const coveredPositionIds = new Set(activeItems.map((i) => i.position_id))
    const multiProfilePositions = new Map<string, number>()
    for (const item of activeItems) {
      multiProfilePositions.set(
        item.position_id,
        (multiProfilePositions.get(item.position_id) ?? 0) + 1
      )
    }
    const withMultiple = Array.from(multiProfilePositions.values()).filter((c) => c > 1).length
    return {
      totalActive: activeItems.length,
      coveredPositions: coveredPositionIds.size,
      totalActivePositions: activePositions.length,
      withMultiple,
    }
  }, [items, activePositions.length])

  const openCreateDialog = (preselectedPositionId?: string) => {
    if (!canManage) return
    setEditingItem(null)
    const initialPosId =
      preselectedPositionId && preselectedPositionId !== "ALL"
        ? preselectedPositionId
        : positionFilter !== "ALL"
          ? positionFilter
          : ""
    const matchedPos = activePositions.find((p) => p.id === initialPosId)
    setFormPositionId(matchedPos ? matchedPos.id : "")
    setFormName(matchedPos ? matchedPos.name : "")
    setNameManuallyEdited(false)
    setFormContent("")
    setFormError(null)
    setDialogOpen(true)
  }

  const openEditDialog = (item: PositionWorkContentItem) => {
    if (!canManage) return
    setEditingItem(item)
    setFormPositionId(item.position_id)
    setFormName(item.name)
    setNameManuallyEdited(true)
    setFormContent(item.work_content)
    setFormError(null)
    setDialogOpen(true)
  }

  const handleSelectDialogPosition = (nextPositionId: string) => {
    setFormPositionId(nextPositionId)
    if (!editingItem && !nameManuallyEdited) {
      const pos = activePositions.find((p) => p.id === nextPositionId)
      setFormName(pos ? pos.name : "")
    }
  }

  const handleSubmitDialog = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!entityId || !canManage || saving) return

    setFormError(null)
    if (!formPositionId) {
      setFormError("Debe seleccionar un puesto existente de la entidad.")
      return
    }
    if (!formName.trim()) {
      setFormError("Debe indicar un nombre para identificar estas funciones.")
      return
    }
    if (!formContent.trim()) {
      setFormError("Debe escribir la descripción de las Funciones / contenido de trabajo.")
      return
    }

    setSaving(true)
    try {
      if (editingItem) {
        await updatePositionWorkContent(editingItem.id, {
          positionId: formPositionId,
          name: formName,
          workContent: formContent,
        })
        showSuccess("Funciones / contenido de trabajo actualizadas correctamente.")
      } else {
        await createPositionWorkContent({
          organizationEntityId: entityId,
          positionId: formPositionId,
          name: formName,
          workContent: formContent,
        })
        showSuccess("Funciones / contenido de trabajo creadas correctamente.")
      }
      setDialogOpen(false)
      await fetchData()
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "No se pudo guardar el registro de Funciones / contenido de trabajo."
      )
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (item: PositionWorkContentItem) => {
    if (!canManage) return
    try {
      await setPositionWorkContentActive(item.id, !item.is_active)
      showSuccess(
        item.is_active
          ? "Perfil desactivado. Ya no aparecerá en nuevas contrataciones."
          : "Perfil reactivado correctamente."
      )
      await fetchData()
    } catch (err) {
      showError(
        err instanceof Error ? err.message : "No se pudo cambiar el estado del perfil."
      )
    }
  }

  const handleConfirmDelete = async () => {
    if (!deletingItem || !canManage || deleting) return
    setDeleting(true)
    try {
      await deletePositionWorkContent(deletingItem.id)
      showSuccess("Perfil de funciones eliminado correctamente.")
      setDeletingItem(null)
      await fetchData()
    } catch (err) {
      showError(
        err instanceof Error ? err.message : "No se pudo eliminar el perfil de funciones."
      )
    } finally {
      setDeleting(false)
    }
  }

  if (permissionsLoading) {
    return (
      <div className="space-y-6 p-4 sm:p-6">
        <SiteCorpPageHeader
          title="Funciones / contenido de trabajo"
          description="Verificando permisos de acceso..."
        />
        <SiteCorpLoading rows={4} />
      </div>
    )
  }

  if (!canView) {
    return (
      <div className="space-y-6 p-4 sm:p-6">
        <SiteCorpPageHeader
          title="Funciones / contenido de trabajo"
          description={`Catálogo de funciones por puesto de ${currentEntity?.name || "esta entidad"}`}
          actions={
            <SiteCorpButton variant="outline" onClick={() => navigate("/settings")}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Volver a Ajustes
            </SiteCorpButton>
          }
        />
        <SiteCorpAlert type="warning" title="Acceso restringido">
          No tiene permisos de configuración de plantilla para consultar las Funciones / contenido
          de trabajo de esta entidad.
        </SiteCorpAlert>
      </div>
    )
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <SiteCorpPageHeader
        title="Funciones / contenido de trabajo"
        description="Configura uno o varios perfiles de funciones para cada puesto existente y asígnalos al contratar o incorporar trabajadores."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SiteCorpButton variant="outline" onClick={() => navigate("/settings")}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Volver a Ajustes
            </SiteCorpButton>
            {canManage && (
              <SiteCorpButton
                onClick={() => openCreateDialog()}
                disabled={activePositions.length === 0}
              >
                <Plus className="mr-2 h-4 w-4" />
                Nueva función
              </SiteCorpButton>
            )}
          </div>
        }
      />

      {error && (
        <SiteCorpAlert type="danger" title="Error al cargar el catálogo">
          {error}
        </SiteCorpAlert>
      )}

      {!loading && activePositions.length === 0 && (
        <SiteCorpAlert type="warning" title="Primero configura los puestos de la plantilla">
          Para crear perfiles de Funciones / contenido de trabajo debes tener al menos un puesto
          activo creado en{" "}
          <Link to="/settings/staffing" className="font-semibold underline underline-offset-2">
            Configuración de plantilla
          </Link>
          .
        </SiteCorpAlert>
      )}

      {/* Resumen limpio sin tarjetas anidadas */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Perfiles activos</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-ink">
            {stats.totalActive}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Disponibles para selección en altas y contrataciones
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Puestos con funciones</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-ink">
            {stats.coveredPositions}{" "}
            <span className="text-sm font-normal text-muted-foreground">
              / {stats.totalActivePositions}
            </span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Puestos activos con al menos un perfil configurado
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">
            Puestos con múltiples funciones
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-sitecorp-primary">
            {stats.withMultiple}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Puestos que diferencian responsabilidades por trabajador
          </p>
        </div>
      </div>

      {/* Filtros y tabla principal */}
      <SiteCorpCard>
        <div className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div
              role="group"
              aria-label="Filtrar por estado"
              className="flex w-full sm:w-auto flex-wrap items-center gap-1 rounded-lg bg-muted p-1"
            >
              {(
                [
                  { key: "ACTIVE", label: "Activos" },
                  { key: "ALL", label: "Todos" },
                  { key: "INACTIVE", label: "Inactivos" },
                ] as { key: StatusFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`flex-1 sm:flex-none rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    statusFilter === tab.key
                      ? "bg-card text-ink shadow-sm"
                      : "text-muted-foreground hover:text-ink"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center lg:flex-1 lg:justify-end">
              <div className="w-full sm:w-64">
                <SiteCorpSelect
                  value={positionFilter}
                  onValueChange={handlePositionFilterChange}
                >
                  <SelectItem value="ALL">Todos los puestos</SelectItem>
                  {positions.map((pos) => (
                    <SelectItem key={pos.id} value={pos.id}>
                      {pos.name} · {pos.jobName}
                    </SelectItem>
                  ))}
                </SiteCorpSelect>
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <SiteCorpInput
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por nombre, puesto o función..."
                  className="pl-9"
                />
              </div>
            </div>
          </div>

          {loading ? (
            <SiteCorpLoading rows={5} />
          ) : filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <ClipboardCheck className="h-10 w-10 text-muted-foreground/60" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-ink">
                  No se encontraron perfiles de Funciones / contenido de trabajo
                </p>
                <p className="max-w-md text-xs text-muted-foreground">
                  Crea perfiles de funciones vinculados a los puestos existentes de tu entidad. Un
                  mismo puesto puede tener varios perfiles distintos según cada trabajador.
                </p>
              </div>
              {canManage && activePositions.length > 0 && (
                <SiteCorpButton onClick={() => openCreateDialog()}>
                  <Plus className="mr-2 h-4 w-4" />
                  Crear función para un puesto
                </SiteCorpButton>
              )}
            </div>
          ) : (
            <div className="w-full min-w-0 overflow-x-auto">
              <Table className="min-w-[820px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[220px]">Nombre de la función</TableHead>
                    <TableHead className="min-w-[220px]">Puesto asociado</TableHead>
                    <TableHead className="min-w-[280px]">Contenido de trabajo</TableHead>
                    <TableHead className="whitespace-nowrap text-right">Asignados</TableHead>
                    <TableHead className="whitespace-nowrap">Estado</TableHead>
                    {canManage && (
                      <TableHead className="whitespace-nowrap text-right">Acciones</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredItems.map((item) => (
                    <TableRow key={item.id} className="align-top">
                      <TableCell className="font-medium text-ink">
                        <div className="space-y-0.5">
                          <p className="text-sm font-semibold text-ink">{item.name}</p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-0.5">
                          <p className="text-sm font-medium text-ink">
                            {item.position_name || "—"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {item.area_name || "—"} · {item.job_name || "—"}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <p className="line-clamp-3 whitespace-pre-line text-xs text-muted-foreground">
                            {item.work_content}
                          </p>
                          {item.work_content.length > 140 && (
                            <button
                              type="button"
                              onClick={() => setViewingItem(item)}
                              className="text-xs font-medium text-sitecorp-primary hover:underline"
                            >
                              Ver completo
                            </button>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-mono text-xs tabular-nums text-ink">
                        {item.active_assignments_count ?? 0}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {item.is_active ? (
                          <span className="text-xs font-semibold text-emerald-700">Activo</span>
                        ) : (
                          <span className="text-xs font-medium text-muted-foreground">
                            Inactivo
                          </span>
                        )}
                      </TableCell>
                      {canManage && (
                        <TableCell className="whitespace-nowrap text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditDialog(item)}
                              title="Editar funciones"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-ink"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleActive(item)}
                              title={item.is_active ? "Desactivar" : "Reactivar"}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-ink"
                            >
                              <Power className="h-4 w-4" />
                            </button>
                            {(item.active_assignments_count ?? 0) === 0 && (
                              <button
                                type="button"
                                onClick={() => setDeletingItem(item)}
                                title="Eliminar definitivamente"
                                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </SiteCorpCard>

      {/* Diálogo Crear / Editar */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90dvh] sm:max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingItem
                ? "Editar Funciones / contenido de trabajo"
                : "Nueva Función / contenido de trabajo"}
            </DialogTitle>
            <DialogDescription>
              Selecciona un puesto ya creado en tu entidad. Puedes crear varios perfiles distintos
              para un mismo puesto personalizando su nombre.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitDialog} className="space-y-4">
            {formError && <SiteCorpAlert type="danger">{formError}</SiteCorpAlert>}

            <div className="space-y-2">
              <Label htmlFor="pwc-position">Puesto existente *</Label>
              <SiteCorpSelect
                value={formPositionId || "__placeholder__"}
                onValueChange={(value) =>
                  handleSelectDialogPosition(value === "__placeholder__" ? "" : value)
                }
                disabled={saving || (!!editingItem && (editingItem.active_assignments_count ?? 0) > 0)}
              >
                <SelectItem value="__placeholder__">Seleccionar puesto...</SelectItem>
                {activePositions.map((pos) => (
                  <SelectItem key={pos.id} value={pos.id}>
                    {pos.areaName} → {pos.jobName} → {pos.name}
                  </SelectItem>
                ))}
              </SiteCorpSelect>
              {editingItem && (editingItem.active_assignments_count ?? 0) > 0 && (
                <p className="text-xs text-muted-foreground">
                  El puesto no puede cambiarse porque este perfil tiene trabajadores asignados
                  actualmente.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="pwc-name">Nombre de las funciones *</Label>
              <SiteCorpInput
                id="pwc-name"
                value={formName}
                onChange={(e) => {
                  setFormName(e.target.value)
                  setNameManuallyEdited(true)
                }}
                placeholder="Ej. Especialista en RRHH — Nómina y Prenómina"
                disabled={saving}
              />
              <p className="text-xs text-muted-foreground">
                Se prellena con el nombre del puesto seleccionado, pero puedes modificarlo para
                distinguir varias funciones dentro del mismo puesto.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="pwc-content">Funciones / contenido de trabajo *</Label>
              <Textarea
                id="pwc-content"
                value={formContent}
                onChange={(e) => setFormContent(e.target.value)}
                placeholder="Detalla las funciones, tareas y responsabilidades que corresponderán a los trabajadores asignados a este perfil..."
                rows={8}
                disabled={saving}
              />
            </div>

            <DialogFooter>
              <SiteCorpButton
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={saving}
              >
                Cancelar
              </SiteCorpButton>
              <SiteCorpButton type="submit" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editingItem ? "Guardar cambios" : "Crear funciones"}
              </SiteCorpButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Diálogo Ver completo */}
      <Dialog open={!!viewingItem} onOpenChange={(open) => !open && setViewingItem(null)}>
        <DialogContent className="max-h-[85dvh] sm:max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{viewingItem?.name}</DialogTitle>
            <DialogDescription>
              {viewingItem?.position_name} · {viewingItem?.area_name} · {viewingItem?.job_name}
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border border-border bg-muted/20 p-4">
            <p className="whitespace-pre-line text-sm text-ink">{viewingItem?.work_content}</p>
          </div>
          <DialogFooter>
            <SiteCorpButton variant="outline" onClick={() => setViewingItem(null)}>
              Cerrar
            </SiteCorpButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmación Eliminar */}
      <AlertDialog
        open={!!deletingItem}
        onOpenChange={(open) => !open && setDeletingItem(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar este perfil de funciones?</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará definitivamente «{deletingItem?.name}» del puesto{" "}
              {deletingItem?.position_name}. Si ya hubo documentos generados anteriormente, esos
              documentos conservan su contenido histórico.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleConfirmDelete()}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Eliminando..." : "Eliminar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export default EntitySettingsWorkContents
