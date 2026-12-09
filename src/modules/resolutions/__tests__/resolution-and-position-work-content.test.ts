import * as fs from "node:fs"
import { describe, expect, it, vi } from "vitest"
import type { ResolutionDocumentData } from "../../document-generation/domain/document-data"
import {
  buildRenderValues,
  optionalResolutionKeys,
  selectMissingVariableKeys,
} from "../../document-generation/domain/rules"
import { resolveAllDocumentVariables } from "../../document-generation/domain/document-resolution.rules"
import { savePosition } from "../../organization-structure/application/staffing-configuration.commands"
import * as positionsRepo from "../../organization-structure/infrastructure/positions.repository"

function makeResolutionData(
  entityType: string | null | undefined,
  parentCompanyName: string | null = null
): ResolutionDocumentData {
  return {
    document_type: "RESOLUTION",
    resolution_id: "res-test-1",
    entity: {
      name: "Empresa Central",
      entity_type: entityType,
      municipality: "Plaza",
      revolution_year: "68",
    },
    parent_company: {
      name: parentCompanyName,
    },
    representative: {
      name: "María López",
      position: "Directora",
    },
    worker: {
      full_name: "Ana Pérez",
      identification: "90010112345",
    },
    job: {
      name: "Especialista Principal",
      salary_group_sequence: 10,
      salary_amount: 5500,
      currency_code: "CUP",
      work_content: "Funciones del puesto específico",
    },
    resolution: {
      date: "2026-12-01",
    },
  }
}

