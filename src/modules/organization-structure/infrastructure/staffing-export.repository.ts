import { supabase } from "@/lib/supabase"
import { todayIsoInCuba } from "@/utils/cuba-date"
import type { StaffingExportRow, TenureScaleRange } from "../domain/entities"
import { resolveTenureScaleAmountForWorker } from "../domain/tenure-scale.rules"
import { selectTenureScaleRanges } from "./tenure-scale.repository"
import { rpcResolveAcademicCategoryPaymentForFlags } from "./academic-payment.repository"

/**
 * ANEXO14B — «REGISTRO DE TRABAJADORES / a) Registro de principales datos».
 *
 * Exportación de la PLANTILLA ORGANIZATIVA de la entidad (la descarga
 * «Plantilla → Exportar Anexo14B»). Se construye desde
 * Área → Cargo → Puesto/capacidad autorizada → Trabajador que ocupa la
 * capacidad, si existe, de modo que el documento muestra la plantilla
 * autorizada Y su ocupación real: las capacidades vacantes NO desaparecen.
 *
 * La base proviene de `entity_staffing_export` y se enriquece de forma segura con
 * los importes de antigüedad (`tenure_amount`) y categoría académica
 * (`academic_amount`) cuando el RPC remoto aún no los incluya o falte algún campo,
 * garantizando compatibilidad continua con las migraciones pendientes.
 *
 * No depende de ningún período de Prenómina: no usa noches trabajadas,
 * snapshots ni totales mensuales.
 */

interface WorkerExportFallbackRow {
  id: string
  hire_date: string | null
  employment_start_date: string | null
  has_masters_degree: boolean | null
  has_doctorate_degree: boolean | null
}

const toNumberOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null
  const num = Number(value)
  return Number.isNaN(num) ? null : num
}

const toIsoDateOrNull = (value: unknown): string | null =>
  value ? String(value).slice(0, 10) : null

