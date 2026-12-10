import * as React from "react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { useAuth } from "@/contexts/AuthContext"
import { useCurrentCompanyClient } from "@/contexts/CurrentCompanyClientContext"
import { useCurrentEntity } from "@/contexts/CurrentEntityContext"
import {
  buildOrganizationTree,
  deleteOrganizationEntity,
  loadClientEntities,
  type OrganizationEntity,
} from "@/modules/organization-structure"
import { SiteCorpPageHeader } from "@/shared/components/ui/sitecorp-page-header"
import { SiteCorpCard } from "@/shared/components/ui/sitecorp-card"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { SiteCorpLoading } from "@/shared/components/ui/sitecorp-loading"
import { SiteCorpStatusBadge } from "@/shared/components/ui/sitecorp-status-badge"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/components/ui/dialog"
import { Building2, ChevronDown, ChevronRight, Factory, Layers, Pencil, Plus, Search, Trash2, Users } from "lucide-react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/shared/components/ui/dropdown-menu"
import { OrganizationEntityDialog } from "@/modules/organization-structure/presentation/components/organization-entity-dialog"

const entityTypeLabels: Record<OrganizationEntity["entity_type"], string> = {
  business_group: "Grupo empresarial",
  company: "Empresa",
  ueb: "UEB / Unidad Empresarial de Base",
  tcp: "TCP",
  mipyme: "MIPYME",
  pyme: "PYME",
}

const typeIcon = (type: OrganizationEntity["entity_type"]) => {
  if (type === "business_group") return <Layers className="h-4 w-4 text-sitecorp-primary" />
  if (type === "company" || type === "mipyme" || type === "pyme") {
    return <Building2 className="h-4 w-4 text-sitecorp-primary" />
  }
  return <Factory className="h-4 w-4 text-sitecorp-primary" />
}