describe("Resoluciones: r.emp opcional fuera de UEB y funciones en Puesto", () => {
  it("no exige r.emp ni bloquea generación en Empresa, Grupo Empresarial o Cuenta Propia", () => {
    for (const entityType of ["company", "business_group", "tcp", "mipyme", "pyme"]) {
      const data = makeResolutionData(entityType, null)
      const resolved = resolveAllDocumentVariables(data)
      const optional = optionalResolutionKeys(data)
      expect(optional.has("r.emp")).toBe(true)

      const missing = selectMissingVariableKeys(
        "RESOLUTION",
        ["r.nom", "r.car", "r.ent", "r.emp", "r.fun"],
        resolved.values,
        false,
        optional
      )
      expect(missing).toEqual([])

      const renderValues = buildRenderValues("RESOLUTION", resolved.values, optional)
      expect(renderValues["r.emp"]).toBe("")
      expect(renderValues["r.ent"]).toBe("Empresa Central")
      expect(renderValues["r.fun"]).toBe("Funciones del puesto específico")
    }
  })

  it("sigue exigiendo r.emp cuando la entidad es UEB y no tiene empresa padre", () => {
    const data = makeResolutionData("ueb", null)
    const resolved = resolveAllDocumentVariables(data)
    const optional = optionalResolutionKeys(data)
    expect(optional.has("r.emp")).toBe(false)

    const missing = selectMissingVariableKeys(
      "RESOLUTION",
      ["r.nom", "r.emp", "r.fun"],
      resolved.values,
      false,
      optional
    )
    expect(missing).toEqual(["r.emp"])
  })

  it("savePosition envía workContent al repositorio del Puesto", async () => {
    const spy = vi.spyOn(positionsRepo, "savePositionWithSchedule").mockResolvedValueOnce()

    await savePosition({
      entityId: "ent-1",
      positionId: null,
      jobId: "job-1",
      name: "Especialista de Nómina",
      description: null,
      workContent: "Elaborar prenómina mensual y revisar incidencias.",
      authorizedQuantity: 1,
      workLocation: "Oficina Central",
      dailyHours: 8,
      weeklyHours: 40,
      monthlyHours: 174,
      breakMinutes: 30,
      scheduleNotes: null,
      segments: [{ day_of_week: 1, start_time: "08:00", end_time: "16:30", display_order: 1 }],
    })

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Especialista de Nómina",
        workContent: "Elaborar prenómina mensual y revisar incidencias.",
      })
    )
  })

  it("centraliza work_content en Ajustes (EntitySettingsWorkContents), fuera de JobForm y PositionForm", () => {
    const jobFormSrc = fs.readFileSync(
      "src/modules/organization-structure/presentation/components/JobForm.tsx",
      "utf8"
    )
    const positionFormSrc = fs.readFileSync(
      "src/modules/organization-structure/presentation/components/PositionForm.tsx",
      "utf8"
    )
    const workContentsPageSrc = fs.readFileSync(
      "src/modules/organization-structure/presentation/pages/EntitySettingsWorkContents.tsx",
      "utf8"
    )
    const resolutionFormSrc = fs.readFileSync(
      "src/modules/resolutions/presentation/components/ResolutionForm.tsx",
      "utf8"
    )
    const staffingPageSrc = fs.readFileSync(
      "src/modules/organization-structure/presentation/pages/EntitySettingsStaffing.tsx",
      "utf8"
    )

    expect(jobFormSrc).not.toContain('name="work_content"')
    expect(jobFormSrc).not.toContain("job-work-content")
    expect(positionFormSrc).not.toContain('id="position-work-content"')
    expect(workContentsPageSrc).toContain("Funciones / contenido de trabajo")
    expect(workContentsPageSrc).toContain("createPositionWorkContent")
    expect(workContentsPageSrc).toContain("updatePositionWorkContent")

    expect(resolutionFormSrc).toContain("isUeb && needs(\"r.emp\") && !parentCompany")
    expect(resolutionFormSrc).toContain("{isUeb && (")
    expect(resolutionFormSrc).toContain("positionWorkContentId")

    expect(staffingPageSrc).not.toContain("MoreHorizontal")
    expect(staffingPageSrc).not.toContain("<Popover")
    expect(staffingPageSrc).toContain("<span>Subárea</span>")
    expect(staffingPageSrc).toContain("<span>Editar</span>")
    expect(staffingPageSrc).toContain("/settings/work-contents")
  })

  it("resuelve {{c.fun}} desde position.work_content en contratos", () => {
    const contractData = {
      document_type: "CONTRACT" as const,
      contract_id: "c-1",
      contract_type_code: "INDETERMINADO",
      contract_type_name: "Tiempo Indeterminado",
      entity: {
        name: "Empresa Central",
        organism: "MINDUS",
        branch: "Industria",
        labor_code: "123",
        address: "Calle 1",
        province: "La Habana",
        municipality: "Plaza",
        revolution_year: "68",
      },
      representative: { name: "María López", position: "Directora" },
      worker: {
        full_name: "Carlos Gómez",
        identification: "88010112345",
        birth_date: "1988-01-01",
        profession: "Ingeniero",
        address: "Calle 2",
        province: "La Habana",
        municipality: "Plaza",
      },
      job: {
        name: "Especialista",
        occupational_category: "Técnico",
        salary_group_sequence: 12,
      },
      position: {
        name: "Especialista A",
        code: "ESP-A",
        work_location: "Sede Central",
        work_content: "Elaborar informes mensuales y atender auditorías.",
      },
      schedule: {
        daily_hours: 8,
        weekly_hours: 40,
        monthly_hours: 174,
        break_minutes: 30,
        text: "Lunes a Viernes 8:00-16:30",
      },
      contract: {
        type_name: "Tiempo Indeterminado",
        type_code: "INDETERMINADO",
        start_date: "2026-12-01",
        end_date: null,
        signature_date: "2026-12-01",
        signature_place: "La Habana",
        payment_method: "A tiempo",
        payment_schedule: "Mensual",
      },
      compensation: {
        base_salary: 5500,
        additional_payments: null,
        abnormal_conditions_payments: null,
        other_payments: null,
        total: 5500,
        currency: "CUP",
      },
      formalized_addendums: [],
    }

    const resolved = resolveAllDocumentVariables(contractData)
    expect(resolved.values["c.fun"]).toBe("Elaborar informes mensuales y atender auditorías.")

    const resolvedEmpty = resolveAllDocumentVariables({
      ...contractData,
      position: { ...contractData.position, work_content: null },
    })
    expect(resolvedEmpty.values["c.fun"]).toBeUndefined()
  })

  it("organiza Ajustes en 4 grupos, integra PositionWorkContentSelect en el ciclo laboral y mantiene paridad de migración", () => {
    const settingsSrc = fs.readFileSync(
      "src/modules/organization-structure/presentation/pages/EntitySettings.tsx",
      "utf8"
    )
    expect(settingsSrc).toContain("Organización y Personal")
    expect(settingsSrc).toContain("Salarios y Calendario")
    expect(settingsSrc).toContain("Contratos y Documentación")
    expect(settingsSrc).toContain("Accesos y Ayuda")
    expect(settingsSrc).toContain("/settings/work-contents")

    const lifecycleComponents = [
      "src/modules/people/presentation/components/HireCandidateDialog.tsx",
      "src/modules/people/presentation/components/WorkerForm.tsx",
      "src/modules/people/presentation/components/LinkWorkerToPositionDialog.tsx",
      "src/modules/people/presentation/components/ChangePositionDialog.tsx",
      "src/modules/people/presentation/components/ReincorporateWorkerDialog.tsx",
      "src/modules/people/presentation/components/PluriemployContractDialog.tsx",
    ]
    for (const filePath of lifecycleComponents) {
      const src = fs.readFileSync(filePath, "utf8")
      expect(src, `Expected PositionWorkContentSelect in ${filePath}`).toContain(
        "PositionWorkContentSelect"
      )
      expect(src, `Expected positionWorkContentId in ${filePath}`).toContain(
        "positionWorkContentId"
      )
    }

    const supaMig = fs.readFileSync(
      "supabase/migrations/20261204000003_position_work_contents_catalog.sql",
      "utf8"
    )
    const dbMig = fs.readFileSync(
      "src/db/migrations/20261204000003_position_work_contents_catalog.sql",
      "utf8"
    )
    expect(supaMig).toBe(dbMig)
  })
})
