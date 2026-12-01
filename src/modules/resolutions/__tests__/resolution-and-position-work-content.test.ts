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

  it("mueve work_content fuera de JobForm hacia PositionForm y elimina el menú desplegable de Áreas", () => {
    const jobFormSrc = fs.readFileSync(
      "src/modules/organization-structure/presentation/components/JobForm.tsx",
      "utf8"
    )
    const positionFormSrc = fs.readFileSync(
      "src/modules/organization-structure/presentation/components/PositionForm.tsx",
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
    expect(positionFormSrc).toContain('id="position-work-content"')
    expect(positionFormSrc).toContain("Funciones / contenido de trabajo")

    expect(resolutionFormSrc).toContain("isUeb && needs(\"r.emp\") && !parentCompany")
    expect(resolutionFormSrc).toContain("{isUeb && (")

    expect(staffingPageSrc).not.toContain("MoreHorizontal")
    expect(staffingPageSrc).not.toContain("<Popover")
    expect(staffingPageSrc).toContain("<span>Subárea</span>")
    expect(staffingPageSrc).toContain("<span>Editar</span>")
  })
})
