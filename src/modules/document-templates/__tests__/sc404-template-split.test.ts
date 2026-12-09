import { describe, expect, it, vi } from "vitest"
import { DOCUMENT_VARIABLES } from "../domain/document-variables"
import {
  documentTypeCodeForTemplateType,
  reconcileTemplateAnalysisWithCatalog,
  templatePlaceholderExamplesForType,
} from "../domain/rules"
import type { DocumentTemplateAnalysis } from "../domain/entities"
import {
  blockedMessageFor,
  documentTypeLabelFor,
} from "@/modules/document-generation/domain/rules"
import { resolveAllDocumentVariables } from "@/modules/document-generation/domain/document-resolution.rules"
import type { Sc404DocumentData } from "@/modules/document-generation/domain/document-data"

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            if (table === "worker_vacations") {
              return {
                data: {
                  id: "vac-1",
                  worker_id: "w-1",
                  organization_entity_id: "ent-1",
                  start_date: "2026-11-10",
                  status: "APPROVED",
                },
                error: null,
              }
            }
            if (table === "worker_medical_certificates") {
              return {
                data: {
                  id: "cert-1",
                  worker_id: "w-1",
                  organization_entity_id: "ent-1",
                  start_date: "2026-11-12",
                },
                error: null,
              }
            }
            return { data: null, error: null }
          },
        }),
      }),
    }),
  },
}))

describe("Separación de plantillas SC-4-04: Vacaciones vs Certificados Médicos", () => {
  it("expone etiquetas diferenciadas y comparte exactamente el mismo catálogo de variables SC-4-04", () => {
    expect(documentTypeLabelFor("SC_4_04")).toBe("SC-4-04 Vacaciones")
    expect(documentTypeLabelFor("SC_4_04_MEDICAL_CERTIFICATE")).toBe(
      "SC-4-04 Certificados Médicos"
    )

    expect(documentTypeCodeForTemplateType("SC_4_04")).toBe("SC_4_04")
    expect(documentTypeCodeForTemplateType("SC_4_04_MEDICAL_CERTIFICATE")).toBe("SC_4_04")

    expect(templatePlaceholderExamplesForType("SC_4_04_MEDICAL_CERTIFICATE")).toEqual(
      templatePlaceholderExamplesForType("SC_4_04")
    )

    const visibleVac = DOCUMENT_VARIABLES.filter(
      (v) =>
        v.documentTypes.includes(documentTypeCodeForTemplateType("SC_4_04")) &&
        !v.catalogHiddenFor?.includes(documentTypeCodeForTemplateType("SC_4_04"))
    ).map((v) => v.key)
    const visibleMed = DOCUMENT_VARIABLES.filter(
      (v) =>
        v.documentTypes.includes(documentTypeCodeForTemplateType("SC_4_04_MEDICAL_CERTIFICATE")) &&
        !v.catalogHiddenFor?.includes(
          documentTypeCodeForTemplateType("SC_4_04_MEDICAL_CERTIFICATE")
        )
    ).map((v) => v.key)

    expect(visibleMed).toEqual(visibleVac)
    expect(visibleMed).toContain("s.nom")
    expect(visibleMed).toContain("s.ci")
    expect(visibleMed).toContain("s.f_des")
    expect(visibleMed).toContain("s.dias")
    expect(visibleMed).toContain("s.lic")
    expect(visibleMed).toContain("s.vac")
  })

  it("reconcilia correctamente el análisis de variables para SC_4_04_MEDICAL_CERTIFICATE y resuelve las variables del certificado", () => {
    const sc404Visible = DOCUMENT_VARIABLES.filter(
      (v) => v.documentTypes.includes("SC_4_04") && !v.catalogHiddenFor?.includes("SC_4_04")
    )
    const analysis: DocumentTemplateAnalysis = {
      analyzed_at: "2026-12-04T00:00:00Z",
      file_path: "entity/ent-1/templates/t-med/v1/CONFIGURED.docx",
      file_kind: "CONFIGURED",
      file_name: "SC404_Certificados_Medicos.docx",
      file_sha256: "sha-med",
      valid_docx: true,
      zip_signature_ok: true,
      has_document_xml: true,
      scanned_parts: ["word/document.xml"],
      paragraphs_scanned: 10,
      occurrences: sc404Visible.map((v) => ({ key: v.key, count: 1, split_runs: 0 })),
      recognized: [],
      required_variables: [],
      unknown_variables: sc404Visible.map((v) => ({ key: v.key, count: 1 })),
      incompatible_variables: [],
      malformed_placeholders: [],
      split_run_placeholders: 0,
      warnings: [],
    }

    const reconciled = reconcileTemplateAnalysisWithCatalog(
      analysis,
      "SC_4_04_MEDICAL_CERTIFICATE"
    )
    expect(reconciled.recognized).toHaveLength(sc404Visible.length)
    expect(reconciled.unknown_variables).toHaveLength(0)
    expect(reconciled.incompatible_variables).toHaveLength(0)

    const certSnapshot: Sc404DocumentData = {
      document_type: "SC_4_04",
      origin: {
        source_type: "MEDICAL_CERTIFICATE",
        source_id: "cert-1",
        start_date: "2026-11-12",
        end_date: null,
        natural_days: null,
        charged_days: null,
        days: 5,
        return_date: "2026-11-17",
        incorporation_date: "2026-11-17",
      },
      entity: { name: "Empresa Demo", code: "001" },
      worker: {
        full_name: "Ana Gómez Pérez",
        identification: "92050512345",
        first_name: "Ana",
        first_surname: "Gómez",
        second_surname: "Pérez",
      },
      area_name: "Operaciones",
      issued_at: "2026-11-12",
    }

    const resolved = resolveAllDocumentVariables(certSnapshot)
    expect(resolved.values["s.nom"]).toBe("Ana")
    expect(resolved.values["s.f_des"]).toBe("12/11/26")
    expect(resolved.values["s.dias"]).toBe("5 días")
    expect(resolved.values["s.lic"]).toBe("X")
    expect(resolved.values["s.vac"] ?? "").toBe("")
  })

  it("resuelve documentTypeCode estrictamente separado entre VACATION y MEDICAL_CERTIFICATE y genera mensaje específico cuando falta la plantilla", async () => {
    const { loadSourceContext } = await import(
      "@/modules/document-generation/infrastructure/document-source.repository"
    )

    const vacCtx = await loadSourceContext("VACATION", "vac-1")
    const certCtx = await loadSourceContext("MEDICAL_CERTIFICATE", "cert-1")

    expect(vacCtx.documentTypeCode).toBe("SC_4_04")
    expect(certCtx.documentTypeCode).toBe("SC_4_04_MEDICAL_CERTIFICATE")
    expect(certCtx.documentTypeCode).not.toBe(vacCtx.documentTypeCode)

    expect(
      blockedMessageFor("TEMPLATE_NONE", documentTypeLabelFor(certCtx.documentTypeCode))
    ).toBe(
      "No existe una versión de plantilla aplicable de SC-4-04 Certificados Médicos para la fecha de este documento."
    )
    expect(
      blockedMessageFor("TEMPLATE_NONE", documentTypeLabelFor(vacCtx.documentTypeCode))
    ).toBe(
      "No existe una versión de plantilla aplicable de SC-4-04 Vacaciones para la fecha de este documento."
    )
    expect(blockedMessageFor("TEMPLATE_NONE")).toBe(
      "No existe una versión de plantilla aplicable a la fecha de este documento."
    )
  })
})