const Organization = () => {
  const { currentCompanyClient } = useCurrentCompanyClient()
  const { activeEntityId, clearCurrentEntity } = useCurrentEntity()
  const { isPlatformSuperAdmin, hasPlatformPermission } = useAuth()
  const navigate = useNavigate()

  // Primitiva estable del cliente: evita depender del objeto completo en los callbacks.
  const currentCompanyClientId = currentCompanyClient?.id

  const [entities, setEntities] = React.useState<OrganizationEntity[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [searchTerm, setSearchTerm] = React.useState("")
  const [entityDialogOpen, setEntityDialogOpen] = React.useState(false)
  const [editingEntity, setEditingEntity] = React.useState<OrganizationEntity | null>(null)
  const [deleteEntity, setDeleteEntity] = React.useState<OrganizationEntity | null>(null)
  const [deleteEntityError, setDeleteEntityError] = React.useState<string | null>(null)
  const [deleting, setDeleting] = React.useState(false)
  const [canDeleteEntities, setCanDeleteEntities] = React.useState(false)
  
  const loadEntities = React.useCallback(async () => {
    if (!currentCompanyClientId) return
    
    try {
      setError(null)
      setLoading(true)
      
      // Las entidades del cliente activo las devuelve el dominio de estructura
      // organizativa: la pantalla no compone consultas.
      setEntities(await loadClientEntities(currentCompanyClientId))
      
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar la organización")
    } finally {
      setLoading(false)
    }
  }, [currentCompanyClientId])
  
  React.useEffect(() => {
    loadEntities()
  }, [loadEntities])
  
  const checkDeletePermissions = React.useCallback(async () => {
    try {
      const allowed = isPlatformSuperAdmin || (await hasPlatformPermission("organizations.delete"))
      setCanDeleteEntities(allowed)
    } catch (err) {
      console.error("Error checking delete permissions:", err)
      setCanDeleteEntities(false)
    }
  }, [hasPlatformPermission, isPlatformSuperAdmin])

  React.useEffect(() => {
    checkDeletePermissions()
  }, [checkDeletePermissions])

  const openCreateEntity = () => {
    setEditingEntity(null)
    setEntityDialogOpen(true)
  }

  const openEditEntity = (entity: OrganizationEntity) => {
    setEditingEntity(entity)
    setEntityDialogOpen(true)
  }

  const openDeleteEntityDialog = (entity: OrganizationEntity) => {
    setDeleteEntityError(null)
    setDeleteEntity(entity)
  }

  const closeDeleteEntityDialog = () => {
    if (deleting) return
    setDeleteEntity(null)
    setDeleteEntityError(null)
  }

  const removeOrganizationEntity = async () => {
    if (!deleteEntity || deleting) return
    const target = deleteEntity

    try {
      setDeleting(true)
      setDeleteEntityError(null)
      await deleteOrganizationEntity(target.id)

      if (activeEntityId === target.id) {
        clearCurrentEntity()
      }

      setDeleteEntity(null)
      setDeleteEntityError(null)
      await loadEntities()
      toast.success(`Entidad "${target.name}" eliminada correctamente.`)
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo eliminar la entidad"
      setDeleteEntityError(message)
      toast.error(message)
    } finally {
      setDeleting(false)
    }
  }
  
  const filteredEntities = entities.filter(entity =>
    entity.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    entity.code.toLowerCase().includes(searchTerm.toLowerCase())
  )

  // Composición de la jerarquía: regla única del dominio de estructura organizativa.
  const { childrenByParent } = React.useMemo(
    () => buildOrganizationTree(entities),
    [entities]
  )
  
  const renderEntityTree = (entityList: OrganizationEntity[], level = 0) => {
    return entityList.map((entity) => {
      const hasChildren = (childrenByParent[entity.id] || []).length > 0
      
      return (
        <div key={entity.id} className="space-y-2">
          <div
            className="flex flex-col gap-3 rounded-xl border border-border bg-white p-3 transition-all hover:bg-muted/50 cursor-pointer sm:flex-row sm:items-center"
            style={{ marginLeft: `${Math.min(level, 4) * 12}px` }}
            onClick={() => navigate(`/organization/${entity.id}`)}
          >
            <div className="flex items-center gap-2 flex-1 min-w-0">
              {hasChildren && (
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              )}
              {typeIcon(entity.entity_type)}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{entity.name}</p>
                <p className="truncate text-xs text-muted-foreground">{entity.code}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SiteCorpStatusBadge
                status={entity.is_active ? "success" : "danger"}
              >
                {entity.is_active ? "Activa" : "Inactiva"}
              </SiteCorpStatusBadge>
              {entity.is_sitecorp_account ? (
                <SiteCorpStatusBadge status="info">
                  Cuenta SiteCorp
                </SiteCorpStatusBadge>
              ) : (
                <SiteCorpStatusBadge status="neutral">
                  Sin gestión SiteCorp
                </SiteCorpStatusBadge>
              )}
              {isPlatformSuperAdmin && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    aria-label={`Opciones de ${entity.name}`}
                    className="flex h-9 w-9 items-center justify-center rounded-md hover:bg-muted"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Pencil className="h-4 w-4 text-muted-foreground" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={(e) => {
                      e.stopPropagation()
                      openEditEntity(entity)
                    }}>
                      <Pencil className="mr-2 h-4 w-4" />
                      Editar
                    </DropdownMenuItem>
                    {canDeleteEntities && (
                      <DropdownMenuItem
                        onClick={(e) => {
                          e.stopPropagation()
                          openDeleteEntityDialog(entity)
                        }}
                        className="text-destructive"
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Eliminar
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
          {hasChildren && renderEntityTree(childrenByParent[entity.id] || [], level + 1)}
        </div>
      )
    })
  }
  
  return (
    <div className="space-y-6 p-4 sm:p-6">
      <SiteCorpPageHeader
        title="Organización"
        description="Gestión de la estructura organizativa"
      />
      
      {error && (
        <SiteCorpAlert type="danger" title="Error">
          {error}
        </SiteCorpAlert>
      )}
      
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <SiteCorpInput
          placeholder="Buscar entidades..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full md:w-80"
        />
        
        {isPlatformSuperAdmin && (
          <SiteCorpButton
            onClick={openCreateEntity}
          >
            <Plus className="mr-2 h-4 w-4" />
            Nueva entidad
          </SiteCorpButton>
        )}
      </div>
      
      {loading ? (
        <SiteCorpLoading rows={3} />
      ) : filteredEntities.length === 0 ? (
        <SiteCorpCard title="No hay entidades" description="No se encontraron entidades en el cliente actual">
          <p className="text-sm text-muted-foreground">
            {searchTerm ? "No se encontraron entidades con el término de búsqueda." : "No hay entidades en el cliente actual."}
          </p>
        </SiteCorpCard>
      ) : (
        <SiteCorpCard title="Estructura organizativa" description="Visualización del organigrama de entidades">
          <div className="space-y-2">
            {renderEntityTree(
              filteredEntities.filter(e => !e.parent_id)
            )}
          </div>
        </SiteCorpCard>
      )}
      
      <OrganizationEntityDialog
              open={entityDialogOpen}
              onOpenChange={setEntityDialogOpen}
              onSaved={loadEntities}
              companyClientId={currentCompanyClient?.id || ""}
              entities={entities}
              editingEntity={editingEntity}
              defaultEntityType="company"
              defaultRegime="PRESUPUESTADA"
            />
      
      <Dialog
        open={Boolean(deleteEntity)}
        onOpenChange={(open) => !open && closeDeleteEntityDialog()}
      >
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl">
              <Trash2 className="h-5 w-5 text-destructive" />
              Eliminar entidad
            </DialogTitle>
            <DialogDescription>
              ¿Estás seguro de que deseas eliminar la entidad "{deleteEntity?.name}"?
              Esta acción no se puede deshacer.
            </DialogDescription>
          </DialogHeader>
          {deleteEntityError && (
            <SiteCorpAlert type="danger" title="No se pudo eliminar la entidad">
              {deleteEntityError}
            </SiteCorpAlert>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <SiteCorpButton
              type="button"
              variant="outline"
              onClick={closeDeleteEntityDialog}
              disabled={deleting}
            >
              Cancelar
            </SiteCorpButton>
            <SiteCorpButton
              type="button"
              variant="destructive"
              onClick={removeOrganizationEntity}
              disabled={deleting}
            >
              {deleting ? "Eliminando..." : "Eliminar"}
            </SiteCorpButton>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default Organization