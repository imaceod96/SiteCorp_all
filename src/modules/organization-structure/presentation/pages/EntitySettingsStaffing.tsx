import * as React from "react"
import { Link, useNavigate } from "react-router-dom"
import { useAuth } from "@/contexts/AuthContext"
import { useActiveEntityId } from "@/contexts/CurrentEntityContext"
import { cn } from "@/lib/utils"
import { SiteCorpPageHeader } from "@/shared/components/ui/sitecorp-page-header"
import { SiteCorpCard } from "@/shared/components/ui/sitecorp-card"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { SiteCorpStatusBadge } from "@/shared/components/ui/sitecorp-status-badge"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { SiteCorpSelect } from "@/shared/components/ui/sitecorp-select"
import { SiteCorpLoading } from "@/shared/components/ui/sitecorp-loading"
import { SelectItem } from "@/shared/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/components/ui/tabs"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/shared/components/ui/dialog"
import {
  ArrowLeft,
  FolderTree,
  Plus,
  Pencil,
  ChevronRight,
  ChevronDown,
  CornerDownRight,
  PowerOff,
  Power,
  Briefcase,
  Network,
  Search,
  Loader2,
  FileSpreadsheet,
} from "lucide-react"
import { toRomanNumeral } from "@/utils/roman-numerals"
import {
  NO_OCCUPATIONAL_CATEGORY_LABEL,
  NO_PREPARATION_LEVEL_LABEL,
  NO_WORK_INFO_LABEL,
  SCHEDULE_MODE_LABELS,
  buildAnexo14FileName,
  buildAnexo14WorkbookBlob,
  buildAreaTree,
  computeShiftDurationHours,
  fetchAnexo14Rows,
  formatBreak,
  formatHoursValue,
  formatJornada,
  formatPositionScheduleSummary,
  formatPreparationLevels,
  formatScheduleByDay,
  formatShiftScheduleText,
  hasWorkInfo,
  loadStaffingConfiguration,
  saveAnexo14Blob,
  setAreaActive,
  setJobActive,
  setPositionActive,
  sortAreasByOrder,
  sortJobsByHierarchyOrder,
  sortPositionsByHierarchyOrder,
  type AreaNode,
  type OrganizationArea,
  type OrganizationJob,
  type OrganizationPosition,
  type PreparationLevel,
  type SalaryValue,
} from "@/modules/organization-structure"
import { JobForm } from "@/modules/organization-structure/presentation/components/JobForm"
import { AreaForm } from "@/modules/organization-structure/presentation/components/AreaForm"
import { PositionForm, type PositionJobOption, type PositionEditingData } from "@/modules/organization-structure/presentation/components/PositionForm"

/**
 * CONFIGURACIÓN DE PLANTILLA — áreas, cargos y puestos de la entidad.
 *
 * La pantalla no compone ninguna consulta: el caso de uso del dominio de estructura
 * organizativa le entrega las áreas, los cargos (con su área, categoría ocupacional, grupo
 * salarial e importe vigente), los puestos con su horario habitual, el árbol Área → Cargo →
 * Puesto y los permisos internos. Las escrituras (crear, editar y activar) también se piden
 * al dominio.
 *
 * El aislamiento es el de siempre: `organization_entity_id` (Grupo Empresarial → Empresa →
 * UEB) + RLS por `company_client_id`, que nunca se envía desde el cliente.
 */

type StatusFilter = "active" | "inactive" | "all"