/** Consulta las capacidades de plantilla ya expandidas, enriqueciendo antigüedad y categoría académica si faltan. */
export async function fetchStaffingExportRows(entityId: string): Promise<StaffingExportRow[]> {
  const { data, error } = await supabase.rpc("entity_staffing_export", { p_entity_id: entityId })
  if (error) throw error

  const baseRows: StaffingExportRow[] = ((data as StaffingExportRow[]) || []).map((row) => ({
    ...row,
    salary_group_sequence: toNumberOrNull(row.salary_group_sequence),
    salary: toNumberOrNull(row.salary),
    cla_amount: toNumberOrNull(row.cla_amount),
    tenure_amount: toNumberOrNull(row.tenure_amount),
    academic_amount: toNumberOrNull(row.academic_amount),
    academic_category: row.academic_category ?? null,
    service_start: toIsoDateOrNull(row.service_start),
    has_masters_degree: row.has_masters_degree ?? null,
    has_doctorate_degree: row.has_doctorate_degree ?? null,
  }))

  const occupiedWorkerIds = Array.from(
    new Set(baseRows.map((r) => r.worker_id).filter((id): id is string => !!id))
  )

  if (occupiedWorkerIds.length === 0) {
    return baseRows
  }

  // Consultamos datos de trabajadores y tramos de antigüedad en paralelo para cubrir
  // escenarios donde el RPC remoto aún no devuelve `tenure_amount` o usa solo `employment_start_date`.
  const fetchWorkersFallback = async (): Promise<WorkerExportFallbackRow[]> => {
    try {
      const res = await supabase
        .from("workers")
        .select("id, hire_date, employment_start_date, has_masters_degree, has_doctorate_degree")
        .in("id", occupiedWorkerIds)
      return res.error ? [] : ((res.data as WorkerExportFallbackRow[]) || [])
    } catch {
      return []
    }
  }

  const [workersResult, scaleRanges] = await Promise.all([
    fetchWorkersFallback(),
    selectTenureScaleRanges(entityId).catch(() => [] as TenureScaleRange[]),
  ])

  const workersById = new Map<string, WorkerExportFallbackRow>()
  workersResult.forEach((w) => workersById.set(w.id, w))

  const todayCuba = todayIsoInCuba()

  // Si la consulta directa a `tenure_payment_scales` devolvió vacío (p. ej. porque el usuario tiene
  // `workers.view` sin `staffing.view` bajo RLS), consultamos la RPC `resolve_tenure_payment_for_worker`
  // (SECURITY DEFINER con `workers.view`) para cualquier trabajador que aún tenga `tenure_amount === null`.
  const workerIdsNeedingTenureRpc =
    scaleRanges.length === 0
      ? Array.from(
          new Set(
            baseRows
              .filter((r) => r.worker_id && r.tenure_amount === null)
              .map((r) => r.worker_id as string)
          )
        )
      : []

  const tenureAmountByWorkerRpc = new Map<string, number | null>()
  if (workerIdsNeedingTenureRpc.length > 0) {
    await Promise.all(
      workerIdsNeedingTenureRpc.map(async (workerId) => {
        try {
          const { data: tenureData, error: tenureError } = await supabase.rpc(
            "resolve_tenure_payment_for_worker",
            {
              p_entity_id: entityId,
              p_worker_id: workerId,
              p_reference_date: todayCuba,
            }
          )
          if (!tenureError && Array.isArray(tenureData) && tenureData.length > 0) {
            tenureAmountByWorkerRpc.set(workerId, toNumberOrNull(tenureData[0]?.amount))
          } else {
            tenureAmountByWorkerRpc.set(workerId, null)
          }
        } catch {
          tenureAmountByWorkerRpc.set(workerId, null)
        }
      })
    )
  }

  // Verificar si algún trabajador con Máster o Doctorado vino con `academic_amount === null`
  let needsDoctorLookup = false
  let needsMasterLookup = false
  for (const row of baseRows) {
    if (!row.worker_id) continue
    const worker = workersById.get(row.worker_id)
    const hasDoctorate = Boolean(row.has_doctorate_degree || worker?.has_doctorate_degree)
    const hasMasters = Boolean(row.has_masters_degree || worker?.has_masters_degree)
    if (row.academic_amount === null) {
      if (hasDoctorate) needsDoctorLookup = true
      else if (hasMasters) needsMasterLookup = true
    }
  }

  let resolvedDoctorAmount: number | null = null
  let resolvedMasterAmount: number | null = null
  if (needsDoctorLookup || needsMasterLookup) {
    const [doctorRes, masterRes] = await Promise.all([
      needsDoctorLookup
        ? rpcResolveAcademicCategoryPaymentForFlags(entityId, false, true).catch(() => null)
        : Promise.resolve(null),
      needsMasterLookup
        ? rpcResolveAcademicCategoryPaymentForFlags(entityId, true, false).catch(() => null)
        : Promise.resolve(null),
    ])
    resolvedDoctorAmount = doctorRes?.amount ?? null
    resolvedMasterAmount = masterRes?.amount ?? null
  }

  return baseRows.map((row) => {
    if (!row.worker_id) return row

    const worker = workersById.get(row.worker_id)
    const effectiveServiceStart =
      row.service_start ||
      toIsoDateOrNull(worker?.employment_start_date) ||
      toIsoDateOrNull(worker?.hire_date)

    const hasDoctorate = Boolean(row.has_doctorate_degree || worker?.has_doctorate_degree)
    const hasMasters = Boolean(row.has_masters_degree || worker?.has_masters_degree)

    let tenureAmount = row.tenure_amount
    if (tenureAmount === null) {
      if (scaleRanges.length > 0) {
        tenureAmount = resolveTenureScaleAmountForWorker(
          effectiveServiceStart,
          todayCuba,
          scaleRanges
        )
      } else if (tenureAmountByWorkerRpc.has(row.worker_id)) {
        tenureAmount = tenureAmountByWorkerRpc.get(row.worker_id) ?? null
      }
    }

    const effectiveAcademicCategory =
      row.academic_category ?? (hasDoctorate ? "DOCTOR" : hasMasters ? "MASTER" : null)

    let academicAmount = row.academic_amount
    if (academicAmount === null) {
      if (hasDoctorate) {
        academicAmount = resolvedDoctorAmount
      } else if (hasMasters) {
        academicAmount = resolvedMasterAmount
      }
    }

    return {
      ...row,
      service_start: effectiveServiceStart,
      has_masters_degree: hasMasters,
      has_doctorate_degree: hasDoctorate,
      tenure_amount: tenureAmount,
      academic_category: effectiveAcademicCategory,
      academic_amount: academicAmount,
    }
  })
}
