import * as React from "react"
import { useParams, useNavigate, useSearchParams } from "react-router-dom"
import { useActiveEntityId, useCurrentEntity } from "@/contexts/CurrentEntityContext"
import { useQueryClient } from "@tanstack/react-query"
import { invalidateContractAlertData } from "@/modules/contracts/presentation/hooks/use-contract-alerts"
import { extractErrorMessage } from "@/utils/error-message"
import { showSuccess, showError } from "@/utils/toast"
import { SiteCorpPageHeader } from "@/shared/components/ui/sitecorp-page-header"
import { SiteCorpCard } from "@/shared/components/ui/sitecorp-card"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { SiteCorpStatusBadge } from "@/shared/components/ui/sitecorp-status-badge"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { SiteCorpSelect } from "@/shared/components/ui/sitecorp-select"
import { Label } from "@/shared/components/ui/label"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/shared/components/ui/dialog"
import {
  ArrowLeft,
  Pencil,
  User,
  MapPin,
  Phone,
  Mail,
  Calendar,
  Briefcase,
  UserCheck,
  FileText,
  ArrowRightLeft,
  UserMinus,
  UserPlus,
  FileSignature,
  AlertTriangle,
  Wallet,
  Layers,
} from "lucide-react"
import { Tabs, TabsContent } from "@/shared/components/ui/tabs"
import { SiteCorpTabsList, SiteCorpTabTrigger } from "@/shared/components/ui/sitecorp-tabs"
import WorkerVacationsTab from "@/modules/vacations-licenses/vacations/presentation/components/WorkerVacationsTab"
import WorkerMedicalCertificatesTab from "@/modules/vacations-licenses/medical-certificates/presentation/components/WorkerMedicalCertificatesTab"
import { WorkerAdditionalInfoTab } from "@/modules/training"
import { useEntityPermissions } from "@/modules/access-control/presentation/hooks/use-entity-permissions"
import { useEntityPlan } from "@/modules/entity-plans"
import { toRomanNumeral } from "@/utils/roman-numerals"
import { formatIsoDateToDisplay, todayIsoInCuba } from "@/utils/cuba-date"
import { CUBA_PROVINCES_FULL, cubaMunicipalityOptions } from "@/data/cuba-locations-full"
import { WorkerForm } from "@/modules/people/presentation/components/WorkerForm"
import { WorkerDocumentsTab } from "@/modules/people/presentation/components/WorkerDocumentsTab"
import {
  cancelScheduledWorkerSeparation,
  drivingLicenseLabels,
  loadWorkerExpedienteView,
  registerWorkerExpedienteContract,
  saveWorkerExpedienteLicenseIds,
  saveWorkerExpedientePersonalData,
  validatePersonProfileFields,
  validateWorkerContractInput,
  ageRange,
  calculateAge,
  calculateTenure,
  activeContractsOf,
  assignmentOfContract,
  canOfferPluriempleo,
  employmentMovementLabel,
  resolveContractTarget,
  selectedContractOf,
  type CatalogOption,
  type CatalogRow,
  type WorkerEmploymentMovement,
  type WorkerExpediente as WorkerDetail,
  type WorkerExpedienteInput,
} from "@/modules/people"
import { DrivingLicenseSelector } from "@/modules/people/presentation/components/DrivingLicenseSelector"
import { AcademicDegreeCheckboxes } from "@/modules/people/presentation/components/AcademicDegreeCheckboxes"
import {
  academicCategoryLabel,
  formatAcademicAmount,
  loadAcademicCategoryPayment,
  type AcademicCategoryPaymentResolution,
} from "@/modules/organization-structure"
import ChangePositionDialog from "@/modules/people/presentation/components/ChangePositionDialog"
import SeparateWorkerDialog from "@/modules/people/presentation/components/SeparateWorkerDialog"
import ReincorporateWorkerDialog from "@/modules/people/presentation/components/ReincorporateWorkerDialog"
import { RepresentativeSelect } from "@/modules/representatives/presentation/components/RepresentativeSelect"
import {
  NO_WORK_INFO_LABEL,
  ROTATIVO_SCHEDULE_ENABLED,
  SCHEDULE_MODE_LABELS,
  computeShiftDurationHours,
  fetchPositionScheduleSegments,
  formatBreak,
  formatHoursValue,
  formatJornada,
  formatScheduleByDay,
  formatShiftScheduleText,
  resolveOvernightShiftRealDate,
  type PositionScheduleSegment,
} from "@/modules/organization-structure"
import ChangeContractDialog from "@/modules/people/presentation/components/ChangeContractDialog"
import PluriemployContractDialog from "@/modules/people/presentation/components/PluriemployContractDialog"
import EditAssignmentFirstShiftDialog from "@/modules/people/presentation/components/EditAssignmentFirstShiftDialog"
import { ContractFormalizationAlerts } from "@/modules/contracts/presentation/components/ContractFormalizationAlerts"
import {
  ContractRetributionFields,
  ContractSignatureFields,
} from "@/modules/contracts/presentation/components/ContractConditionsFields"
import { ContractFormalizationSummary } from "@/modules/contracts/presentation/components/ContractFormalizationSummary"
import { ContractRetributionSummary } from "@/modules/contracts/presentation/components/ContractRetributionSummary"
import { CurrentContractSummary } from "@/modules/contracts/presentation/components/CurrentContractSummary"
import { ContractualTimeline } from "@/modules/contracts/presentation/components/ContractualTimeline"
import { AddendumDetailDialog } from "@/modules/contracts/presentation/components/AddendumDetailDialog"
import type { RepresentativePositionRow } from "@/modules/representatives"
import { SelectItem } from "@/shared/components/ui/select"
import {
  fetchSalaryValuesForGroups,
  salaryForGroup,
  formatSalary,
  type SalaryValue,
} from "@/modules/organization-structure"
import {
  ADDENDUM_STATUS_BADGE,
  ADDENDUM_STATUS_LABELS,
  CONTRACT_ALERT_META,
  EMPTY_FORMALIZATION_PENDING,
  SALARY_CHANGE_TYPE_LABELS,
  addendumReasonLabel,
  buildComponentsPayload,
  deadlineLabel,
  fetchComponentsByContract,
  fetchPaymentMethods,
  fetchWorkerAddendums,
  fetchWorkerContractAlert,
  fetchWorkerContractualConditions,
  fetchWorkerSalaryHistory,
  formatConditionDate,
  formatContractDate,
  formatContractMoney,
  hasInvalidComponent,
  isAddendumPending,
  type CompensationComponentDraft,
  type ContractAddendum,
  type ContractAlertRow,
  type ContractCompensationComponent,
  type ContractFormalizationPending,
  type PaymentMethodOption,
  type WorkerContractualConditions,
  type WorkerSalaryHistoryEntry,
} from "@/modules/contracts"
import { ContractAddendumsSection } from "@/modules/contracts/presentation/components/ContractAddendumsSection"
import type {
  CurrentContractInfo,
  WorkerCurrentSituation,
} from "@/shared/components/worker-action-contracts"

/**
 * La ficha laboral se describe con el modelo del dominio Personas (`WorkerExpediente`,
 * importado como `WorkerDetail` para conservar el nombre que ya usaba la aplicación): la
 * persona con su trayectoria (asignaciones y contratos) y el vocabulario de las columnas.
 */
type Catalog = CatalogRow

