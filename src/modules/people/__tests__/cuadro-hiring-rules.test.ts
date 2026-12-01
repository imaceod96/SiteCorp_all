import { describe, expect, it, vi } from "vitest"
import {
  isCuadroJob,
  isDirectorJob,
  isSpecialDocumentRole,
  validateHireInput,
} from "../domain/rules"
import { hireCandidateWithContract } from "../application/hiring.commands"
import * as workerTransitionsRepo from "../infrastructure/worker-transitions.repository"
import { supabase } from "@/lib/supabase"

describe("Contratación de Cuadros — Exención de firma y términos contractuales", () => {
  it("detecta correctamente si un puesto es Cuadro por flag o por categoría ocupacional", () => {
    expect(isCuadroJob({ is_cuadro: true })).toBe(true)
    expect(isCuadroJob({ is_cuadro: false, occupational_category: { code: "CUADRO" } })).toBe(true)
    expect(isCuadroJob({ is_cuadro: false, occupational_category: { code: "CUADRO_DIRECTIVO" } })).toBe(true)
    expect(isCuadroJob({ is_cuadro: false, occupational_category: { code: "TECNICO" } })).toBe(false)
    expect(isCuadroJob(null)).toBe(false)
    expect(isDirectorJob({ occupational_category: { code: "CUADRO_DIRECTIVO" } })).toBe(true)
    expect(isDirectorJob({ occupational_category: { code: "CUADRO" } })).toBe(true)
    expect(isDirectorJob({ occupational_category: { code: "TECNICO" } })).toBe(false)
  })

  it("identifica que un Cuadro o Director es un rol con tratamiento especial (specialDocumentRole)", () => {
    expect(isSpecialDocumentRole({ is_cuadro: true })).toBe(true)
    expect(isSpecialDocumentRole({ is_cuadro: false, occupational_category: { code: "CUADRO" } })).toBe(true)
    expect(isSpecialDocumentRole({ is_cuadro: false, is_principal_specialist: true })).toBe(true)
    expect(isSpecialDocumentRole({ is_cuadro: false, occupational_category: { code: "TECNICO" } })).toBe(false)
  })

  it("validateHireInput NO solicita lugar de firma, fecha de firma ni contrato cuando skipsContractTerms es true", () => {
    const cuadroInput = {
      hasCandidate: true,
      positionId: "pos-1",
      hireDate: "2026-12-01",
      resolutionDocument: false,
      skipsContractTerms: true,
      contractTypeId: null,
      signatureDate: null,
      formalization: {
        representativeAssignmentId: null,
        signatureDate: null,
        signaturePlace: null,
        paymentMethodId: null,
        paymentScheduleText: null,
        hasInvalidComponents: false,
        blocking: [],
      },
      readiness: null,
      templateBlockedMessage: null,
      isDetermined: false,
      contractStartDate: null,
      contractEndDate: null,
    }

    // Para Cuadros, no se pide lugar de firma ni datos contractuales
    expect(validateHireInput(cuadroInput)).toBeNull()

    // Pero sí exige persona, puesto y fecha de incorporación
    expect(validateHireInput({ ...cuadroInput, hasCandidate: false })).toBe("Selecciona la persona a contratar.")
    expect(validateHireInput({ ...cuadroInput, positionId: "" })).toBe("Selecciona un puesto.")
    expect(validateHireInput({ ...cuadroInput, hireDate: "" })).toBe("La fecha de incorporación es obligatoria.")
  })

  it("validateHireInput SÍ solicita lugar de firma para contratos estándar cuando skipsContractTerms es false", () => {
    const standardInput = {
      hasCandidate: true,
      positionId: "pos-1",
      hireDate: "2026-12-01",
      resolutionDocument: false,
      skipsContractTerms: false,
      contractTypeId: "ct-1",
      signatureDate: "2026-12-01",
      formalization: {
        representativeAssignmentId: "rep-1",
        signatureDate: "2026-12-01",
        signaturePlace: "", // Vacío
        paymentMethodId: "pm-1",
        paymentScheduleText: "Quincenal",
        hasInvalidComponents: false,
        blocking: [],
      },
      readiness: { ready: true, missing: [] },
      templateBlockedMessage: null,
      isDetermined: false,
      contractStartDate: "2026-12-01",
      contractEndDate: null,
    }

    expect(validateHireInput(standardInput)).toBe("El lugar de firma es obligatorio.")
  })

  it("hireCandidateWithContract envía null en fecha de firma, lugar de firma y contrato para roles especiales", async () => {
    const rpcSpy = vi.spyOn(workerTransitionsRepo, "hireCandidateRpc").mockResolvedValue({
      workerId: "w-100",
      contractId: null,
      resolutionId: null,
    })

    const outcome = await hireCandidateWithContract({
      candidateId: "cand-1",
      positionId: "pos-1",
      hireDate: "2026-12-01",
      notes: null,
      contractTypeId: "",
      contractStartDate: "",
      contractEndDate: "",
      isDetermined: false,
      specialDocumentRole: true,
      representativeAssignmentId: null,
      signatureDate: "",
      signaturePlace: "",
      paymentMethodId: "",
      paymentScheduleText: "",
      compensationComponents: null,
    })

    expect(outcome.workerId).toBe("w-100")
    expect(rpcSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        candidateId: "cand-1",
        positionId: "pos-1",
        hireDate: "2026-12-01",
        contractTypeId: null,
        contractStartDate: null,
        contractEndDate: null,
        signatureDate: null,
        signaturePlace: null,
        paymentMethodId: null,
      })
    )

    rpcSpy.mockRestore()
  })

  it("hireCandidateRpc sanitiza cadenas vacías a null para PostgREST evitando invalid input syntax for type date: \"\"", async () => {
    const rpcSpy = vi.spyOn(supabase, "rpc").mockResolvedValue({
      data: { worker_id: "w-1" },
      error: null,
    } as never)

    await workerTransitionsRepo.hireCandidateRpc({
      candidateId: "cand-1",
      positionId: "pos-1",
      hireDate: "2026-12-01",
      contractTypeId: "  ",
      contractStartDate: "",
      contractEndDate: "",
      notes: " ",
      representativeAssignmentId: "",
      signatureDate: "",
      signaturePlace: "",
      paymentMethodId: "",
      compensationComponents: null,
      paymentScheduleText: "",
    })

    expect(rpcSpy).toHaveBeenCalledWith(
      "hire_candidate",
      expect.objectContaining({
        p_hire_date: "2026-12-01",
        p_contract_type_id: null,
        p_contract_start_date: null,
        p_contract_end_date: null,
        p_notes: null,
        p_representative_assignment_id: null,
        p_signature_date: null,
        p_signature_place: null,
        p_payment_method_id: null,
        p_payment_schedule_text: null,
      })
    )

    rpcSpy.mockRestore()
  })
})