const EntitySettingsStaffing = () => {
  const { isPlatformUser, isPlatformSuperAdmin, hasPlatformPermission } = useAuth()
  const entityId = useActiveEntityId()
  const navigate = useNavigate()

  const [areas, setAreas] = React.useState<OrganizationArea[]>([])
  const [jobs, setJobs] = React.useState<OrganizationJob[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [canManage, setCanManage] = React.useState(false)
  const [entityName, setEntityName] = React.useState("")
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("active")
  const [areaFilter, setAreaFilter] = React.useState<string>("all")
  // Fase 11A.2: filtro por categoría ocupacional del cargo
  const [categoryFilter, setCategoryFilter] = React.useState<string>("all")
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set())
  const [notice, setNotice] = React.useState<{ type: "success" | "danger"; message: string } | null>(null)

  // Separate dialog states for Areas and Jobs
  const [areaDialogOpen, setAreaDialogOpen] = React.useState(false)
  const [jobDialogOpen, setJobDialogOpen] = React.useState(false)
  const [editingArea, setEditingArea] = React.useState<OrganizationArea | null>(null)
  const [defaultParentAreaId, setDefaultParentAreaId] = React.useState<string | null>(null)
  const [editingJob, setEditingJob] = React.useState<OrganizationJob | null>(null)
  const [submitting, setSubmitting] = React.useState(false)
  const [formError, setFormError] = React.useState<string | null>(null)

  // Positions state (separate dialog state to avoid cross-contamination)
  const [positions, setPositions] = React.useState<OrganizationPosition[]>([])
  const [applicableScaleId, setApplicableScaleId] = React.useState<string | null>(null)
  const [salaryValuesByGroup, setSalaryValuesByGroup] = React.useState<Record<string, SalaryValue | null>>({})
  const [positionSearch, setPositionSearch] = React.useState("")
  const [jobFilter, setJobFilter] = React.useState<string>("all")
  const [positionDialogOpen, setPositionDialogOpen] = React.useState(false)
  const [editingPosition, setEditingPosition] = React.useState<PositionEditingData | null>(null)
  const [activeTab, setActiveTab] = React.useState("areas")
  // Datos derivados del Cargo que la vista de Puestos muestra (nunca se copian al Puesto).
  const [categoryNameById, setCategoryNameById] = React.useState<Record<string, string>>({})
  const [preparationLevelsByJob, setPreparationLevelsByJob] = React.useState<
    Record<string, PreparationLevel[]>
  >({})
  const [exporting, setExporting] = React.useState(false)

  const [toggleConfirm, setToggleConfirm] = React.useState<{
    kind: "area" | "job" | "position"
    id: string
    name: string
    nextActive: boolean
    warning: string | null
  } | null>(null)
  const [toggling, setToggling] = React.useState(false)

  const showNotice = (type: "success" | "danger", message: string) => {
    setNotice({ type, message })
    setTimeout(() => setNotice(null), 5000)
  }

  const loadData = React.useCallback(async (silent = false) => {
    if (!entityId) {
      setError("Parámetros de URL no válidos")
      setLoading(false)
      return
    }

    if (!silent) {
      setLoading(true)
      setError(null)
    }

    try {
      if (isPlatformUser && !isPlatformSuperAdmin) {
        const [canViewSettings, canManageSettings] = await Promise.all([
          hasPlatformPermission("entity_settings.view"),
          hasPlatformPermission("entity_settings.manage"),
        ])
        if (!canViewSettings && !canManageSettings) {
          setJobs([])
          setPositions([])
          setError("No tiene permiso para ver la configuración de plantilla de esta entidad")
          return
        }
      }

      // Caso de uso del dominio: permisos, entidad, áreas, cargos con su grupo salarial,
      // puestos con su cargo y horario, escala aplicable e importes vigentes por grupo.
      const workspace = await loadStaffingConfiguration(entityId)
      if (!workspace.authorized) {
        setJobs([])
        setPositions([])
        setError("No tiene permiso para ver la configuración de plantilla de esta entidad")
        return
      }

      setCanManage(workspace.canManage)
      setEntityName(workspace.entityName)
      setAreas(workspace.areas)
      setJobs(workspace.jobs)
      setCategoryNameById(workspace.categoryNameById)
      setPreparationLevelsByJob(workspace.preparationLevelsByJob)
      setApplicableScaleId(workspace.applicableScaleId)
      setSalaryValuesByGroup(workspace.salaryValuesByGroup)
      setPositions(workspace.positions)
    } catch (err) {
      console.error("Error loading data:", err)
      const msg = err instanceof Error ? err.message : "Error al cargar los datos"
      if (silent) {
        showNotice("danger", msg)
      } else {
        setError(msg)
      }
    } finally {
      if (!silent) {
        setLoading(false)
      }
    }
  }, [entityId, isPlatformUser, isPlatformSuperAdmin, hasPlatformPermission])

  React.useEffect(() => {
    loadData(false)
  }, [loadData])

  // Keep every node expanded by default when data changes
  React.useEffect(() => {
    setExpanded(new Set(areas.map(a => a.id)))
  }, [areas])

  const toggleExpand = (id: string) => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const sortedAreas = React.useMemo(() => sortAreasByOrder(areas), [areas])

  const filteredJobs = React.useMemo(() => {
    let result = jobs

    // Filter by area
    if (areaFilter !== "all") {
      result = result.filter(j => j.area_id === areaFilter)
    }

    // Filter by occupational category (Fase 11A.2)
    if (categoryFilter === "none") {
      result = result.filter(j => !j.occupational_category_id)
    } else if (categoryFilter !== "all") {
      result = result.filter(j => j.occupational_category_id === categoryFilter)
    }

    // Filter by status
    if (statusFilter === "active") {
      result = result.filter(j => j.is_active)
    } else if (statusFilter === "inactive") {
      result = result.filter(j => !j.is_active)
    }

    return sortJobsByHierarchyOrder(result, sortedAreas)
  }, [jobs, areaFilter, statusFilter, categoryFilter, sortedAreas])

  // Opciones del filtro de categoría: sólo las categorías realmente usadas en los cargos
  const categoryFilterOptions = React.useMemo(() => {
    const map = new Map<string, string>()
    jobs.forEach(j => {
      if (j.occupational_category) map.set(j.occupational_category.id, j.occupational_category.name)
    })
    return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  }, [jobs])

  // Cargos históricos sin categoría ocupacional (Fase 11A.2)
  const jobsMissingCategory = React.useMemo(
    () => jobs.filter(j => j.is_active && !j.occupational_category_id).length,
    [jobs]
  )

  const sortedJobs = React.useMemo(
    () => sortJobsByHierarchyOrder(jobs, sortedAreas),
    [jobs, sortedAreas]
  )

  const activeJobs = React.useMemo(
    () => sortedJobs.filter(j => j.is_active),
    [sortedJobs]
  )

  // Opciones del filtro Cargo: cargos de la entidad, acotados al área filtrada y ordenados por área y cargo
  const jobFilterOptions = React.useMemo(() => {
    if (areaFilter !== "all") {
      return sortedJobs.filter(j => j.area_id === areaFilter)
    }
    return sortedJobs
  }, [sortedJobs, areaFilter])

  const filteredPositions = React.useMemo(() => {
    const search = positionSearch.trim().toLowerCase()
    let result = positions

    if (areaFilter !== "all") {
      result = result.filter(p => p.job?.area_id === areaFilter)
    }
    if (jobFilter !== "all") {
      result = result.filter(p => p.job_id === jobFilter)
    }
    if (statusFilter === "active") {
      result = result.filter(p => p.is_active)
    } else if (statusFilter === "inactive") {
      result = result.filter(p => !p.is_active)
    }
    if (search) {
      result = result.filter(p =>
        p.name.toLowerCase().includes(search) ||
        (p.job?.name || "").toLowerCase().includes(search) ||
        (p.job?.area?.name || "").toLowerCase().includes(search)
      )
    }

    return sortPositionsByHierarchyOrder(result, sortedAreas, sortedJobs)
  }, [positions, areaFilter, jobFilter, statusFilter, positionSearch, sortedAreas, sortedJobs])

  // Salario resuelto: Puesto → Cargo → Grupo salarial → Escala aplicable → valor vigente
  const resolvePositionSalary = React.useCallback(
    (position: OrganizationPosition): SalaryValue | null => {
      if (!applicableScaleId) return null
      const group = position.job?.salary_group
      if (!group || group.salary_scale_id !== applicableScaleId) return null
      return salaryValuesByGroup[group.id] || null
    },
    [applicableScaleId, salaryValuesByGroup]
  )

  // Opciones de cargo para el formulario (información derivada del cargo incluida), en orden Área → Cargo
  const positionJobOptions: PositionJobOption[] = React.useMemo(
    () =>
      sortedJobs.map(j => ({
        id: j.id,
        name: j.name,
        hierarchy_order: j.hierarchy_order,
        is_active: j.is_active,
        area_id: j.area_id,
        area: j.area
          ? { id: j.area.id, name: j.area.name, hierarchy_order: j.area.hierarchy_order }
          : { id: j.area_id, name: "—" },
        salary_group: j.salary_group
          ? {
              id: j.salary_group.id,
              salary_scale_id: j.salary_group.salary_scale_id,
              sequence_number: j.salary_group.sequence_number,
            }
          : null,
        occupational_category: j.occupational_category
          ? { id: j.occupational_category.id, name: j.occupational_category.name }
          : null,
        preparation_levels: (preparationLevelsByJob[j.id] || []).map(level => ({
          id: level.id,
          code: level.code,
          name: level.name,
        })),
      })),
    [sortedJobs, preparationLevelsByJob]
  )

  // Position dialog handlers
  const openCreatePositionDialog = () => {
    setEditingPosition(null)
    setFormError(null)
    setPositionDialogOpen(true)
  }

  const openEditPositionDialog = (position: OrganizationPosition) => {
      setEditingPosition({
        id: position.id,
        job_id: position.job_id,
        name: position.name,
        description: position.description,
        work_content: position.work_content ?? null,
        authorized_quantity: position.authorized_quantity,
        work_location: position.work_location,
        daily_hours: position.daily_hours,
        weekly_hours: position.weekly_hours,
        monthly_hours: position.monthly_hours,
        break_minutes: position.break_minutes,
        schedule_notes: position.schedule_notes,
        schedule_mode: position.schedule_mode ?? "REGULAR",
        shift_start_time: position.shift_start_time ?? null,
        shift_end_time: position.shift_end_time ?? null,
        excess_percent: position.excess_percent ?? null,
        schedule_segments: position.schedule_segments || [],
      })
      setFormError(null)
      setPositionDialogOpen(true)
    }

  const handlePositionSave = async () => {
    await loadData(true)
    setPositionDialogOpen(false)
    setEditingPosition(null)
  }

  /**
   * Anexo 14 de Puestos: exporta EXCLUSIVAMENTE la estructura de puestos del
   * alcance que se está viendo (entidad + filtros activos de área/cargo/estado).
   * La autorización y el orden organizativo se resuelven en el backend.
   */
  const handleExportAnexo14 = async () => {
    if (!entityId || exporting) return
    setExporting(true)
    try {
      const rows = await fetchAnexo14Rows(entityId, {
        includeInactive: statusFilter !== "active",
        areaId: areaFilter !== "all" ? areaFilter : null,
        jobId: jobFilter !== "all" ? jobFilter : null,
      })
      if (rows.length === 0) {
        showNotice("danger", "No hay puestos que exportar con el alcance actual.")
        return
      }
      const blob = await buildAnexo14WorkbookBlob(rows, {
        entityName,
        generatedAt: new Date(),
      })
      saveAnexo14Blob(blob, buildAnexo14FileName(entityName))
    } catch (err) {
      console.error("Error generating Anexo 14:", err)
      const detail = err instanceof Error && err.message.trim() ? ` (${err.message.trim()})` : ""
      showNotice("danger", `No se pudo generar el Anexo 14${detail}. Inténtalo nuevamente.`)
    } finally {
      setExporting(false)
    }
  }

  const handleToggleActivePosition = (position: OrganizationPosition) => {
    if (!position.is_active) {
      const job = jobs.find(j => j.id === position.job_id)
      if (job && !job.is_active) {
        showNotice("danger", "No se puede reactivar este puesto porque su cargo está inactivo. Reactiva primero el cargo.")
        return
      }
    }
    setToggleConfirm({
      kind: "position",
      id: position.id,
      name: position.name,
      nextActive: !position.is_active,
      warning: position.is_active
        ? `Este puesto tiene ${position.authorized_quantity} plaza(s) autorizada(s). Al desactivarlo dejará de estar disponible para nuevas contrataciones o movimientos.`
        : null,
    })
  }

  const filteredAreas = React.useMemo(() => {
    if (statusFilter === "active") return sortedAreas.filter(a => a.is_active)
    if (statusFilter === "inactive") return sortedAreas.filter(a => !a.is_active)
    return sortedAreas
  }, [sortedAreas, statusFilter])

  const tree = React.useMemo(() => buildAreaTree(filteredAreas), [filteredAreas])

  // Area dialog handlers
  const openCreateAreaDialog = (parentAreaId: string | null = null) => {
    setEditingArea(null)
    setDefaultParentAreaId(parentAreaId)
    setFormError(null)
    setAreaDialogOpen(true)
  }

  const openEditAreaDialog = (area: OrganizationArea) => {
    setEditingArea(area)
    setDefaultParentAreaId(null)
    setFormError(null)
    setAreaDialogOpen(true)
  }

  // Job dialog handlers
  const openCreateJobDialog = () => {
    setEditingJob(null)
    setFormError(null)
    setJobDialogOpen(true)
  }

  const openEditJobDialog = (job: OrganizationJob) => {
    setEditingJob(job)
    setFormError(null)
    setJobDialogOpen(true)
  }

  const handleAreaSave = async () => {
    await loadData(true)
    setAreaDialogOpen(false)
    setEditingArea(null)
    setDefaultParentAreaId(null)
  }

  const handleJobSave = async () => {
    await loadData(true)
    setJobDialogOpen(false)
    setEditingJob(null)
  }

  const handleToggleActiveArea = (area: OrganizationArea) => {
    const childAreasCount = areas.filter(a => a.parent_area_id === area.id && a.is_active).length
    const areaJobsCount = jobs.filter(j => j.area_id === area.id && j.is_active).length
    const areaPositionsCount = positions.filter(p => p.job?.area_id === area.id && p.is_active).length

    const dependencyParts: string[] = []
    if (childAreasCount > 0) dependencyParts.push(`${childAreasCount} subárea(s) activa(s)`)
    if (areaJobsCount > 0) dependencyParts.push(`${areaJobsCount} cargo(s) activo(s)`)
    if (areaPositionsCount > 0) dependencyParts.push(`${areaPositionsCount} puesto(s) activo(s)`)

    setToggleConfirm({
      kind: "area",
      id: area.id,
      name: area.name,
      nextActive: !area.is_active,
      warning:
        area.is_active && dependencyParts.length > 0
          ? `Esta área tiene asociados ${dependencyParts.join(", ")}. Desactivarla impedirá dar de alta nuevos cargos o puestos bajo ella.`
          : null,
    })
  }

  const handleToggleActiveJob = (job: OrganizationJob) => {
    if (!job.is_active) {
      const area = areas.find(a => a.id === job.area_id)
      if (area && !area.is_active) {
        showNotice("danger", "No se puede reactivar este cargo porque su área está inactiva. Reactiva primero el área.")
        return
      }
    }
    const jobPositionsCount = positions.filter(p => p.job_id === job.id && p.is_active).length
    setToggleConfirm({
      kind: "job",
      id: job.id,
      name: job.name,
      nextActive: !job.is_active,
      warning:
        job.is_active && jobPositionsCount > 0
          ? `Este cargo tiene ${jobPositionsCount} puesto(s) activo(s) asociado(s). Si lo desactiva, no podrá reactivar ni crear puestos en este cargo mientras permanezca inactivo.`
          : null,
    })
  }

  const executeToggleConfirm = async () => {
    if (!toggleConfirm) return
    setToggling(true)
    try {
      if (toggleConfirm.kind === "area") {
        await setAreaActive(toggleConfirm.id, toggleConfirm.nextActive)
        showNotice("success", toggleConfirm.nextActive ? "Área reactivada" : "Área desactivada")
      } else if (toggleConfirm.kind === "job") {
        await setJobActive(toggleConfirm.id, toggleConfirm.nextActive)
        showNotice("success", toggleConfirm.nextActive ? "Cargo reactivado" : "Cargo desactivado")
      } else {
        await setPositionActive(toggleConfirm.id, toggleConfirm.nextActive)
        showNotice("success", toggleConfirm.nextActive ? "Puesto reactivado" : "Puesto desactivado")
      }
      setToggleConfirm(null)
      await loadData(true)
    } catch (err) {
      console.error("Error toggling state:", err)
      const message = err instanceof Error ? err.message : "Error al cambiar el estado"
      showNotice("danger", message)
    } finally {
      setToggling(false)
    }
  }

  const renderNode = (node: AreaNode, depth = 0): React.ReactNode => {
    const hasChildren = node.children.length > 0
    const isExpanded = expanded.has(node.id)

    return (
      <div key={node.id}>
        <div
          className={cn(
            "flex flex-col gap-2 rounded-lg border border-transparent px-2 py-2 transition-colors hover:border-border hover:bg-muted/40 sm:flex-row sm:items-center sm:justify-between",
            !node.is_active && "opacity-70"
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleExpand(node.id)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-ink"
                aria-label={isExpanded ? "Contraer" : "Expandir"}
              >
                {isExpanded ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>
            ) : (
              <span className="flex h-6 w-6 shrink-0" />
            )}

            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
              <span
                className={cn(
                  "text-sm font-medium",
                  node.is_active ? "text-ink" : "text-muted-foreground"
                )}
              >
                {node.name}
              </span>
              <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                Orden {node.hierarchy_order}
              </span>
              <SiteCorpStatusBadge status={node.is_active ? "success" : "neutral"}>
                {node.is_active ? "Activa" : "Inactiva"}
              </SiteCorpStatusBadge>
              {node.description && (
                <span className="hidden truncate text-xs text-muted-foreground md:inline">
                  {node.description}
                </span>
              )}
            </div>
          </div>

          {canManage && (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 pl-0">
              {node.is_active && (
                <SiteCorpButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openCreateAreaDialog(node.id)}
                  className="h-8 gap-1.5 px-2.5 text-xs"
                  title="Añadir subárea dentro de esta área"
                >
                  <CornerDownRight className="h-3.5 w-3.5" />
                  <span>Subárea</span>
                </SiteCorpButton>
              )}
              <SiteCorpButton
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openEditAreaDialog(node)}
                className="h-8 gap-1.5 px-2.5 text-xs"
                title="Editar o mover área"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Editar</span>
              </SiteCorpButton>
              {node.is_active ? (
                <SiteCorpButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleToggleActiveArea(node)}
                  className="h-8 gap-1.5 border-sitecorp-danger/30 px-2.5 text-xs text-sitecorp-danger hover:bg-sitecorp-danger/10 hover:text-sitecorp-danger"
                  title="Desactivar área"
                >
                  <PowerOff className="h-3.5 w-3.5" />
                  <span>Desactivar</span>
                </SiteCorpButton>
              ) : (
                <SiteCorpButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleToggleActiveArea(node)}
                  className="h-8 gap-1.5 px-2.5 text-xs"
                  title="Reactivar área"
                >
                  <Power className="h-3.5 w-3.5" />
                  <span>Reactivar</span>
                </SiteCorpButton>
              )}
            </div>
          )}
        </div>

        {hasChildren && isExpanded && (
          <div className={cn("border-l border-border pl-2", depth < 3 ? "ml-2.5 sm:ml-4" : "ml-1.5 sm:ml-3")}>
            {node.children.map(child => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    )
  }

  if (loading) {
    return (
      <div className="space-y-6 p-4 sm:p-6">
        <SiteCorpPageHeader
          title="Configuración de plantilla"
          description="Cargando estructura de áreas, cargos y puestos..."
        />
        <SiteCorpLoading rows={4} />
      </div>
    )
  }

  if (error) {
    return (
      <div className="space-y-6 p-4 sm:p-6">
        <SiteCorpPageHeader
          title="Configuración de plantilla"
          description="Define la estructura organizativa y los puestos autorizados de esta entidad."
        />
        <SiteCorpAlert type="danger" title="Error">
          {error}
        </SiteCorpAlert>
        <div className="flex justify-end">
          <SiteCorpButton variant="outline" onClick={() => navigate("/settings")}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Volver a ajustes
          </SiteCorpButton>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <SiteCorpPageHeader
              title="Configuración de plantilla"
              description="Define la estructura organizativa y los puestos autorizados de esta entidad."
              actions={
                <SiteCorpButton variant="outline" onClick={() => navigate("/settings")}>
                  <ArrowLeft className="mr-2 h-4 w-4" /> Volver a ajustes
                </SiteCorpButton>
              }
            />

      {notice && <SiteCorpAlert type={notice.type}>{notice.message}</SiteCorpAlert>}

      <SiteCorpCard>
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="flex h-auto w-full flex-wrap items-center justify-start gap-1 rounded-md bg-muted p-1">
            <TabsTrigger value="areas" className="flex-1 min-w-[96px]">
              <FolderTree className="mr-2 h-4 w-4 shrink-0" /> Áreas
            </TabsTrigger>
            <TabsTrigger value="cargos" className="flex-1 min-w-[96px]">
              <Briefcase className="mr-2 h-4 w-4 shrink-0" /> Cargos
            </TabsTrigger>
            <TabsTrigger value="puestos" className="flex-1 min-w-[96px]">
              <Network className="mr-2 h-4 w-4 shrink-0" /> Puestos
            </TabsTrigger>
          </TabsList>

          {/* ================= ÁREAS ================= */}
          <TabsContent value="areas" className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-base font-semibold text-ink">Áreas</h3>
                <p className="text-sm text-muted-foreground">
                  Define la estructura interna de áreas y subáreas de esta entidad.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SiteCorpSelect
                  value={statusFilter}
                  onValueChange={(value) => setStatusFilter(value as StatusFilter)}
                >
                  <SelectItem value="active">Activas</SelectItem>
                  <SelectItem value="inactive">Inactivas</SelectItem>
                  <SelectItem value="all">Todas</SelectItem>
                </SiteCorpSelect>
                {canManage && (
                  <SiteCorpButton onClick={() => openCreateAreaDialog(null)}>
                    <Plus className="mr-2 h-4 w-4" /> Nueva área
                  </SiteCorpButton>
                )}
              </div>
            </div>

            {areas.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-12">
                <FolderTree className="mb-4 h-12 w-12 text-muted-foreground" />
                <h4 className="mb-1 text-base font-semibold text-ink">No hay áreas configuradas.</h4>
                <p className="mb-4 text-sm text-muted-foreground">
                  Comienza creando la estructura interna de esta entidad.
                </p>
                {canManage && (
                  <SiteCorpButton onClick={() => openCreateAreaDialog(null)}>
                    <Plus className="mr-2 h-4 w-4" /> Crear primera área
                  </SiteCorpButton>
                )}
              </div>
            ) : tree.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-12">
                <p className="text-sm text-muted-foreground">
                  {statusFilter === "inactive"
                    ? "No hay áreas inactivas."
                    : "No hay áreas que coincidan con el filtro seleccionado."}
                </p>
              </div>
            ) : (
              <div className="min-w-0 space-y-0.5">
                {tree.map(node => renderNode(node))}
              </div>
            )}
          </TabsContent>

          {/* ================= CARGOS ================= */}
          <TabsContent value="cargos" className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-base font-semibold text-ink">Cargos</h3>
                <p className="text-sm text-muted-foreground">
                  Define los cargos de la entidad, su área y grupo salarial.
                </p>
              </div>
              {canManage && (
                <SiteCorpButton onClick={openCreateJobDialog}>
                  <Plus className="mr-2 h-4 w-4" /> Nuevo cargo
                </SiteCorpButton>
              )}
            </div>

            {/* Filters */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <SiteCorpSelect
                value={areaFilter}
                onValueChange={(value) => setAreaFilter(value)}
              >
                <SelectItem value="all">Todas las áreas</SelectItem>
                {sortedAreas.filter(a => a.is_active).map(area => (
                  <SelectItem key={area.id} value={area.id}>
                    {area.name}
                  </SelectItem>
                ))}
              </SiteCorpSelect>
              <SiteCorpSelect
                value={categoryFilter}
                onValueChange={(value) => setCategoryFilter(value)}
              >
                <SelectItem value="all">Todas las categorías</SelectItem>
                {categoryFilterOptions.map(category => (
                  <SelectItem key={category.id} value={category.id}>
                    {category.name}
                  </SelectItem>
                ))}
                <SelectItem value="none">Sin categoría ocupacional</SelectItem>
              </SiteCorpSelect>
              <SiteCorpSelect
                value={statusFilter}
                onValueChange={(value) => setStatusFilter(value as StatusFilter)}
              >
                <SelectItem value="active">Activos</SelectItem>
                <SelectItem value="inactive">Inactivos</SelectItem>
                <SelectItem value="all">Todos</SelectItem>
              </SiteCorpSelect>
            </div>

            {/* Cargos históricos sin categoría ocupacional */}
            {jobsMissingCategory > 0 && (
              <SiteCorpAlert type="warning">
                {jobsMissingCategory === 1
                  ? "1 cargo activo no tiene categoría ocupacional configurada."
                  : `${jobsMissingCategory} cargos activos no tienen categoría ocupacional configurada.`}{" "}
                Complétala editando el cargo; no se ha asignado ninguna categoría automáticamente.
              </SiteCorpAlert>
            )}

            {/* Empty state */}
            {jobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-12">
                <Briefcase className="mb-4 h-12 w-12 text-muted-foreground" />
                <h4 className="mb-1 text-base font-semibold text-ink">No hay cargos configurados.</h4>
                <p className="mb-4 text-sm text-muted-foreground">
                  Comienza creando los cargos que conformarán la plantilla de esta entidad.
                </p>
                {canManage && (
                  <SiteCorpButton onClick={openCreateJobDialog}>
                    <Plus className="mr-2 h-4 w-4" /> Crear primer cargo
                  </SiteCorpButton>
                )}
              </div>
            ) : filteredJobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-12">
                <p className="text-sm text-muted-foreground">
                  {statusFilter === "inactive"
                    ? "No hay cargos inactivos."
                    : "No hay cargos que coincidan con el filtro seleccionado."}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Group jobs by area (ordered by area.hierarchy_order, then job.hierarchy_order) */}
                {(statusFilter === "active"
                  ? sortedAreas.filter(a => a.is_active)
                  : sortedAreas
                ).map(area => {
                  const areaJobs = filteredJobs.filter(j => j.area_id === area.id)
                  if (areaJobs.length === 0) return null

                  return (
                    <div key={area.id} className="space-y-2">
                      <h4 className="flex items-center gap-2 text-sm font-semibold text-ink">
                        <span>{area.name}</span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                          Orden {area.hierarchy_order}
                        </span>
                      </h4>
                      <div className="space-y-2">
                        {areaJobs.map(job => (
                          <div
                            key={job.id}
                            className="flex flex-col gap-2 rounded-xl border border-border bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                              <span className="text-sm font-medium text-ink">
                                {job.name}
                              </span>
                              <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                                Orden {job.hierarchy_order}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                Grupo: {job.salary_group
                                  ? toRomanNumeral(job.salary_group.sequence_number)
                                  : "N/A"}
                              </span>
                              <span className="text-sm text-muted-foreground">
                                {job.salary_group?.current_value
                                  ? `${job.salary_group.current_value.amount.toLocaleString("es-CU", {
                                      minimumFractionDigits: 2,
                                    })} ${job.salary_group.current_value.currency_code}`
                                  : "Sin salario"}
                              </span>
                              {job.occupational_category ? (
                                <SiteCorpStatusBadge status="info">
                                  {job.occupational_category.name}
                                </SiteCorpStatusBadge>
                              ) : (
                                <SiteCorpStatusBadge status="warning">
                                  {NO_OCCUPATIONAL_CATEGORY_LABEL}
                                </SiteCorpStatusBadge>
                              )}
                              <SiteCorpStatusBadge status={job.is_active ? "success" : "neutral"}>
                                {job.is_active ? "Activo" : "Inactivo"}
                              </SiteCorpStatusBadge>
                            </div>

                            {canManage && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditJobDialog(job)}
                                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-ink"
                                  aria-label="Editar cargo"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                                {job.is_active ? (
                                                                                                  <button
                                                                                                    type="button"
                                                                                                    onClick={() => handleToggleActiveJob(job)}
                                                                                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-sitecorp-danger"
                                                                                                    aria-label="Desactivar cargo"
                                                                                                  >
                                                                                                    <PowerOff className="h-4 w-4" />
                                                                                                  </button>
                                                                                                ) : (
                                                                                                  <button
                                                                                                    type="button"
                                                                                                    onClick={() => handleToggleActiveJob(job)}
                                                                                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-ink"
                                                                                                    aria-label="Reactivar cargo"
                                                                                                  >
                                                                                                    <Power className="h-4 w-4" />
                                                                                                  </button>
                                                                                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </TabsContent>

          {/* ================= PUESTOS ================= */}
          <TabsContent value="puestos" className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-base font-semibold text-ink">Puestos</h3>
                <p className="text-sm text-muted-foreground">
                  Define los puestos autorizados de la plantilla a partir de los cargos.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SiteCorpButton
                  variant="outline"
                  onClick={handleExportAnexo14}
                  disabled={exporting || positions.length === 0}
                  title="Descargar el Anexo 14 con la estructura de puestos (sólo puestos)"
                >
                  {exporting ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="mr-2 h-4 w-4" />
                  )}
                  {exporting ? "Generando Anexo 14..." : "Exportar Anexo 14"}
                </SiteCorpButton>
                {canManage && activeJobs.length > 0 && (
                  <SiteCorpButton onClick={openCreatePositionDialog}>
                    <Plus className="mr-2 h-4 w-4" /> Nuevo puesto
                  </SiteCorpButton>
                )}
              </div>
            </div>

            {/* Sin cargos activos: requisito previo */}
            {activeJobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-12">
                <Briefcase className="mb-4 h-12 w-12 text-muted-foreground" />
                <h4 className="mb-1 text-base font-semibold text-ink">No hay cargos activos.</h4>
                <p className="mb-4 text-sm text-muted-foreground">
                  Primero debes crear al menos un cargo para poder crear puestos.
                </p>
                <SiteCorpButton variant="outline" onClick={() => setActiveTab("cargos")}>
                  <Briefcase className="mr-2 h-4 w-4" /> Ir a Cargos
                </SiteCorpButton>
              </div>
            ) : positions.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-12">
                <Network className="mb-4 h-12 w-12 text-muted-foreground" />
                <h4 className="mb-1 text-base font-semibold text-ink">No hay puestos configurados todavía.</h4>
                <p className="mb-4 text-sm text-muted-foreground">
                  Crea los puestos autorizados a partir de los cargos de esta entidad.
                </p>
                {canManage && (
                  <SiteCorpButton onClick={openCreatePositionDialog}>
                    <Plus className="mr-2 h-4 w-4" /> Crear primer puesto
                  </SiteCorpButton>
                )}
              </div>
            ) : (
              <>
                {/* Filtros y búsqueda */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <SiteCorpInput
                      value={positionSearch}
                      onChange={(e) => setPositionSearch(e.target.value)}
                      placeholder="Buscar por puesto, cargo o área..."
                      className="pl-9"
                    />
                  </div>
                  <SiteCorpSelect
                    value={areaFilter}
                    onValueChange={(value) => {
                      setAreaFilter(value)
                      setJobFilter("all")
                    }}
                  >
                    <SelectItem value="all">Todas las áreas</SelectItem>
                    {sortedAreas.filter(a => a.is_active).map(area => (
                      <SelectItem key={area.id} value={area.id}>
                        {area.name}
                      </SelectItem>
                    ))}
                  </SiteCorpSelect>
                  <SiteCorpSelect
                    value={jobFilter}
                    onValueChange={(value) => setJobFilter(value)}
                  >
                    <SelectItem value="all">Todos los cargos</SelectItem>
                    {jobFilterOptions.map(job => (
                      <SelectItem key={job.id} value={job.id}>
                        {job.name}{!job.is_active ? " (inactivo)" : ""}
                      </SelectItem>
                    ))}
                  </SiteCorpSelect>
                  <SiteCorpSelect
                    value={statusFilter}
                    onValueChange={(value) => setStatusFilter(value as StatusFilter)}
                  >
                    <SelectItem value="active">Activos</SelectItem>
                    <SelectItem value="inactive">Inactivos</SelectItem>
                    <SelectItem value="all">Todos</SelectItem>
                  </SiteCorpSelect>
                </div>

                {filteredPositions.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-12">
                    <p className="text-sm text-muted-foreground">
                      No hay puestos que coincidan con la búsqueda o el filtro seleccionado.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredPositions.map(position => {
                      const salary = resolvePositionSalary(position)
                      return (
                        <div
                          key={position.id}
                          className="rounded-xl border border-border bg-white p-4"
                        >
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="flex min-w-0 flex-1 flex-col gap-3">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span className="text-sm font-semibold text-ink">
                                {position.name}
                              </span>
                              <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                                Orden {position.position_order}
                              </span>
                              <SiteCorpStatusBadge status={position.is_active ? "success" : "neutral"}>
                                {position.is_active ? "Activo" : "Inactivo"}
                              </SiteCorpStatusBadge>
                              {position.schedule_mode === "ROTATIVO" && (
                                <SiteCorpStatusBadge status="info">
                                  {SCHEDULE_MODE_LABELS[position.schedule_mode]}
                                </SiteCorpStatusBadge>
                              )}
                            </div>

                            {/* Información principal del Puesto. Categoría ocupacional,
                                nivel de preparación y grupo escala se muestran derivados
                                del Cargo; sólo la cantidad autorizada es del Puesto. */}
                            <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
                              <div>
                                <dt className="text-xs text-muted-foreground">Categoría Ocupacional</dt>
                                <dd className="text-sm font-medium text-ink">
                                  {position.job?.occupational_category_id
                                    ? categoryNameById[position.job.occupational_category_id] ||
                                      NO_OCCUPATIONAL_CATEGORY_LABEL
                                    : NO_OCCUPATIONAL_CATEGORY_LABEL}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-xs text-muted-foreground">No. de puestos</dt>
                                <dd className="text-sm font-medium text-ink">
                                  {position.authorized_quantity}
                                </dd>
                                <p className="text-[11px] text-muted-foreground">Cantidad autorizada</p>
                              </div>
                              <div>
                                <dt className="text-xs text-muted-foreground">Nivel de preparación</dt>
                                <dd className="text-sm font-medium text-ink">
                                  {formatPreparationLevels(
                                    position.job ? preparationLevelsByJob[position.job.id] : undefined
                                  ) || NO_PREPARATION_LEVEL_LABEL}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-xs text-muted-foreground">Grupo escala</dt>
                                <dd className="text-sm font-medium text-ink">
                                  {position.job?.salary_group
                                    ? toRomanNumeral(position.job.salary_group.sequence_number)
                                    : "N/A"}
                                </dd>
                              </div>
                            </dl>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                              <span>Área: {position.job?.area?.name || "—"}</span>
                              <span>Cargo: {position.job?.name || "—"}</span>
                              <span>
                                Salario:{" "}
                                {salary ? (
                                  `${salary.amount.toLocaleString("es-CU", {
                                    minimumFractionDigits: 2,
                                  })} ${salary.currency_code}`
                                ) : (
                                  <span className="italic">
                                    {applicableScaleId ? "Salario no configurado" : "Sin escala configurada"}
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>

                          {canManage && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditPositionDialog(position)}
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-ink"
                                aria-label="Editar puesto"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              {position.is_active ? (
                                <button
                                  type="button"
                                  onClick={() => handleToggleActivePosition(position)}
                                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-sitecorp-danger"
                                  aria-label="Desactivar puesto"
                                >
                                  <PowerOff className="h-4 w-4" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleToggleActivePosition(position)}
                                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-ink"
                                  aria-label="Reactivar puesto"
                                >
                                  <Power className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          )}
                          </div>

                          {/* Fase 11A.3: información laboral del puesto */}
                          <PositionWorkDetail position={position} />
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </TabsContent>
        </Tabs>
      </SiteCorpCard>

      {/* New / Edit Area Dialog */}
      <Dialog
        open={areaDialogOpen}
        onOpenChange={(open) => {
          setAreaDialogOpen(open)
          if (!open) {
            setEditingArea(null)
            setDefaultParentAreaId(null)
            setFormError(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-[480px] max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingArea ? "Editar área" : defaultParentAreaId ? "Nueva subárea" : "Nueva área"}
            </DialogTitle>
            <DialogDescription>
              {editingArea
                ? "Modifica los datos del área."
                : defaultParentAreaId
                  ? "Crea una nueva subárea dentro del área seleccionada."
                  : "Crea una nueva área para esta entidad."}
            </DialogDescription>
          </DialogHeader>
          <AreaForm
            entityId={entityId!}
            areas={areas}
            editingArea={editingArea}
            defaultParentId={defaultParentAreaId}
            onSuccess={handleAreaSave}
            onCancel={() => {
              setAreaDialogOpen(false)
              setEditingArea(null)
              setDefaultParentAreaId(null)
              setFormError(null)
            }}
          />
        </DialogContent>
      </Dialog>

      {/* New / Edit Job Dialog */}
      <Dialog
        open={jobDialogOpen}
        onOpenChange={(open) => {
          setJobDialogOpen(open)
          if (!open) {
            setEditingJob(null)
            setFormError(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-[600px] max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingJob ? "Editar cargo" : "Nuevo cargo"}</DialogTitle>
            <DialogDescription>
              {editingJob
                ? "Modifica los datos, la clasificación laboral y la retribución del cargo."
                : "Crea un nuevo cargo para esta entidad: información general, clasificación laboral y retribución."}
            </DialogDescription>
          </DialogHeader>
          <JobForm
            entityId={entityId!}
            editingJob={editingJob}
            onSuccess={handleJobSave}
            onCancel={() => {
              setJobDialogOpen(false)
              setEditingJob(null)
              setFormError(null)
            }}
          />
        </DialogContent>
      </Dialog>

      {/* New / Edit Position Dialog */}
      <Dialog
        open={positionDialogOpen}
        onOpenChange={(open) => {
          setPositionDialogOpen(open)
          if (!open) {
            setEditingPosition(null)
            setFormError(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-[660px] max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingPosition ? "Editar puesto" : "Nuevo puesto"}</DialogTitle>
            <DialogDescription>
              {editingPosition
                ? "Modifica los datos, la ubicación, la jornada, el horario habitual y el contenido de trabajo del puesto."
                : "Crea un puesto a partir de un cargo de esta entidad, con su ubicación, jornada, horario habitual y contenido de trabajo."}
            </DialogDescription>
          </DialogHeader>
          <PositionForm
            entityId={entityId!}
            jobs={positionJobOptions}
            applicableScaleId={applicableScaleId}
            salaryValuesByGroup={salaryValuesByGroup}
            editingPosition={editingPosition}
            onSuccess={handlePositionSave}
            onCancel={() => {
              setPositionDialogOpen(false)
              setEditingPosition(null)
              setFormError(null)
            }}
          />
        </DialogContent>
      </Dialog>


      <Dialog
        open={Boolean(toggleConfirm)}
        onOpenChange={(open) => {
          if (!open && !toggling) setToggleConfirm(null)
        }}
      >
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>
              {toggleConfirm?.nextActive ? "Reactivar" : "Desactivar"}{" "}
              {toggleConfirm?.kind === "area"
                ? "área"
                : toggleConfirm?.kind === "job"
                  ? "cargo"
                  : "puesto"}
            </DialogTitle>
            <DialogDescription>
              ¿Confirma que desea {toggleConfirm?.nextActive ? "reactivar" : "desactivar"}{" "}
              <strong className="text-ink">"{toggleConfirm?.name}"</strong>?
            </DialogDescription>
          </DialogHeader>
          {toggleConfirm?.warning && (
            <SiteCorpAlert type="warning">{toggleConfirm.warning}</SiteCorpAlert>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <SiteCorpButton
              type="button"
              variant="outline"
              disabled={toggling}
              onClick={() => setToggleConfirm(null)}
            >
              Cancelar
            </SiteCorpButton>
            <SiteCorpButton
              type="button"
              variant={toggleConfirm?.nextActive ? "default" : "destructive"}
              disabled={toggling}
              onClick={executeToggleConfirm}
            >
              {toggling
                ? "Procesando..."
                : toggleConfirm?.nextActive
                  ? "Reactivar"
                  : "Desactivar"}
            </SiteCorpButton>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/**
 * Información laboral del puesto (Fase 11A.3): lugar de trabajo, jornada,
 * horario habitual y descanso. Datos estructurales del puesto: los trabajadores
 * asignados al mismo puesto los comparten.
 */
const PositionWorkDetail = ({ position }: { position: OrganizationPosition }) => {
  const [open, setOpen] = React.useState(false)

  const segments = position.schedule_segments || []
  const mode = position.schedule_mode ?? "REGULAR"
  const isRotativo = mode === "ROTATIVO"
  const computedShiftHours = isRotativo
    ? computeShiftDurationHours(position.shift_start_time, position.shift_end_time)
    : null
  const jornada = formatJornada(position)
  const scheduleSummary = formatPositionScheduleSummary(position, segments)
  const shiftDetailText = isRotativo ? formatShiftScheduleText(position) : null
  const descanso = formatBreak(position.break_minutes)
  const configured = hasWorkInfo(position, segments) || !!position.work_content

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
        <span>
          Lugar: <span className="text-ink">{position.work_location || NO_WORK_INFO_LABEL}</span>
        </span>
        <span>
          Jornada: <span className="text-ink">{jornada || NO_WORK_INFO_LABEL}</span>
        </span>
        <span>
          Horario: <span className="text-ink">{scheduleSummary || NO_WORK_INFO_LABEL}</span>
        </span>
        {configured && (
          <button
            type="button"
            onClick={() => setOpen(prev => !prev)}
            className="font-medium text-sitecorp-primary underline-offset-2 hover:underline"
          >
            {open ? "Ocultar detalle" : "Ver detalle"}
          </button>
        )}
      </div>

      {open && configured && (
        <div className="mt-3 rounded-lg border border-border bg-muted/30 p-3">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Lugar de trabajo</dt>
              <dd className="text-sm text-ink">{position.work_location || NO_WORK_INFO_LABEL}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Jornada</dt>
              <dd className="text-sm text-ink">
                {isRotativo ? (
                  <span>{jornada}</span>
                ) : (
                  <>
                    {position.daily_hours !== null && position.daily_hours !== undefined && (
                      <span className="mr-2 block">{position.daily_hours} h/día</span>
                    )}
                    {position.weekly_hours !== null && position.weekly_hours !== undefined && (
                      <span className="mr-2 block">{position.weekly_hours} h/semana</span>
                    )}
                    {position.monthly_hours !== null && position.monthly_hours !== undefined && (
                      <span className="mr-2 block">{position.monthly_hours} h/mes</span>
                    )}
                    {!jornada && NO_WORK_INFO_LABEL}
                  </>
                )}
              </dd>
            </div>
            {isRotativo && (
              <>
                <div>
                  <dt className="text-xs text-muted-foreground">Modalidad</dt>
                  <dd className="text-sm font-medium text-ink">
                    {SCHEDULE_MODE_LABELS[mode]}
                    {computedShiftHours !== null ? ` (${formatHoursValue(computedShiftHours)} h/turno)` : ""}
                  </dd>
                </div>
                {position.excess_percent != null && (
                  <div>
                    <dt className="text-xs text-muted-foreground">% por exceso</dt>
                    <dd className="text-sm text-ink">{formatHoursValue(position.excess_percent)}%</dd>
                  </div>
                )}
              </>
            )}
            <div>
              <dt className="text-xs text-muted-foreground">
                {isRotativo ? "Horario del turno" : "Horario"}
              </dt>
              <dd className="text-sm text-ink">
                {isRotativo ? (
                  shiftDetailText || position.schedule_notes || NO_WORK_INFO_LABEL
                ) : formatScheduleByDay(segments).length === 0 ? (
                  NO_WORK_INFO_LABEL
                ) : (
                  <ul className="space-y-0.5">
                    {formatScheduleByDay(segments).map(row => (
                      <li key={row.day}>
                        <span className="font-medium">{row.day}</span>{" "}
                        <span className="text-muted-foreground">{row.ranges}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Descanso</dt>
              <dd className="text-sm text-ink">{descanso || NO_WORK_INFO_LABEL}</dd>
            </div>
            {position.schedule_notes && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-muted-foreground">Observaciones del horario</dt>
                <dd className="text-sm text-ink">{position.schedule_notes}</dd>
              </div>
            )}
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">Funciones / contenido de trabajo</dt>
              <dd className="text-sm text-ink">
                <a
                  href={`/settings/work-contents?positionId=${position.id}`}
                  className="font-medium text-sitecorp-primary hover:underline"
                >
                  Gestionar perfiles de funciones de este puesto en Ajustes
                </a>
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  )
}

export default EntitySettingsStaffing