const WorkerDetail = () => {
  const { workerId } = useParams<{ workerId: string }>()
  const entityId = useActiveEntityId()
  const { currentEntity } = useCurrentEntity()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const initialTab = searchParams.get("tab") || "resumen"
  const [activeWorkerTab, setActiveWorkerTab] = React.useState<string>(initialTab)

  React.useEffect(() => {
    const requestedTab = searchParams.get("tab")
    if (requestedTab) {
      setActiveWorkerTab(requestedTab)
    }
  }, [searchParams])

  const [worker, setWorker] = React.useState<WorkerDetail | null>(null)
  const [genders, setGenders] = React.useState<Catalog[]>([])
  const [maritalStatuses, setMaritalStatuses] = React.useState<Catalog[]>([])
  const [educationLevels, setEducationLevels] = React.useState<Catalog[]>([])
  const [skinColors, setSkinColors] = React.useState<Catalog[]>([])
  // Fase 11A.4: licencias de conducción (catálogo global + selección del trabajador)
  const [licenseCategories, setLicenseCategories] = React.useState<CatalogOption[]>([])
  const [licenseIds, setLicenseIds] = React.useState<string[]>([])
  const [applicableScaleId, setApplicableScaleId] = React.useState<string | null>(null)
    const [applicableScaleName, setApplicableScaleName] = React.useState<string | null>(null)
    const [salaryValuesByGroup, setSalaryValuesByGroup] = React.useState<Record<string, SalaryValue | null>>({})
    // Antigüedad del trabajador (calculada desde hire_date)
    const [tenure, setTenure] = React.useState<{ years: number; months: number; totalMonths: number; humanDescription: string } | null>(null)
    // Pago por antigüedad aplicable
    const [tenurePayment, setTenurePayment] = React.useState<{ amount: number; from_months: number; to_months: number | null } | null>(null)
    // Pago por categoría académica (Máster / Doctor) resuelto por la función central
    const [academicPayment, setAcademicPayment] =
      React.useState<AcademicCategoryPaymentResolution | null>(null)
    const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [canManage, setCanManage] = React.useState(false)
  const [editDialogOpen, setEditDialogOpen] = React.useState(false)
  const [contractTypes, setContractTypes] = React.useState<{ id: string; name: string; code: string }[]>([])
  const [contractDialogOpen, setContractDialogOpen] = React.useState(false)
  const [changePositionOpen, setChangePositionOpen] = React.useState(false)
  const [separateOpen, setSeparateOpen] = React.useState(false)
  const [reincorporateOpen, setReincorporateOpen] = React.useState(false)
  const [changeContractOpen, setChangeContractOpen] = React.useState(false)
  const [editFirstShiftOpen, setEditFirstShiftOpen] = React.useState(false)
  // Pluriempleo: alta del segundo contrato y contrato seleccionado en la ficha.
  const [pluriempleoOpen, setPluriempleoOpen] = React.useState(false)
  const [selectedContractId, setSelectedContractId] = React.useState<string | null>(null)
  const [movements, setMovements] = React.useState<WorkerEmploymentMovement[]>([])
  const [salaryHistory, setSalaryHistory] = React.useState<WorkerSalaryHistoryEntry[]>([])
  // Fase 11A.6: anexos al contrato y condiciones contractuales formalizadas vigentes
  const [addendums, setAddendums] = React.useState<ContractAddendum[]>([])
  const [contractualConditions, setContractualConditions] =
    React.useState<WorkerContractualConditions | null>(null)
  // Centro de contratación: detalle de un anexo abierto desde la timeline
  const [timelineAddendumId, setTimelineAddendumId] = React.useState<string | null>(null)
  const [timelineDetailOpen, setTimelineDetailOpen] = React.useState(false)
  const queryClient = useQueryClient()
  // Vacaciones (Fase 18): permisos internos efectivos de la entidad.
  const { has: hasEntityPermission } = useEntityPermissions(entityId)
  const { canAccessTrainingSst, loading: entityPlanLoading } = useEntityPlan(entityId)
  const canViewVacations = hasEntityPermission(["vacations.view", "vacations.manage"])
  const canManageVacations = hasEntityPermission(["vacations.manage"])
  // Certificados médicos (Fase 19)
  const canViewMedicalCerts = hasEntityPermission(["medical_certificates.view", "medical_certificates.manage"])
  const canManageMedicalCerts = hasEntityPermission(["medical_certificates.manage"])
  // Capacitación y SST (paquete opcional en el plan de la entidad)
  const canViewTrainingSst =
    canAccessTrainingSst &&
    hasEntityPermission(["training.view", "training.manage", "sst.view", "sst.manage"])

  React.useEffect(() => {
    if (!entityPlanLoading && activeWorkerTab === "informacion-adicional" && !canViewTrainingSst) {
      setActiveWorkerTab("resumen")
    }
  }, [entityPlanLoading, activeWorkerTab, canViewTrainingSst])
  const [contractAlert, setContractAlert] = React.useState<ContractAlertRow | null>(null)
  // Fase 11A.3: horario habitual del puesto vigente (no se copia al trabajador)
  const [positionSegments, setPositionSegments] = React.useState<PositionScheduleSegment[]>([])
  const [contractForm, setContractForm] = React.useState<{
    contractTypeId: string
    startDate: string
    endDate: string
    representativeAssignmentId: string | null
    // Fase 11A.5: condiciones formalizadas del contrato
    signatureDate: string
    signaturePlace: string
    paymentMethodId: string
    paymentSchedule: string
    components: CompensationComponentDraft[]
  }>({
    contractTypeId: "",
    startDate: "",
    endDate: "",
    representativeAssignmentId: null,
    signatureDate: "",
    signaturePlace: "",
    paymentMethodId: "",
    paymentSchedule: "",
    components: [],
  })
  // Fase 11A.5: catálogo de formas de pago, checklist y conceptos por contrato
  const [paymentMethods, setPaymentMethods] = React.useState<PaymentMethodOption[]>([])
  const [representatives, setRepresentatives] = React.useState<RepresentativePositionRow[]>([])
  const [formalizationPending, setFormalizationPending] =
    React.useState<ContractFormalizationPending | null>(null)
  const [componentsByContract, setComponentsByContract] = React.useState<
    Record<string, ContractCompensationComponent[]>
  >({})
  const [contractSubmitting, setContractSubmitting] = React.useState(false)
  const [cancellingScheduledSeparation, setCancellingScheduledSeparation] = React.useState(false)
  const [actionError, setActionError] = React.useState<string | null>(null)

  const currentAssignment = React.useMemo(() => {
    if (!worker?.assignments) return null
    const today = todayIsoInCuba()
    return (
      worker.assignments.find(
        (a) =>
          a.is_current &&
          (!a.start_date || a.start_date <= today) &&
          (!a.end_date || a.end_date >= today)
      ) ||
      worker.assignments.find(
        (a) => a.is_current && (!a.start_date || a.start_date <= today) && !a.end_date
      ) ||
      null
    )
  }, [worker])

  const sortedAssignments = React.useMemo(() => {
    if (!worker?.assignments) return []
    return [...worker.assignments].sort((a, b) => (a.start_date < b.start_date ? 1 : -1))
  }, [worker])

  const sortedContracts = React.useMemo(() => {
    if (!worker?.contracts) return []
    return [...worker.contracts].sort((a, b) => (a.start_date < b.start_date ? 1 : -1))
  }, [worker])

  // Pluriempleo: la persona conserva UNA ficha con DOS contratos vigentes como máximo.
  const activeContracts = React.useMemo(() => activeContractsOf(worker), [worker])
  const isPluriempleo = activeContracts.length > 1
  // La opción «Pluriempleo» sólo se ofrece con la interfaz habilitada, el trabajador
  // activo y EXACTAMENTE un contrato vigente (ver `pluriempleo.rules.ts`).
  const canOfferPluriempleoOption = React.useMemo(() => canOfferPluriempleo(worker), [worker])

  // Contrato sobre el que opera la ficha: el seleccionado o, si no, el vigente.
  const displayContract = React.useMemo(
    () => selectedContractOf(worker, selectedContractId),
    [worker, selectedContractId]
  )

  // Identificación del contrato afectado por las operaciones contractuales: sólo viaja
  // con DOS contratos vigentes (con uno la RPC resuelve el contrato como siempre).
  const contractTarget = React.useMemo(
    () => resolveContractTarget(worker, displayContract?.id ?? null),
    [worker, displayContract]
  )

  // Asignación del contrato mostrado (con un solo contrato, la situación vigente actual).
  const displayAssignment = React.useMemo(
    () => (isPluriempleo ? assignmentOfContract(worker, displayContract) : currentAssignment),
    [isPluriempleo, worker, displayContract, currentAssignment]
  )

  const lastAssignment = sortedAssignments[0] ?? null
  // Para un trabajador inactivo mostramos su ÚLTIMA situación laboral (assignment histórico más reciente).
  const position = currentAssignment?.position ?? lastAssignment?.position ?? null
  const job = position?.job
  const group = job?.salary_group
  const isInactive = worker?.employment_status !== "active"

  const [editForm, setEditForm] = React.useState<Partial<WorkerDetail>>({})

  // Etiquetas (A, B, C…) de las licencias del trabajador, en el orden del catálogo global.
  const workerLicenseLabels = React.useMemo(
    () => drivingLicenseLabels(licenseIds, licenseCategories),
    [licenseIds, licenseCategories]
  )

  const loadWorker = React.useCallback(async () => {
    if (!entityId || !workerId) {
      setError("Parámetros inválidos")
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)

    try {
      // Permisos, ficha laboral con su trayectoria, catálogos, licencias de conducción,
      // bitácora de movimientos y escala salarial: todo lo resuelve el caso de uso del
      // dominio Personas. La pantalla ya no compone ninguna consulta.
      const view = await loadWorkerExpedienteView({ entityId, workerId })

      if (!view.permissions.canView && !view.permissions.canManage) {
        setError("No tiene permiso para ver este trabajador")
        return
      }
      setCanManage(view.permissions.canManage)

      const mappedWorker = view.worker
      if (!mappedWorker) return
      setWorker(mappedWorker)
            
                  // Antigüedad desde la fecha canónica de incorporación laboral
                  // (employment_start_date; fallback histórico a hire_date).
                  const t = calculateTenure(
                    mappedWorker.employment_start_date || mappedWorker.hire_date
                  )
                  setTenure(t)
            
                  // Pago por antigüedad aplicable, resuelto en el servidor (caso de uso).
                  setTenurePayment(view.tenurePayment)

      // Catálogos y licencias de conducción: vienen del caso de uso del expediente.
      setGenders(view.catalogs.genders as Catalog[])
      setMaritalStatuses(view.catalogs.maritalStatuses as Catalog[])
      setEducationLevels(view.catalogs.educationLevels as Catalog[])
      setSkinColors(view.skinColors)
      setLicenseCategories(view.licenseCategories)
      setLicenseIds(view.drivingLicenseIds)
      setContractTypes(view.catalogs.contractTypes)

      // Bitácora de movimientos laborales (alta, bajas, reincorporaciones, cambios de puesto),
      // con el nombre de su autor resuelto por el caso de uso.
      setMovements(view.movements)

      // Escala aplicable y salario de referencia (derivado del assignment actual).
      setApplicableScaleId(view.applicableScaleId)
      setApplicableScaleName(view.applicableScaleName)

      const todayCuba = todayIsoInCuba()
      const localAssignments = mappedWorker.assignments || []
      const localCurrentAssignment =
        localAssignments.find(
          (a) =>
            a.is_current &&
            (!a.start_date || a.start_date <= todayCuba) &&
            (!a.end_date || a.end_date >= todayCuba)
        ) ||
        localAssignments.find(
          (a) => a.is_current && (!a.start_date || a.start_date <= todayCuba) && !a.end_date
        ) ||
        null
      const localLastAssignment =
        localAssignments
          .slice()
          .sort((a, b) => (a.start_date < b.start_date ? 1 : -1))[0] || null
      const requestedPositionId =
        localCurrentAssignment?.position_id ||
        localLastAssignment?.position_id ||
        null

      const localGroupIds = Array.from(
        new Set(
          [
            ...localAssignments.map((a) => a.position?.job?.salary_group?.id),
            localCurrentAssignment?.position?.job?.salary_group?.id,
            localLastAssignment?.position?.job?.salary_group?.id,
          ].filter((id): id is string => !!id)
        )
      )
      const contractIds = ((mappedWorker.contracts || []) as { id: string }[]).map((c) => c.id)
      const currentContractRow = (
        (mappedWorker.contracts || []) as { is_current?: boolean; start_date?: string | null }[]
      ).find((c) => c.is_current)
      const futureEffectiveStart =
        currentContractRow?.start_date?.slice(0, 10) ||
        (!localCurrentAssignment ? localLastAssignment?.start_date?.slice(0, 10) : null) ||
        null
      const salaryEffectiveDate =
        futureEffectiveStart && futureEffectiveStart > todayCuba
          ? futureEffectiveStart
          : todayCuba

      // Ejecutar en paralelo las consultas auxiliares del expediente para acelerar la carga
      const [
        resolvedAcademicPayment,
        resolvedSegments,
        resolvedPaymentMethods,
        resolvedComponentsByContract,
        resolvedSalaryValuesByGroup,
        resolvedContractAlert,
        resolvedSalaryHistory,
        resolvedAddendums,
      ] = await Promise.all([
        loadAcademicCategoryPayment(entityId, workerId).catch((academicErr) => {
          console.error("Error resolving academic category payment:", academicErr)
          return null
        }),
        requestedPositionId
          ? fetchPositionScheduleSegments(requestedPositionId).catch((segmentsErr) => {
              console.error("Error loading position schedule segments:", segmentsErr)
              return []
            })
          : Promise.resolve([]),
        fetchPaymentMethods().catch((paymentErr) => {
          console.error("Error loading payment methods:", paymentErr)
          return []
        }),
        fetchComponentsByContract(contractIds).catch((componentsErr) => {
          console.error("Error loading contract compensation components:", componentsErr)
          return {}
        }),
        localGroupIds.length > 0
          ? fetchSalaryValuesForGroups(localGroupIds, salaryEffectiveDate).catch(() => ({}))
          : Promise.resolve({}),
        fetchWorkerContractAlert(entityId, workerId).catch((alertErr) => {
          console.error("Error loading contract alert:", alertErr)
          return null
        }),
        fetchWorkerSalaryHistory(workerId).catch((historyErr) => {
          console.error("Error loading salary history:", historyErr)
          return []
        }),
        fetchWorkerAddendums(workerId).catch((addendumErr) => {
          console.error("Error loading contract addendums:", addendumErr)
          return []
        }),
      ])

      setAcademicPayment(resolvedAcademicPayment)
      setPositionSegments(resolvedSegments)
      setPaymentMethods(resolvedPaymentMethods)
      setComponentsByContract(resolvedComponentsByContract)
      setSalaryValuesByGroup(resolvedSalaryValuesByGroup)
      setContractAlert(resolvedContractAlert)
      setSalaryHistory(resolvedSalaryHistory)
      setAddendums(resolvedAddendums)
      // Las condiciones FORMALIZADAS se leen por contrato seleccionado: en pluriempleo
      // cada contrato tiene las suyas y se piden identificando el contrato (efecto
      // dedicado, más abajo).
    } catch (err) {
      console.error("Error loading worker:", err)
      if (
        err instanceof Error &&
        (err.name === "PermissionCheckUnavailableError" ||
          err.message === "No se pudo conectar con el servidor")
      ) {
        setError("No se pudo conectar con el servidor")
      } else {
        setError(extractErrorMessage(err, "Error al cargar el trabajador"))
      }
    } finally {
      setLoading(false)
    }
  }, [entityId, workerId])

  React.useEffect(() => {
    loadWorker()
  }, [loadWorker])

  // Condiciones formalizadas del CONTRATO SELECCIONADO. Con un solo contrato el objetivo
  // viaja `null` y la RPC se invoca EXACTAMENTE como antes (la resuelve por sí misma);
  // con dos contratos vigentes se identifica el contrato para que las condiciones
  // mostradas sean exclusivamente las suyas.
  React.useEffect(() => {
    let cancelled = false

    fetchWorkerContractualConditions(workerId, contractTarget.targetContractId)
      .then((data) => {
        if (!cancelled) setContractualConditions(data)
      })
      .catch((conditionsErr) => {
        console.error("Error loading contractual conditions:", conditionsErr)
        if (!cancelled) setContractualConditions(null)
      })

    return () => {
      cancelled = true
    }
  }, [workerId, contractTarget.targetContractId])

  const handleEditSave = async () => {
    if (!worker) return
    // Integridad contractual: al editar un trabajador (incluidos los históricos)
    // deben completarse los datos personales indispensables para el contrato. Las reglas
    // y sus mensajes son los del dominio Personas, compartidos con el alta de trabajadores.
    const profileError = validatePersonProfileFields({
      birth_date: editForm.birth_date ?? "",
      profession_or_trade: editForm.profession_or_trade ?? "",
      address: editForm.address ?? "",
      province: editForm.province ?? "",
      municipality: editForm.municipality ?? "",
    })
    if (profileError) {
      setError(profileError)
      return
    }

    const personalData: WorkerExpedienteInput = {
      first_name: editForm.first_name ?? "",
      first_surname: editForm.first_surname ?? "",
      second_surname: editForm.second_surname || null,
      identification: editForm.identification ?? "",
      birth_date: editForm.birth_date || null,
      gender_id: editForm.gender_id || null,
      marital_status_id: editForm.marital_status_id || null,
      education_level_id: editForm.education_level_id || null,
      specialty: editForm.specialty || null,
      has_masters_degree: !!editForm.has_masters_degree,
      has_doctorate_degree: !!editForm.has_doctorate_degree,
      profession_or_trade: editForm.profession_or_trade || null,
      skin_color_id: editForm.skin_color_id || null,
      address: editForm.address || null,
      province: editForm.province || null,
      municipality: editForm.municipality || null,
      phone: editForm.phone || null,
      email: editForm.email || null,
      political_affiliation: editForm.political_affiliation || null,
    }

    try {
      await saveWorkerExpedientePersonalData(worker.id, personalData)
    } catch (updateErr) {
      setError(updateErr instanceof Error ? updateErr.message : "Error al guardar el trabajador")
      return
    }

    // Editar el trabajador nunca modifica al candidato: son registros independientes.
    try {
      await saveWorkerExpedienteLicenseIds(worker.id, licenseIds)
    } catch (licenseErr) {
      setError(
        licenseErr instanceof Error
          ? `Trabajador guardado, pero no se pudieron guardar las licencias: ${licenseErr.message}`
          : "Trabajador guardado, pero no se pudieron guardar las licencias"
      )
      return
    }

    setEditDialogOpen(false)
    loadWorker()
  }

  const handleRegisterContract = async () => {
    if (!worker) return
    setActionError(null)

    const selectedType = contractTypes.find(t => t.id === contractForm.contractTypeId)
    const start = contractForm.startDate || worker.hire_date

    // Condiciones del contrato: reglas y mensajes del dominio Personas.
    const contractError = validateWorkerContractInput({
      contractTypeId: contractForm.contractTypeId,
      startDate: start,
      hireDate: worker.hire_date,
      isDetermined: selectedType?.code === "DETERMINADO",
      endDate: contractForm.endDate,
      signatureDate: contractForm.signatureDate,
      signaturePlace: contractForm.signaturePlace,
      paymentMethodId: contractForm.paymentMethodId,
      hasInvalidComponents: hasInvalidComponent(contractForm.components),
      blocking: (formalizationPending || EMPTY_FORMALIZATION_PENDING).blocking,
      representativeAssignmentId: contractForm.representativeAssignmentId,
    })
    if (contractError) {
      setActionError(contractError)
      return
    }

    setContractSubmitting(true)
    try {
      // Registro del contrato y generación de su documento (§13/§14): caso de uso del
      // expediente. El documento nunca interrumpe la operación.
      await registerWorkerExpedienteContract({
        workerId: worker.id,
        contractTypeId: contractForm.contractTypeId,
        startDate: start,
        endDate: selectedType?.code === "DETERMINADO" ? contractForm.endDate || null : null,
        representativeAssignmentId: contractForm.representativeAssignmentId,
        signatureDate: contractForm.signatureDate,
        signaturePlace: contractForm.signaturePlace.trim(),
        paymentMethodId: contractForm.paymentMethodId,
        compensationComponents: buildComponentsPayload(contractForm.components),
        paymentScheduleText: contractForm.paymentSchedule.trim() || null,
        // Pluriempleo: con dos contratos vigentes hay que identificar la asignación.
        targetAssignmentId: contractTarget.targetAssignmentId,
      })

      // El contrato vigente cambió: recalcular alertas de vencimiento.
      invalidateContractAlertData(queryClient)
      setContractDialogOpen(false)
      setContractForm({
        contractTypeId: "",
        startDate: "",
        endDate: "",
        representativeAssignmentId: null,
        signatureDate: "",
        signaturePlace: "",
        paymentMethodId: "",
        paymentSchedule: "",
        components: [],
      })
      loadWorker()
    } catch (err) {
      console.error("Error registering contract:", err)
      const msg = extractErrorMessage(err)
      let friendly = "Error al registrar el contrato"
      if (/Datos pendientes/i.test(msg)) {
        friendly = msg
      } else if (/concepto retributivo|n[uú]mero v[aá]lido|negativo/i.test(msg)) {
        friendly =
          "Revisa los conceptos retributivos: cada uno necesita descripción e importe válido (mayor o igual que 0)"
      } else if (/escala salarial/i.test(msg)) {
        friendly =
          "No existe una escala salarial aplicable configurada para esta entidad. Complete la configuración salarial antes de formalizar el contrato."
      } else if (/representante/i.test(msg)) {
        friendly = "No hay representantes configurados para la fecha de firma seleccionada."
      } else if (msg) {
        friendly = msg
      }
      setActionError(friendly)
    } finally {
      setContractSubmitting(false)
    }
  }

  const handleCancelScheduledSeparation = async (assignmentId?: string | null) => {
    if (!worker) return
    setCancellingScheduledSeparation(true)
    try {
      await cancelScheduledWorkerSeparation({
        workerId: worker.id,
        targetAssignmentId: assignmentId ?? null,
      })
      invalidateContractAlertData(queryClient)
      showSuccess("Baja programada cancelada correctamente.")
      await loadWorker()
    } catch (err) {
      showError(extractErrorMessage(err, "No se pudo cancelar la baja programada."))
    } finally {
      setCancellingScheduledSeparation(false)
    }
  }

  const fullName = (w: WorkerDetail) =>
    [w.first_name, w.first_surname, w.second_surname].filter(Boolean).join(" ")

  const salary = salaryForGroup(applicableScaleId, group, salaryValuesByGroup)

  // Puesto, cargo, grupo y salario del CONTRATO MOSTRADO: en pluriempleo cada contrato
  // tiene su propio puesto y su propia retribución (la antigüedad es común).
  const displayPosition = displayAssignment?.position ?? position
  const displayJob = displayPosition?.job ?? job
  const displayGroup = displayJob?.salary_group ?? group
  const displaySalary = salaryForGroup(applicableScaleId, displayGroup, salaryValuesByGroup)

  // El histórico salarial pertenece al contrato: en pluriempleo se muestra el del
  // contrato seleccionado (cada contrato conserva su propia evolución económica).
  const displaySalaryHistory = React.useMemo(
    () =>
      isPluriempleo && displayContract
        ? salaryHistory.filter((entry) => entry.employment_contract_id === displayContract.id)
        : salaryHistory,
    [salaryHistory, isPluriempleo, displayContract]
  )

  // Contratos vigentes para el selector de vacaciones (una entrada por contrato). Con un
  // solo contrato la pestaña de vacaciones no muestra selector.
  const vacationContracts = React.useMemo(
    () =>
      isPluriempleo
        ? activeContracts.map((contract) => {
            const contractPosition = assignmentOfContract(worker, contract)?.position
            return {
              assignmentId: contract.assignment_id,
              label: `${contractPosition?.name || "Puesto"} · ${
                contract.contract_type?.name || "Contrato"
              }`,
            }
          })
        : [],
    [isPluriempleo, activeContracts, worker]
  )

  // Condiciones FORMALIZADAS vigentes (contrato original + anexos formalizados en orden)
  const formalizedConditions = contractualConditions?.formalized ?? null

  // En pluriempleo las condiciones formalizadas sólo se muestran en el contrato al que
  // pertenecen: nunca se atribuyen al otro contrato.
  const formalizedForDisplay = React.useMemo(() => {
    if (!formalizedConditions) return null
    if (!isPluriempleo) return formalizedConditions
    return formalizedConditions.employment_contract_id === displayContract?.id
      ? formalizedConditions
      : null
  }, [formalizedConditions, isPluriempleo, displayContract])

  // Anexos pendientes de formalizar (todavía NO forman parte de las condiciones formalizadas)
  const pendingContractAddendums = React.useMemo(
    () => addendums.filter((row) => isAddendumPending(row.status)),
    [addendums]
  )

  // El snapshot contractual es histórico: puede diferir del salario operativo actual.
  const contractSalaryDiffers =
    displayContract?.salary_snapshot_status === "CAPTURED" &&
    displayContract.salary_amount !== null &&
    displaySalary !== null &&
    Number(displayContract.salary_amount) !== displaySalary.amount

  // Fase 12: alerta de vencimiento del contrato vigente (categorías derivadas).
  const contractAlertTone =
    contractAlert?.alert_state === "OVERDUE" || contractAlert?.alert_state === "DUE_TODAY"
      ? "danger"
      : contractAlert?.alert_state === "NO_END_DATE"
        ? "warning"
        : "info"

  const showContractAlert =
    !isInactive &&
    !!contractAlert &&
    (contractAlert.alert_state === "NO_END_DATE" ||
      (contractAlert.days_remaining !== null && contractAlert.days_remaining <= 30))

  const lastBaja = React.useMemo(
    () => movements.find((m) => m.movement_type === "BAJA") || null,
    [movements]
  )

  // Fase 11A.3: jornada, descanso y horario resueltos desde el puesto
  const positionScheduleMode = position?.schedule_mode ?? "REGULAR"
  const isPositionRotativo = positionScheduleMode === "ROTATIVO"
  const jornadaPuesto = position
    ? formatJornada({
        schedule_mode: positionScheduleMode,
        daily_hours: position.daily_hours,
        weekly_hours: position.weekly_hours,
        monthly_hours: position.monthly_hours,
      })
    : null
  const descansoPuesto = position ? formatBreak(position.break_minutes) : null
  const positionScheduleByDay = React.useMemo(
    () => formatScheduleByDay(positionSegments),
    [positionSegments]
  )
  const positionComputedShiftHours = React.useMemo(
    () =>
      position && isPositionRotativo
        ? computeShiftDurationHours(position.shift_start_time, position.shift_end_time)
        : null,
    [position, isPositionRotativo]
  )
  const positionShiftSummary = React.useMemo(
    () => (position && isPositionRotativo ? formatShiftScheduleText(position) : null),
    [position, isPositionRotativo]
  )

  const currentContractInfo: CurrentContractInfo | null = React.useMemo(() => {
    if (!displayContract) return null
    return {
      id: displayContract.id,
      typeName: displayContract.contract_type?.name ?? null,
      typeCode: displayContract.contract_type?.code ?? null,
      startDate: displayContract.start_date,
      endDate: displayContract.end_date,
      // Pluriempleo: identifica el contrato afectado (null con un solo contrato).
      targetContractId: contractTarget.targetContractId,
    }
  }, [displayContract, contractTarget])

  const currentSituation: WorkerCurrentSituation = React.useMemo(
    () => ({
      positionId: displayPosition?.id ?? displayAssignment?.position_id ?? null,
      positionName: displayPosition?.name ?? null,
      positionCode: displayPosition?.code ?? null,
      jobName: displayJob?.name ?? null,
      areaName: displayJob?.area?.name ?? null,
      groupSequence: displayGroup?.sequence_number ?? null,
      salary: displaySalary ?? null,
      startDate: displayAssignment?.start_date ?? null,
      // Pluriempleo: identifica la asignación afectada (null con un solo contrato).
      targetAssignmentId: contractTarget.targetAssignmentId,
    }),
    [
      displayPosition,
      displayAssignment,
      displayJob,
      displayGroup,
      displaySalary,
      contractTarget,
    ]
  )

  const incompleteFields = React.useMemo(() => {
    if (!worker) return [] as string[]
    const fields: string[] = []
    if (!worker.birth_date) fields.push("fecha de nacimiento")
    if (!worker.gender_id) fields.push("sexo")
    if (!worker.address) fields.push("dirección")
    if (!worker.employment_start_date) fields.push("fecha de incorporación")
    return fields
  }, [worker])

  if (loading) {
    return (
      <div className="space-y-6 p-4 sm:p-6">
        <SiteCorpPageHeader title="Detalles del trabajador" description="Cargando..." />
        <SiteCorpAlert type="info">Cargando...</SiteCorpAlert>
      </div>
    )
  }

  if (error || !worker) {
    return (
      <div className="space-y-6 p-4 sm:p-6">
        <SiteCorpPageHeader title="Detalles del trabajador" />
        <SiteCorpAlert type="danger" title="Error">
          {error || "Trabajador no encontrado"}
        </SiteCorpAlert>
        <div className="flex flex-wrap gap-2">
          <SiteCorpButton variant="outline" onClick={() => void loadWorker()}>
            Reintentar
          </SiteCorpButton>
          <SiteCorpButton variant="outline" onClick={() => navigate(-1)}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Volver
          </SiteCorpButton>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <SiteCorpPageHeader
        title="Detalles del trabajador"
        actions={
          <SiteCorpButton variant="outline" onClick={() => navigate(-1)}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Volver
          </SiteCorpButton>
        }
      />

      {incompleteFields.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-sitecorp-warning/40 bg-sitecorp-warning/10 p-4">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-sitecorp-warning" />
          <div>
            <p className="text-sm font-semibold text-sitecorp-warning">Información incompleta</p>
            <p className="text-sm text-ink">
              Faltan estos datos: {incompleteFields.join(", ")}. Completa la ficha desde «Editar».
            </p>
          </div>
        </div>
      )}

      <Tabs value={activeWorkerTab} onValueChange={setActiveWorkerTab} className="w-full">
        <SiteCorpTabsList className="mb-4">
          <SiteCorpTabTrigger value="resumen">Resumen</SiteCorpTabTrigger>
          <SiteCorpTabTrigger value="contratacion">
            Contratación
            {pendingContractAddendums.length > 0 && (
              <span className="ml-2 rounded-full bg-sitecorp-warning/10 px-2 py-0.5 text-xs font-semibold text-sitecorp-warning">
                {pendingContractAddendums.length}
              </span>
            )}
          </SiteCorpTabTrigger>
          <SiteCorpTabTrigger value="documentos">Documentos</SiteCorpTabTrigger>
          {canViewTrainingSst && (
            <SiteCorpTabTrigger value="informacion-adicional">Información adicional</SiteCorpTabTrigger>
          )}
          {canViewVacations && <SiteCorpTabTrigger value="vacaciones">Vacaciones</SiteCorpTabTrigger>}
          {canViewMedicalCerts && <SiteCorpTabTrigger value="medical-certificates">Certificados médicos</SiteCorpTabTrigger>}
        </SiteCorpTabsList>

        <TabsContent value="resumen" className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Datos personales */}
        <SiteCorpCard>
          <div>
            <div className="mb-4 flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold text-ink">Datos personales</h3>
              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    setEditForm(worker)
                    setEditDialogOpen(true)
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-ink"
                  aria-label="Editar trabajador"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )}
            </div>

            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">Nombre completo</dt>
                <dd className="text-sm font-medium text-ink">{fullName(worker)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Código</dt>
                <dd className="text-sm font-mono text-ink">{worker.code}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Carné de identidad</dt>
                <dd className="text-sm text-ink">{worker.identification}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Fecha de nacimiento</dt>
                <dd className="text-sm text-ink">{formatIsoDateToDisplay(worker.birth_date)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Sexo</dt>
                <dd className="text-sm text-ink">
                  {worker.gender_id
                    ? genders.find(g => g.id === worker.gender_id)?.name
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Estado civil</dt>
                <dd className="text-sm text-ink">
                  {worker.marital_status_id
                    ? maritalStatuses.find(m => m.id === worker.marital_status_id)?.name
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Afiliación política</dt>
                <dd className="text-sm text-ink">{worker.political_affiliation || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Nivel educacional</dt>
                <dd className="text-sm text-ink">
                  {worker.education_level_id
                    ? educationLevels.find(e => e.id === worker.education_level_id)?.name
                    : "—"}
                </dd>
              </div>
              {worker.specialty && (
                <div>
                  <dt className="text-xs text-muted-foreground">Especialidad</dt>
                  <dd className="text-sm text-ink">{worker.specialty}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-muted-foreground">Formación académica adicional</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {worker.has_masters_degree || worker.has_doctorate_degree ? (
                    <>
                      {worker.has_masters_degree && (
                        <span className="inline-flex items-center rounded-full border border-sitecorp-primary/30 bg-sitecorp-primary/5 px-2.5 py-1 text-xs font-semibold text-sitecorp-primary">
                          Máster
                        </span>
                      )}
                      {worker.has_doctorate_degree && (
                        <span className="inline-flex items-center rounded-full border border-sitecorp-primary/30 bg-sitecorp-primary/5 px-2.5 py-1 text-xs font-semibold text-sitecorp-primary">
                          Doctor
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-sm text-ink">Ninguna</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Color de piel</dt>
                <dd className="text-sm text-ink">
                  {worker.skin_color_id
                    ? skinColors.find(s => s.id === worker.skin_color_id)?.name || "No especificado"
                    : "No especificado"}
                </dd>
              </div>
            </dl>

            {worker.address && (
              <div className="mt-4">
                <dt className="text-xs text-muted-foreground">Dirección</dt>
                <dd className="text-sm text-ink">{worker.address}</dd>
                {worker.province && worker.municipality && (
                  <dd className="text-xs text-muted-foreground">
                    {worker.municipality}, {worker.province}
                  </dd>
                )}
              </div>
            )}

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {worker.phone && (
                <div>
                  <dt className="text-xs text-muted-foreground flex items-center gap-1">
                    <Phone className="h-3 w-3" /> Teléfono
                  </dt>
                  <dd className="text-sm text-ink">{worker.phone}</dd>
                </div>
              )}
              {worker.email && (
                <div>
                  <dt className="text-xs text-muted-foreground flex items-center gap-1">
                    <Mail className="h-3 w-3" /> Email
                  </dt>
                  <dd className="break-all text-sm text-ink">{worker.email}</dd>
                </div>
              )}
            </div>
          </div>
        </SiteCorpCard>

        {/* Fase 11A.4: información profesional de la persona (no del cargo ni del puesto) */}
        <SiteCorpCard>
          <div>
            <div className="mb-4 flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold text-ink">Información profesional</h3>
              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    setEditForm(worker)
                    setEditDialogOpen(true)
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-ink"
                  aria-label="Editar información profesional"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )}
            </div>

            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">Profesión u oficio</dt>
                <dd className="text-sm font-medium text-ink">
                  {worker.profession_or_trade || "No especificado"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Licencias de conducción</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {workerLicenseLabels.length === 0 ? (
                    <span className="text-sm text-ink">Sin licencia</span>
                  ) : (
                    workerLicenseLabels.map((label) => (
                      <span
                        key={label}
                        className="inline-flex items-center rounded-full border border-sitecorp-primary/30 bg-sitecorp-primary/5 px-2.5 py-1 text-xs font-semibold text-sitecorp-primary"
                      >
                        {label}
                      </span>
                    ))
                  )}
                </dd>
              </div>
            </dl>

            <p className="mt-4 text-xs text-muted-foreground">
              Estos datos pertenecen a la persona y se inicializaron desde el candidato al
              contratar. No dependen del cargo, del puesto ni del contrato.
            </p>
          </div>
        </SiteCorpCard>

        {/* Datos laborales */}
        <SiteCorpCard>
          <div>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-semibold text-ink">Datos laborales</h3>
              {canManage && (
                <div className="flex flex-wrap items-center gap-2">
                  {!isInactive && currentAssignment && (
                    <>
                      <SiteCorpButton
                        type="button"
                        variant="outline"
                        onClick={() => setChangePositionOpen(true)}
                      >
                        <ArrowRightLeft className="mr-2 h-4 w-4" /> Cambiar de puesto
                      </SiteCorpButton>
                      {!currentAssignment.scheduled_separation_date && (
                        <SiteCorpButton
                          type="button"
                          variant="outline"
                          onClick={() => setSeparateOpen(true)}
                        >
                          <UserMinus className="mr-2 h-4 w-4" /> Dar de baja
                        </SiteCorpButton>
                      )}
                    </>
                  )}
                  {isInactive && (
                    <SiteCorpButton type="button" onClick={() => setReincorporateOpen(true)}>
                      <UserPlus className="mr-2 h-4 w-4" /> Reincorporar
                    </SiteCorpButton>
                  )}
                </div>
              )}
            </div>

            {!isInactive && currentAssignment?.scheduled_separation_date && (
              <div className="mb-4 flex flex-col gap-2 rounded-xl border border-sitecorp-warning/40 bg-sitecorp-warning/10 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-0.5 text-sm">
                  <p className="font-semibold text-sitecorp-warning">
                    Baja programada para el {formatContractDate(currentAssignment.scheduled_separation_date)}
                  </p>
                  <p className="text-xs text-ink">
                    {currentAssignment.scheduled_separation_reason?.name
                      ? `Motivo: ${currentAssignment.scheduled_separation_reason.name}. `
                      : ""}
                    El trabajador continúa activo hasta esa fecha.
                  </p>
                </div>
                {canManage && (
                  <SiteCorpButton
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={cancellingScheduledSeparation}
                    onClick={() => handleCancelScheduledSeparation(currentAssignment.id)}
                  >
                    {cancellingScheduledSeparation ? "Cancelando…" : "Cancelar baja programada"}
                  </SiteCorpButton>
                )}
              </div>
            )}

            <dl className="grid gap-4">
              <div>
                <dt className="text-xs text-muted-foreground">Estado laboral</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <SiteCorpStatusBadge status={worker.employment_status === "active" ? "success" : "neutral"}>
                    {worker.employment_status === "active" ? "Activo" : "Inactivo"}
                  </SiteCorpStatusBadge>
                  {worker.employment_status === "active" &&
                    worker.hire_date &&
                    worker.hire_date > todayIsoInCuba() && (
                      <SiteCorpStatusBadge status="info">
                        Pendiente de incorporación ({formatIsoDateToDisplay(worker.hire_date)})
                      </SiteCorpStatusBadge>
                    )}
                  {!isInactive &&
                    !currentAssignment &&
                    lastAssignment &&
                    lastAssignment.start_date > todayIsoInCuba() && (
                      <SiteCorpStatusBadge status="info">
                        Vinculado (desde {formatIsoDateToDisplay(lastAssignment.start_date)})
                      </SiteCorpStatusBadge>
                    )}
                </dd>
              </div>
              <div>
                              <dt className="text-xs text-muted-foreground">Fecha de incorporación</dt>
                              <dd className="text-sm text-ink">{formatIsoDateToDisplay(worker.hire_date)}</dd>
                            </div>
              
                            <div>
                              <dt className="text-xs text-muted-foreground flex items-center gap-1">
                                <Calendar className="h-3 w-3" /> Antigüedad
                              </dt>
                              <dd className="text-sm font-medium text-ink">
                                {tenure ? tenure.humanDescription : "No disponible"}
                              </dd>
                              {tenurePayment && tenurePayment.amount !== null ? (
                                <dd className="text-xs text-muted-foreground">
                                  Pago por antigüedad: {tenurePayment.amount.toLocaleString("es-CU", { minimumFractionDigits: 2 })} CUP
                                </dd>
                              ) : tenure ? (
                                <dd className="text-xs text-muted-foreground italic">
                                  Pago por antigüedad: No configurado
                                </dd>
                              ) : null}
                            </div>

                            {academicPayment && (
                              <div>
                                <dt className="text-xs text-muted-foreground">
                                  Pago por categoría académica
                                </dt>
                                <dd className="text-sm text-ink">
                                  {academicCategoryLabel(academicPayment.category)}
                                </dd>
                                <dd className="text-xs text-muted-foreground">
                                  {academicPayment.category === null
                                    ? "Importe: 0.00 CUP"
                                    : academicPayment.configured
                                      ? `Importe: ${formatAcademicAmount(academicPayment.amount)}`
                                      : "Importe: No configurado"}
                                </dd>
                              </div>
                            )}
              
                            {position ? (
                <>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {isInactive
                        ? "Último puesto"
                        : !currentAssignment &&
                            lastAssignment &&
                            lastAssignment.start_date > todayIsoInCuba()
                          ? `Puesto asignado (desde ${formatIsoDateToDisplay(lastAssignment.start_date)})`
                          : "Puesto actual"}
                    </dt>
                    <dd className="text-sm font-medium text-ink">{position.name}</dd>
                    <dd className="text-xs text-muted-foreground">{position.code}</dd>
                  </div>
                  {job && (
                    <>
                      <div>
                        <dt className="text-xs text-muted-foreground">Cargo</dt>
                        <dd className="text-sm text-ink">{job.name}</dd>
                      </div>
                      {job.area && (
                        <div>
                          <dt className="text-xs text-muted-foreground">Área</dt>
                          <dd className="text-sm text-ink">{job.area.name}</dd>
                        </div>
                      )}
                      {group && (
                        <div>
                          <dt className="text-xs text-muted-foreground">Grupo salarial</dt>
                          <dd className="text-sm text-ink">
                            Grupo {toRomanNumeral(group.sequence_number)}
                          </dd>
                        </div>
                      )}
                      <div>
                        <dt className="text-xs text-muted-foreground">Escala salarial</dt>
                        <dd className="text-sm text-ink">
                          {applicableScaleName || (
                            <span className="italic text-muted-foreground">
                              Sin escala configurada
                            </span>
                          )}
                        </dd>
                      </div>
                      {salary ? (
                        <div>
                          <dt className="text-xs text-muted-foreground">Salario base</dt>
                          <dd className="text-sm font-medium text-ink">{formatSalary(salary)}</dd>
                        </div>
                      ) : (
                        <div>
                          <dt className="text-xs text-muted-foreground">Salario base</dt>
                          <dd className="text-sm text-muted-foreground italic">
                            Salario no configurado
                          </dd>
                        </div>
                      )}
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          Retribución total contractual
                        </dt>
                        <dd className="text-sm font-medium text-ink">
                          {formalizedConditions?.total_compensation != null ? (
                            formatContractMoney(
                              formalizedConditions.total_compensation,
                              formalizedConditions.currency_code || salary?.currency_code || "CUP"
                            )
                          ) : (
                            <span className="italic text-muted-foreground">
                              Sin contrato formalizado
                            </span>
                          )}
                        </dd>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <div>
                  <dt className="text-xs text-muted-foreground">Puesto actual</dt>
                  <dd className="text-sm text-muted-foreground">— Sin asignación —</dd>
                </div>

              )}
            </dl>

            {/* Información laboral del puesto (Fase 11A.3): se resuelve desde el
                puesto vigente, nunca se copia al trabajador. */}
            {position && (
              <div className="mt-4 rounded-xl border border-border bg-muted/30 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Información laboral del puesto
                </p>
                <dl className="mt-2 grid gap-3 sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-muted-foreground">Lugar de trabajo</dt>
                    <dd className="text-sm text-ink">
                      {position.work_location || NO_WORK_INFO_LABEL}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Jornada</dt>
                    <dd className="text-sm text-ink">{jornadaPuesto || NO_WORK_INFO_LABEL}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Descanso</dt>
                    <dd className="text-sm text-ink">{descansoPuesto || NO_WORK_INFO_LABEL}</dd>
                  </div>
                  {isPositionRotativo && (
                    <>
                      <div>
                        <dt className="text-xs text-muted-foreground">Modalidad</dt>
                        <dd className="text-sm font-medium text-ink">
                          {SCHEDULE_MODE_LABELS[positionScheduleMode]}
                          {positionComputedShiftHours !== null
                            ? ` (${formatHoursValue(positionComputedShiftHours)} h/turno)`
                            : ""}
                        </dd>
                      </div>
                      {position.excess_percent != null && (
                        <div>
                          <dt className="text-xs text-muted-foreground">% por exceso</dt>
                          <dd className="text-sm text-ink">{formatHoursValue(position.excess_percent)}%</dd>
                        </div>
                      )}
                      {currentAssignment?.plaza_number != null && (
                        <div>
                          <dt className="text-xs text-muted-foreground">Plaza asignada</dt>
                          <dd className="text-sm text-ink">Plaza {currentAssignment.plaza_number}</dd>
                        </div>
                      )}
                      <div className="sm:col-span-2">
                        <dt className="text-xs text-muted-foreground">Primer turno</dt>
                        <dd className="flex flex-wrap items-center gap-2 text-sm text-ink">
                          {currentAssignment?.first_shift_date ? (
                            <>
                              <span>
                                {formatIsoDateToDisplay(currentAssignment.first_shift_date)}
                                {currentAssignment.first_shift_time
                                  ? ` · ${currentAssignment.first_shift_time.slice(0, 5)}`
                                  : ""}
                              </span>
                              {(() => {
                                const overnightDate = resolveOvernightShiftRealDate(
                                  currentAssignment.first_shift_date,
                                  currentAssignment.first_shift_time,
                                  position.shift_start_time,
                                  position.shift_end_time
                                )
                                return overnightDate ? (
                                  <span className="text-xs text-muted-foreground">
                                    (madrugada del {formatIsoDateToDisplay(overnightDate)})
                                  </span>
                                ) : null
                              })()}
                            </>
                          ) : (
                            <span className="inline-flex items-center rounded border border-sitecorp-warning/40 bg-sitecorp-warning/10 px-2 py-0.5 text-xs font-medium text-sitecorp-warning">
                              Falta el primer turno
                            </span>
                          )}
                          {canManage && currentAssignment?.id && !isInactive && (
                            <SiteCorpButton
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={!ROTATIVO_SCHEDULE_ENABLED}
                              title={
                                !ROTATIVO_SCHEDULE_ENABLED
                                  ? "La modalidad ROTATIVO está deshabilitada temporalmente"
                                  : undefined
                              }
                              onClick={() => setEditFirstShiftOpen(true)}
                            >
                              {currentAssignment.first_shift_date
                                ? "Corregir primer turno"
                                : "Asignar primer turno"}
                            </SiteCorpButton>
                          )}
                        </dd>
                      </div>
                    </>
                  )}
                  <div className="sm:col-span-3">
                    <dt className="text-xs text-muted-foreground">
                      {isPositionRotativo ? "Horario del turno" : "Horario habitual"}
                    </dt>
                    <dd className="text-sm text-ink">
                      {isPositionRotativo ? (
                        positionShiftSummary || position.schedule_notes || NO_WORK_INFO_LABEL
                      ) : positionScheduleByDay.length === 0 ? (
                        NO_WORK_INFO_LABEL
                      ) : (
                        <ul className="space-y-0.5">
                          {positionScheduleByDay.map((row) => (
                            <li key={row.day}>
                              <span className="font-medium">{row.day}</span>{" "}
                              <span className="text-muted-foreground">{row.ranges}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </dd>
                  </div>
                  {position.schedule_notes && (
                    <div className="sm:col-span-3">
                      <dt className="text-xs text-muted-foreground">Observaciones del horario</dt>
                      <dd className="text-sm text-ink">{position.schedule_notes}</dd>
                    </div>
                  )}
                </dl>
              </div>
            )}

          </div>
        </SiteCorpCard>
      </div>

      {/* Información de baja (trabajador inactivo) */}
      {isInactive && (
        <SiteCorpCard>
          <div>
            <h3 className="mb-4 text-lg font-semibold text-ink">Información de baja</h3>
            {lastBaja ? (
              <dl className="grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">Fecha</dt>
                  <dd className="text-sm font-medium text-ink">{formatIsoDateToDisplay(lastBaja.effective_date)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Motivo</dt>
                  <dd className="text-sm font-medium text-ink">
                    {lastBaja.separation_reason?.name || lastBaja.reason || "—"}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-muted-foreground">Observaciones</dt>
                  <dd className="text-sm text-ink">{lastBaja.notes || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Registrado por</dt>
                  <dd className="text-sm text-ink">{lastBaja.authorName || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Registrado el</dt>
                  <dd className="text-sm text-ink">
                    {new Date(lastBaja.created_at).toLocaleString("es-CU")}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">
                Sin información de baja registrada.
              </p>
            )}
          </div>
        </SiteCorpCard>
      )}

      {/* Historial laboral */}
      <SiteCorpCard>
        <div>
          <h3 className="mb-4 text-lg font-semibold text-ink">Trayectoria laboral</h3>
          {sortedAssignments.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin movimientos registrados.</p>
          ) : (
            <ol className="relative space-y-4 border-l border-border pl-5">
              {sortedAssignments.map((a) => {
                const today = todayIsoInCuba()
                const isScheduledFuture = Boolean(a.start_date && a.start_date > today)
                const isCurrentActive =
                  !isScheduledFuture &&
                  Boolean(a.is_current) &&
                  (!a.end_date || a.end_date >= today)
                return (
                  <li key={a.id} className="relative">
                    <span
                      className={`absolute -left-[26px] top-1.5 h-3 w-3 rounded-full border-2 border-background ${
                        isCurrentActive
                          ? "bg-sitecorp-success"
                          : isScheduledFuture
                            ? "bg-sitecorp-primary"
                            : "bg-muted-foreground/50"
                      }`}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-ink">
                        {a.position?.name || "Puesto"}
                      </span>
                      {a.position?.code && (
                        <span className="text-xs text-muted-foreground">{a.position.code}</span>
                      )}
                      {isScheduledFuture ? (
                        <SiteCorpStatusBadge status="info">
                          Programado para el {formatIsoDateToDisplay(a.start_date)}
                        </SiteCorpStatusBadge>
                      ) : (
                        isCurrentActive && (
                          <SiteCorpStatusBadge status="success">Actual</SiteCorpStatusBadge>
                        )
                      )}
                    </div>
                    {a.position?.job && (
                      <p className="text-xs text-muted-foreground">
                        {a.position.job.name}
                        {a.position.job.area?.name ? ` · ${a.position.job.area.name}` : ""}
                      </p>
                    )}
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Desde {formatIsoDateToDisplay(a.start_date)}
                      {a.end_date
                        ? ` hasta ${formatIsoDateToDisplay(a.end_date)}`
                        : isScheduledFuture
                          ? " · programado"
                          : " · en curso"}
                    </p>
                  </li>
                )
              })}
            </ol>
          )}

        </div>
      </SiteCorpCard>

        </TabsContent>

        <TabsContent value="contratacion" className="space-y-6">
          {/* Alerta de vencimiento contractual (Fase 12) */}
          {showContractAlert && contractAlert && (
            <div
              className={'rounded-xl border p-3 ' + (
                contractAlertTone === 'danger'
                  ? 'border-sitecorp-danger/30 bg-sitecorp-danger/5'
                  : contractAlertTone === 'warning'
                    ? 'border-sitecorp-warning/30 bg-sitecorp-warning/5'
                    : 'border-sitecorp-primary/30 bg-sitecorp-primary/5'
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-muted-foreground" />
                <SiteCorpStatusBadge
                  status={
                    contractAlert.alert_state === 'NO_END_DATE'
                      ? 'warning'
                      : CONTRACT_ALERT_META[contractAlert.alert_state].badge
                  }
                >
                  {contractAlert.alert_state === 'NO_END_DATE'
                    ? 'Requiere corrección'
                    : CONTRACT_ALERT_META[contractAlert.alert_state].label}
                </SiteCorpStatusBadge>
                <span className="text-sm font-medium text-ink">
                  {contractAlert.alert_state === 'NO_END_DATE'
                    ? 'Contrato determinado sin fecha de finalización'
                    : deadlineLabel(contractAlert.days_remaining, contractAlert.contract_end_date)}
                </span>
              </div>
            </div>
          )}

          {/* Pluriempleo: selección del contrato y alta del segundo contrato */}
          {isPluriempleo && (
            <SiteCorpCard>
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Layers className="h-5 w-5 text-sitecorp-primary" />
                  <h3 className="text-lg font-semibold text-ink">Pluriempleo</h3>
                  <SiteCorpStatusBadge status="info">
                    {activeContracts.length} contratos vigentes
                  </SiteCorpStatusBadge>
                </div>
                <p className="text-sm text-muted-foreground">
                  La persona conserva una única ficha con un contrato por puesto. Selecciona el
                  contrato para consultar sus condiciones, su salario, su jornada, sus documentos
                  y sus movimientos.
                </p>
                <div className="flex flex-wrap gap-2">
                  {activeContracts.map((contract) => {
                    const contractPosition = assignmentOfContract(worker, contract)?.position
                    const isSelected = displayContract?.id === contract.id
                    return (
                      <button
                        key={contract.id}
                        type="button"
                        onClick={() => setSelectedContractId(contract.id)}
                        className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                          isSelected
                            ? "border-sitecorp-primary bg-sitecorp-primary/5"
                            : "border-border hover:bg-muted/40"
                        }`}
                      >
                        <span className="block text-sm font-medium text-ink">
                          {contractPosition?.name || "Puesto"}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {contract.contract_type?.name || "Contrato"} · desde{" "}
                          {formatContractDate(contract.start_date)}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </SiteCorpCard>
          )}

          {/* Alta del SEGUNDO contrato: sólo con exactamente un contrato vigente */}
          {canOfferPluriempleoOption && canManage && currentAssignment && (
            <SiteCorpCard>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-semibold text-ink">Pluriempleo</h3>
                  <p className="text-sm text-muted-foreground">
                    Formaliza un segundo contrato para otro puesto de esta misma entidad. El
                    trabajador no se duplica: se añaden una asignación y un contrato
                    independientes.
                  </p>
                </div>
                <SiteCorpButton
                  type="button"
                  onClick={() => {
                    setActionError(null)
                    setPluriempleoOpen(true)
                  }}
                >
                  <Layers className="mr-2 h-4 w-4" /> Pluriempleo
                </SiteCorpButton>
              </div>
            </SiteCorpCard>
          )}

          {/* Contrato vigente con condiciones formalizadas (§8) */}
          <CurrentContractSummary
            hasContract={!!displayContract}
            isInactive={isInactive}
            contractTypeName={displayContract?.contract_type?.name ?? null}
            contractStartDate={displayContract?.start_date ?? null}
            contractEndDate={displayContract?.end_date ?? null}
            representativeName={displayContract?.representative_name_snapshot ?? null}
            representativePosition={displayContract?.representative_position_snapshot ?? null}
            formalized={formalizedForDisplay}
            currentSalaryAmount={displaySalary?.amount ?? null}
            currentSalaryCurrency={displaySalary?.currency_code ?? null}
            alert={isPluriempleo ? null : contractAlert}
            canManage={canManage}
            onRegisterContract={() => {
              setActionError(null)
              setContractForm({
                contractTypeId: "",
                startDate: worker.hire_date || "",
                endDate: "",
                representativeAssignmentId: null,
                signatureDate: "",
                signaturePlace: "",
                paymentMethodId: "",
                paymentSchedule: "",
                components: [],
              })
              setFormalizationPending(null)
              setContractDialogOpen(true)
            }}
            onChangeContract={() => setChangeContractOpen(true)}
            onSeparate={() => setSeparateOpen(true)}
          />

          {/* Fase 11A.6: contratos y anexos al contrato (§51) */}
          <ContractAddendumsSection
            workerId={worker.id}
            entityId={entityId as string}
            canManage={canManage}
            addendums={addendums}
            contracts={sortedContracts.map((c) => ({
              id: c.id,
              typeName: c.contract_type?.name ?? null,
              startDate: c.start_date,
              endDate: c.end_date,
              isCurrent: !!c.is_current,
            }))}
            conditions={contractualConditions}
            operational={{
              jobName: displayJob?.name ?? null,
              positionName: displayPosition?.name ?? null,
              groupSequence: displayGroup?.sequence_number ?? null,
              salaryAmount: displaySalary?.amount ?? null,
              salaryCurrency: displaySalary?.currency_code ?? null,
            }}
            paymentMethods={paymentMethods}
            onChanged={loadWorker}
            renderRepresentativeSelect={(slot) => <RepresentativeSelect {...slot} />}
          />

          {/* Histórico contractual cronológico (§9/§10) */}
          <ContractualTimeline
            contracts={sortedContracts.map((c) => ({
              id: c.id,
              typeName: c.contract_type?.name ?? null,
              startDate: c.start_date,
              endDate: c.end_date,
              isCurrent: !!c.is_current,
            }))}
            addendums={addendums}
            onOpenAddendum={(id) => {
              setTimelineAddendumId(id)
              setTimelineDetailOpen(true)
            }}
          />
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Salario operativo actual (derivado, nunca almacenado en el trabajador) */}
            <SiteCorpCard
              title="Salario actual"
              description="Derivado del puesto, cargo y escala salarial vigentes"
            >
              <dl className="grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">Grupo salarial</dt>
                  <dd className="text-sm text-ink">
                    {displayGroup ? `Grupo ${toRomanNumeral(displayGroup.sequence_number)}` : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Wallet className="h-3 w-3" /> Importe vigente
                  </dt>
                  <dd className="text-sm font-medium text-ink">
                    {displaySalary ? formatSalary(displaySalary) : "Sin salario configurado"}
                  </dd>
                  {displaySalary?.effective_from && (
                    <p className="text-xs text-muted-foreground">
                      Vigente desde {formatContractDate(displaySalary.effective_from)}
                    </p>
                  )}
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Cargo</dt>
                  <dd className="text-sm text-ink">{displayJob?.name || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Puesto</dt>
                  <dd className="text-sm text-ink">
                    {isInactive ? "Último puesto: " : ""}
                    {displayPosition?.name || "—"}
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-xs text-muted-foreground">
                Se resuelve dinámicamente desde el valor vigente de la escala aplicable a la fecha
                actual. No se almacena como salario del trabajador.
              </p>
            </SiteCorpCard>

            {/* Snapshot contractual histórico */}
            <SiteCorpCard
              title="Salario del contrato"
              description="Snapshot histórico registrado al crear el contrato vigente"
            >
              {!displayContract ? (
                <p className="text-sm text-muted-foreground">
                  Sin contrato vigente registrado para este trabajador.
                </p>
              ) : displayContract.salary_snapshot_status === "CAPTURED" &&
                displayContract.salary_amount !== null ? (
                <>
                  <dl className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <dt className="text-xs text-muted-foreground">Importe del contrato</dt>
                      <dd className="text-sm font-medium text-ink">
                        {formatSalary({
                          amount: Number(displayContract.salary_amount),
                          currency_code: displayContract.salary_currency_code || "",
                        })}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Fecha de vigencia</dt>
                      <dd className="text-sm text-ink">
                        {formatContractDate(displayContract.salary_effective_date)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Tipo de contrato</dt>
                      <dd className="text-sm text-ink">
                        {displayContract.contract_type?.name || "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Inicio del contrato</dt>
                      <dd className="text-sm text-ink">
                        {formatContractDate(displayContract.start_date)}
                      </dd>
                    </div>
                  </dl>
                  <p className="mt-3 text-xs text-muted-foreground">
                    {contractSalaryDiffers
                      ? "El contrato conserva el importe histórico con el que se firmó: las modificaciones posteriores de la escala no lo sobrescriben."
                      : "Coincide con el salario actual vigente."}
                  </p>

                  {/* Fase 11A.5: retribución formalizada (salario de escala + conceptos + total) */}
                  <ContractRetributionSummary
                    className="mt-3 bg-background"
                    title="Retribución formalizada en este contrato"
                    salaryAmount={displayContract.salary_amount}
                    salaryCurrencyCode={displayContract.salary_currency_code}
                    salarySnapshotStatus={displayContract.salary_snapshot_status}
                    salaryEffectiveDate={displayContract.salary_effective_date}
                    totalCompensationSnapshot={displayContract.total_compensation_snapshot}
                    components={componentsByContract[displayContract.id] || []}
                    capturedAt={displayContract.conditions_captured_at}
                    salaryGroupSequence={displayContract.salary_group?.sequence_number ?? null}
                  />
                </>
              ) : (
                <SiteCorpAlert type="warning" title="Salario del contrato no reconstruible">
                  No fue posible determinar de forma fiable el importe salarial correspondiente al
                  momento del contrato. No se ha registrado ningún valor inventado.
                </SiteCorpAlert>
              )}
            </SiteCorpCard>
          </div>

          {/* Historial salarial */}
          <SiteCorpCard
            title="Historial salarial"
            description="Evolución registrada del salario del trabajador (histórico: no se recalcula)"
          >
            {displaySalaryHistory.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Sin histórico salarial registrado para este contrato.
              </p>
            ) : (
              <ol className="relative space-y-4 border-l border-border pl-5">
                {displaySalaryHistory.map((entry) => (
                  <li key={entry.id} className="relative">
                    <span
                      className={`absolute -left-[26px] top-1.5 h-3 w-3 rounded-full border-2 border-background ${
                        entry.previous_amount === null
                          ? "bg-sitecorp-success"
                          : "bg-sitecorp-primary"
                      }`}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-ink">
                        {formatContractDate(entry.effective_date)}
                      </span>
                      <SiteCorpStatusBadge status="neutral">
                        {SALARY_CHANGE_TYPE_LABELS[entry.change_type] || entry.change_type}
                      </SiteCorpStatusBadge>
                      {entry.group_sequence_number !== null && (
                        <span className="text-xs text-muted-foreground">
                          Grupo {toRomanNumeral(entry.group_sequence_number)}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-sm text-ink">
                      {entry.previous_amount === null ? (
                        <>
                          Salario inicial:{" "}
                          <span className="font-medium">
                            {formatSalary({
                              amount: Number(entry.new_amount),
                              currency_code: entry.currency_code,
                            })}
                          </span>
                        </>
                      ) : (
                        <>
                          {formatSalary({
                            amount: Number(entry.previous_amount),
                            currency_code: entry.currency_code,
                          })}{" "}
                          →{" "}
                          <span className="font-medium">
                            {formatSalary({
                              amount: Number(entry.new_amount),
                              currency_code: entry.currency_code,
                            })}
                          </span>
                        </>
                      )}
                    </p>
                    {entry.notes && (
                      <p className="text-xs text-muted-foreground">{entry.notes}</p>
                    )}
                    {entry.addendums.map((addendum) => (
                      <p
                        key={addendum.id}
                        className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
                      >
                        <span>
                          Anexo al contrato
                          {addendum.addendum_number ? ` Nº ${addendum.addendum_number}` : ""}
                        </span>
                        <SiteCorpStatusBadge
                          status={ADDENDUM_STATUS_BADGE[addendum.status] || "neutral"}
                        >
                          {ADDENDUM_STATUS_LABELS[addendum.status] || addendum.status}
                        </SiteCorpStatusBadge>
                      </p>
                    ))}
                  </li>
                ))}
              </ol>
            )}
          </SiteCorpCard>

          {/* Bitácora laboral: movimientos del vínculo (baja, reincorporación, cambio de
              puesto, cambio de contrato y el alta del segundo contrato por Pluriempleo). */}
          <SiteCorpCard
            title="Bitácora laboral"
            description="Movimientos registrados del vínculo laboral (histórico: no se recalcula)"
          >
            {movements.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Sin movimientos registrados para este trabajador.
              </p>
            ) : (
              <ol className="relative space-y-4 border-l border-border pl-5">
                {movements.map((movement) => (
                  <li key={movement.id} className="relative">
                    <span className="absolute -left-[26px] top-1.5 h-3 w-3 rounded-full border-2 border-background bg-sitecorp-primary" />
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-ink">
                        {formatContractDate(movement.effective_date)}
                      </span>
                      <SiteCorpStatusBadge
                        status={
                          movement.movement_type === "ALTA"
                            ? "success"
                            : movement.movement_type === "PLURIEMPLEO"
                              ? "info"
                              : "neutral"
                        }
                      >
                        {employmentMovementLabel(movement.movement_type)}
                      </SiteCorpStatusBadge>
                      {movement.separation_reason?.name && (
                        <span className="text-xs text-muted-foreground">
                          {movement.separation_reason.name}
                        </span>
                      )}
                    </div>
                    {movement.reason && (
                      <p className="mt-0.5 text-xs text-muted-foreground">{movement.reason}</p>
                    )}
                    {movement.notes && (
                      <p className="text-xs text-muted-foreground">{movement.notes}</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {movement.authorName ? `Registrado por ${movement.authorName}` : "Registrado"}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </SiteCorpCard>

        </TabsContent>

        <TabsContent value="documentos" className="space-y-6">
          <SiteCorpCard>
            <WorkerDocumentsTab workerId={worker.id} canManage={canManage} />
          </SiteCorpCard>
        </TabsContent>

        {canViewTrainingSst && (
          <TabsContent value="informacion-adicional" className="space-y-6">
            <WorkerAdditionalInfoTab
              entityId={entityId as string}
              workerId={worker.id}
              workerName={fullName(worker)}
              currentAreaId={job?.area?.id ?? null}
              currentAreaName={job?.area?.name ?? null}
              currentJobId={job?.id ?? null}
              currentJobName={job?.name ?? null}
              currentPositionName={position?.name ?? null}
              hireDate={worker.hire_date ?? null}
              canManage={
                canManage ||
                hasEntityPermission(["sst.manage", "training.manage", "workers.manage"])
              }
            />
          </TabsContent>
        )}

        {canViewVacations && (
          <TabsContent value="vacaciones" className="space-y-6">
            <WorkerVacationsTab
              workerId={worker.id}
              entityId={entityId as string}
              workerName={fullName(worker)}
              canManage={canManageVacations}
              contracts={vacationContracts}
            />
          </TabsContent>
        )}

        {canViewMedicalCerts && (
          <TabsContent value="medical-certificates" className="space-y-6">
            <WorkerMedicalCertificatesTab
              workerId={worker.id}
              entityId={entityId as string}
              canManage={canManageMedicalCerts}
            />
          </TabsContent>
        )}
      </Tabs>

      {/* Diálogo de edición */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[560px]">
          <DialogHeader className="border-b border-border px-4 pb-3 pt-5 sm:px-6 sm:pb-4 sm:pt-6">
            <DialogTitle>Editar trabajador</DialogTitle>
            <DialogDescription>Modifica los datos personales y laborales del trabajador.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleEditSave()
            }}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Nombre</Label>
                <SiteCorpInput
                  value={editForm.first_name || ""}
                  onChange={(e) => setEditForm(f => ({ ...f, first_name: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Primer apellido</Label>
                <SiteCorpInput
                  value={editForm.first_surname || ""}
                  onChange={(e) => setEditForm(f => ({ ...f, first_surname: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Segundo apellido</Label>
                <SiteCorpInput
                  value={editForm.second_surname || ""}
                  onChange={(e) => setEditForm(f => ({ ...f, second_surname: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Carné de identidad</Label>
                <SiteCorpInput
                  value={editForm.identification || ""}
                  onChange={(e) => setEditForm(f => ({ ...f, identification: e.target.value }))}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Fecha de nacimiento</Label>
                <SiteCorpInput
                  type="date"
                  value={editForm.birth_date || ""}
                  onChange={(e) => setEditForm(f => ({ ...f, birth_date: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Sexo</Label>
                <SiteCorpSelect
                  value={editForm.gender_id || ""}
                  onValueChange={(v) => setEditForm(f => ({ ...f, gender_id: v }))}
                >
                  <option value="">Seleccionar</option>
                  {genders.map(g => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </SiteCorpSelect>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Estado civil</Label>
                <SiteCorpSelect
                  value={editForm.marital_status_id || ""}
                  onValueChange={(v) => setEditForm(f => ({ ...f, marital_status_id: v }))}
                >
                  <option value="">Seleccionar</option>
                  {maritalStatuses.map(m => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </SiteCorpSelect>
              </div>
              <div className="space-y-2">
                <Label>Afiliación política</Label>
                <SiteCorpSelect
                  value={editForm.political_affiliation || ""}
                  onValueChange={(v) => setEditForm(f => ({ ...f, political_affiliation: v }))}
                >
                  <option value="">Seleccionar</option>
                  <option value="PCC">PCC</option>
                  <option value="UJC">UJC</option>
                  <option value="Ninguna">Ninguna</option>
                </SiteCorpSelect>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Nivel educacional</Label>
              <SiteCorpSelect
                value={editForm.education_level_id || ""}
                onValueChange={(v) => setEditForm(f => ({ ...f, education_level_id: v }))}
              >
                <option value="">Seleccionar</option>
                {educationLevels.map(e => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </SiteCorpSelect>
            </div>

            <div className="space-y-2">
              <Label>Especialidad</Label>
              <SiteCorpInput
                value={editForm.specialty || ""}
                onChange={(e) => setEditForm(f => ({ ...f, specialty: e.target.value }))}
              />
            </div>

            {/* Formación académica adicional: indicadores independientes (no excluyentes) */}
            <div className="space-y-3 border-t border-border pt-4">
              <div>
                <p className="text-sm font-medium text-ink">Formación académica adicional</p>
                <p className="text-xs text-muted-foreground">
                  Marque los estudios de postgrado obtenidos. Puede marcar ambos.
                </p>
              </div>
              <AcademicDegreeCheckboxes
                hasMastersDegree={!!editForm.has_masters_degree}
                hasDoctorateDegree={!!editForm.has_doctorate_degree}
                onMastersChange={(checked) =>
                  setEditForm((f) => ({ ...f, has_masters_degree: checked }))
                }
                onDoctorateChange={(checked) =>
                  setEditForm((f) => ({ ...f, has_doctorate_degree: checked }))
                }
              />
            </div>

            <div className="space-y-2">
              <Label>Color de piel</Label>
              <SiteCorpSelect
                value={editForm.skin_color_id || ""}
                onValueChange={(v) => setEditForm(f => ({ ...f, skin_color_id: v }))}
              >
                <option value="">Seleccionar</option>
                {skinColors.map(s => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </SiteCorpSelect>
            </div>

            {/* Fase 11A.4: información profesional de la persona */}
            <div className="space-y-2 border-t border-border pt-4">
              <p className="text-sm font-medium text-ink">Información profesional</p>
            </div>

            <div className="space-y-2">
              <Label>Profesión u oficio *</Label>
              <SiteCorpInput
                value={editForm.profession_or_trade || ""}
                onChange={(e) => setEditForm(f => ({ ...f, profession_or_trade: e.target.value }))}
                placeholder="Ej.: Chofer profesional"
                required
              />
            </div>

            <DrivingLicenseSelector
              categories={licenseCategories}
              value={licenseIds}
              onChange={setLicenseIds}
            />

            <div className="space-y-2">
              <Label>Dirección particular *</Label>
              <SiteCorpInput
                value={editForm.address || ""}
                onChange={(e) => setEditForm(f => ({ ...f, address: e.target.value }))}
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Provincia *</Label>
                <SiteCorpSelect
                  value={editForm.province || ""}
                  onValueChange={(v) => setEditForm(f => ({ ...f, province: v, municipality: "" }))}
                >
                  <option value="">Seleccionar provincia</option>
                  {CUBA_PROVINCES_FULL.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </SiteCorpSelect>
              </div>
              <div className="space-y-2">
                <Label>Municipio *</Label>
                <SiteCorpSelect
                  value={editForm.municipality || ""}
                  onValueChange={(v) => setEditForm(f => ({ ...f, municipality: v }))}
                  disabled={!editForm.province}
                >
                  <option value="">Seleccionar municipio</option>
                  {cubaMunicipalityOptions(editForm.province, editForm.municipality).map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </SiteCorpSelect>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Teléfono</Label>
              <SiteCorpInput
                value={editForm.phone || ""}
                onChange={(e) => setEditForm(f => ({ ...f, phone: e.target.value }))}
              />
            </div>

            <div className="space-y-2">
              <Label>Email</Label>
              <SiteCorpInput
                type="email"
                value={editForm.email || ""}
                onChange={(e) => setEditForm(f => ({ ...f, email: e.target.value }))}
              />
            </div>

            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-border px-4 py-4 sm:flex-row sm:justify-end sm:px-6">
              <SiteCorpButton variant="outline" type="button" onClick={() => setEditDialogOpen(false)}>
                Cancelar
              </SiteCorpButton>
              <SiteCorpButton type="submit">Guardar cambios</SiteCorpButton>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Diálogo de registro de contrato */}
      <Dialog open={contractDialogOpen} onOpenChange={setContractDialogOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[680px]">
          <DialogHeader>
            <DialogTitle>Registrar contrato</DialogTitle>
            <DialogDescription>
              Registra un contrato de trabajo para el puesto actual del trabajador, con sus
              condiciones formalizadas (firma, forma de pago, representante y retribución).
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleRegisterContract()
            }}
            className="space-y-4"
          >
            {actionError && <SiteCorpAlert type="danger">{actionError}</SiteCorpAlert>}

            <div className="space-y-2">
              <Label>Tipo de contrato *</Label>
              <SiteCorpSelect
                value={contractForm.contractTypeId}
                onValueChange={(v) => setContractForm(f => ({ ...f, contractTypeId: v }))}
              >
                <option value="">Seleccionar tipo</option>
                {contractTypes.map(t => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </SiteCorpSelect>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Inicio del contrato</Label>
                <SiteCorpInput
                  type="date"
                  value={contractForm.startDate}
                  onChange={(e) => setContractForm(f => ({ ...f, startDate: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label>
                  Fin del contrato
                  {contractTypes.find(t => t.id === contractForm.contractTypeId)?.code === "DETERMINADO"
                    ? " *"
                    : ""}
                </Label>
                <SiteCorpInput
                  type="date"
                  value={contractForm.endDate}
                  onChange={(e) => setContractForm(f => ({ ...f, endDate: e.target.value }))}
                  disabled={
                    contractTypes.find(t => t.id === contractForm.contractTypeId)?.code !== "DETERMINADO"
                  }
                />
              </div>
            </div>

            {/* Fase 11A.5/11A.7: condiciones formalizadas del contrato */}
            <ContractSignatureFields
              signatureDate={contractForm.signatureDate}
              onSignatureDateChange={(value) =>
                setContractForm((f) => ({ ...f, signatureDate: value }))
              }
              signaturePlace={contractForm.signaturePlace}
              onSignaturePlaceChange={(value) =>
                setContractForm((f) => ({ ...f, signaturePlace: value }))
              }
              paymentMethodId={contractForm.paymentMethodId}
              onPaymentMethodIdChange={(value) =>
                setContractForm((f) => ({ ...f, paymentMethodId: value }))
              }
              paymentMethods={paymentMethods}
              paymentSchedule={contractForm.paymentSchedule}
              onPaymentScheduleChange={(value) =>
                setContractForm((f) => ({ ...f, paymentSchedule: value }))
              }
              defaultSignaturePlace={currentEntity?.municipality || ""}
            />

            <ContractFormalizationAlerts
              entityId={entityId || ""}
              positionId={position?.id ?? null}
              signatureDate={contractForm.signatureDate || null}
              signaturePlace={contractForm.signaturePlace || null}
              paymentMethodId={contractForm.paymentMethodId || null}
              representativeAssignmentId={contractForm.representativeAssignmentId}
              canManage={canManage}
              onPendingChange={setFormalizationPending}
            />

            <RepresentativeSelect
              entityId={entityId || ""}
              onDate={contractForm.signatureDate}
              value={contractForm.representativeAssignmentId}
              onChange={(assignmentId) =>
                setContractForm((f) => ({ ...f, representativeAssignmentId: assignmentId }))
              }
              canManage={canManage}
              label="Representante que suscribe el contrato *"
              dateHint={`Representante vigente en la fecha de firma (${formatConditionDate(
                contractForm.signatureDate
              )}).`}
              onOptionsChange={setRepresentatives}
            />

            <ContractRetributionFields
              components={contractForm.components}
              onComponentsChange={(next) => setContractForm((f) => ({ ...f, components: next }))}
              baseSalaryAmount={salary?.amount ?? null}
              baseSalaryCurrency={salary?.currency_code ?? null}
              salaryGroupSequence={group?.sequence_number ?? null}
              disabled={!position}
            />

            <ContractFormalizationSummary
              workerName={fullName(worker)}
              personIdentification={worker.identification}
              positionName={position?.name || ""}
              jobName={job?.name || null}
              areaName={job?.area?.name || null}
              contractTypeName={
                contractTypes.find((t) => t.id === contractForm.contractTypeId)?.name || null
              }
              startDate={contractForm.startDate || worker.hire_date}
              endDate={
                contractTypes.find((t) => t.id === contractForm.contractTypeId)?.code ===
                "DETERMINADO"
                  ? contractForm.endDate || null
                  : null
              }
              signatureDate={contractForm.signatureDate}
              signaturePlace={contractForm.signaturePlace}
              paymentMethodName={
                paymentMethods.find((m) => m.id === contractForm.paymentMethodId)?.name || null
              }
              representativeName={
                representatives.find(
                  (row) => row.assignment_id === contractForm.representativeAssignmentId
                )?.person_name || null
              }
              representativeTitle={
                representatives.find(
                  (row) => row.assignment_id === contractForm.representativeAssignmentId
                )?.title || null
              }
              baseSalaryAmount={salary?.amount ?? null}
              baseSalaryCurrency={salary?.currency_code ?? null}
              salaryGroupSequence={group?.sequence_number ?? null}
              components={contractForm.components}
            />

            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <SiteCorpButton
                variant="outline"
                type="button"
                onClick={() => setContractDialogOpen(false)}
              >
                Cancelar
              </SiteCorpButton>
              <SiteCorpButton
                type="submit"
                disabled={
                  contractSubmitting ||
                  !contractForm.representativeAssignmentId ||
                  !contractForm.signatureDate ||
                  !contractForm.signaturePlace.trim() ||
                  !contractForm.paymentMethodId ||
                  hasInvalidComponent(contractForm.components) ||
                  (formalizationPending || EMPTY_FORMALIZATION_PENDING).blocking.length > 0
                }
              >
                {contractSubmitting ? "Registrando..." : "Registrar contrato"}
              </SiteCorpButton>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Diálogo de cambio de puesto */}
      <ChangePositionDialog
        open={changePositionOpen}
        onOpenChange={setChangePositionOpen}
        workerId={worker.id}
        entityId={entityId as string}
        current={currentSituation}
        onSuccess={loadWorker}
      />

      {/* Diálogo de baja */}
      <SeparateWorkerDialog
        open={separateOpen}
        onOpenChange={setSeparateOpen}
        workerId={worker.id}
        current={currentSituation}
        onSuccess={loadWorker}
      />

      {/* Diálogo de reincorporación */}
      <ReincorporateWorkerDialog
        open={reincorporateOpen}
        onOpenChange={setReincorporateOpen}
        workerId={worker.id}
        entityId={entityId as string}
        lastSeparationDate={lastBaja?.effective_date ?? lastAssignment?.end_date ?? null}
        onSuccess={loadWorker}
      />

      {/* Diálogo de cambio de contrato */}
      {currentContractInfo && (
        <ChangeContractDialog
          open={changeContractOpen}
          onOpenChange={setChangeContractOpen}
          workerId={worker.id}
          entityId={entityId as string}
          current={currentContractInfo}
          workerName={fullName(worker)}
          workerIdentification={worker.identification}
          positionId={displayPosition?.id ?? null}
          positionName={displayPosition?.name ?? null}
          jobName={displayJob?.name ?? null}
          areaName={displayJob?.area?.name ?? null}
          salaryGroupSequence={displayGroup?.sequence_number ?? null}
          baseSalaryAmount={displaySalary?.amount ?? null}
          baseSalaryCurrency={displaySalary?.currency_code ?? null}
          onSuccess={loadWorker}
        />
      )}

      {/* Diálogo de alta del segundo contrato (Pluriempleo) */}
      <PluriemployContractDialog
        open={pluriempleoOpen}
        onOpenChange={setPluriempleoOpen}
        workerId={worker.id}
        entityId={entityId as string}
        workerName={fullName(worker)}
        workerIdentification={worker.identification}
        currentPositionId={currentAssignment?.position_id ?? null}
        onSuccess={loadWorker}
      />

      {/* Diálogo para asignar o corregir el primer turno en puestos ROTATIVO (A9) */}
      {isPositionRotativo && currentAssignment?.id && (
        <EditAssignmentFirstShiftDialog
          open={editFirstShiftOpen}
          onOpenChange={setEditFirstShiftOpen}
          assignmentId={currentAssignment.id}
          assignmentStartDate={currentAssignment.start_date}
          workerName={fullName(worker)}
          position={{
            id: position.id,
            schedule_mode: position.schedule_mode,
            authorized_quantity: position.authorized_quantity,
            shift_start_time: position.shift_start_time,
            shift_end_time: position.shift_end_time,
          }}
          initialValue={{
            plazaNumber:
              currentAssignment.plaza_number != null ? String(currentAssignment.plaza_number) : "",
            firstShiftDate: currentAssignment.first_shift_date
              ? currentAssignment.first_shift_date.slice(0, 10)
              : "",
            firstShiftTime: currentAssignment.first_shift_time
              ? currentAssignment.first_shift_time.slice(0, 5)
              : "",
          }}
          onSuccess={loadWorker}
        />
      )}

      {/* Detalle del anexo abierto desde el histórico contractual */}
      <AddendumDetailDialog
        open={timelineDetailOpen}
        onOpenChange={setTimelineDetailOpen}
        addendum={addendums.find((row) => row.id === timelineAddendumId) || null}
        entityId={entityId as string}
        canManage={canManage}
        onChanged={loadWorker}
        renderRepresentativeSelect={(slot) => <RepresentativeSelect {...slot} />}
      />
    </div>
  )
}

export default WorkerDetail

