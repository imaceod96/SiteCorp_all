import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it, vi } from "vitest"
import {
  isCuadroJob,
  isDirectorJob,
  isSpecialDocumentRole,
  validateHireInput,
  validateReincorporationInput,
  validateWorkerRegistrationInput,
} from "../domain/rules"
import { hireCandidateWithContract } from "../application/hiring.commands"
import { reincorporateWorkerWithContract } from "../application/worker-transitions.commands"
import * as workerTransitionsRepo from "../infrastructure/worker-transitions.repository"
import { createWorkerWithPosition } from "../infrastructure/worker-expediente.repository"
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

  it("validateReincorporationInput NO solicita firma ni contrato cuando skipsContractTerms es true, pero sí los exige en contratos estándar", () => {
    const baseInput = {
      positionId: "pos-1",
      reincorporationDate: "2026-12-05",
      lastSeparationDate: "2026-11-30",
      resolutionDocument: false,
      skipsContractTerms: true,
      contractTypeId: null,
      signatureDate: null,
      formalization: {
        representativeAssignmentId: null,
        signatureDate: null,
        signaturePlace: "",
        paymentMethodId: "",
        paymentScheduleText: "",
        hasInvalidComponents: false,
        blocking: [],
      },
      isDetermined: false,
      contractStartDate: null,
      contractEndDate: null,
    }

    expect(validateReincorporationInput(baseInput)).toBeNull()
    expect(
      validateReincorporationInput({
        ...baseInput,
        reincorporationDate: "2026-11-30",
      })
    ).toContain("posterior al fin del período laboral anterior")

    expect(
      validateReincorporationInput({
        ...baseInput,
        skipsContractTerms: false,
        contractTypeId: "ct-1",
        signatureDate: "2026-12-05",
      })
    ).toBe("El lugar de firma es obligatorio.")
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

  it("reincorporateWorkerWithContract envía null en contrato y firma cuando contractTypeId es null (Cuadro)", async () => {
    const rpcSpy = vi.spyOn(workerTransitionsRepo, "reincorporateWorkerRpc").mockResolvedValue({
      workerId: "w-200",
      contractId: null,
      resolutionId: null,
    })

    const outcome = await reincorporateWorkerWithContract({
      workerId: "w-200",
      positionId: "pos-cuadro",
      reincorporationDate: "2026-12-05",
      contractTypeId: null,
      contractStartDate: null,
      contractEndDate: null,
      isDetermined: false,
      representativeAssignmentId: null,
      signatureDate: null,
      signaturePlace: null,
      paymentMethodId: null,
      paymentScheduleText: null,
      compensationComponents: null,
    })

    expect(outcome.workerId).toBe("w-200")
    expect(rpcSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        workerId: "w-200",
        positionId: "pos-cuadro",
        reincorporationDate: "2026-12-05",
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

  it("ReincorporateWorkerDialog oculta firma/contrato y muestra confirmación específica para Cuadros", () => {
    const src = readFileSync(
      resolve(__dirname, "../presentation/components/ReincorporateWorkerDialog.tsx"),
      "utf8"
    )
    expect(src).toContain("skipsContractTerms: isCuadro || isDirector")
    expect(src).toContain("isCuadroOrDirector")
    expect(src).toContain("reactivación registrada sin contrato ni firma")
  })

  it("validateWorkerRegistrationInput NO solicita firma ni contrato cuando skipsContractTerms es true (Cuadro en alta directa)", () => {
    const cuadroRegistration = {
      positionId: "pos-cuadro",
      positionAvailable: true,
      skipsContractTerms: true,
      contractTypeId: "",
      isDetermined: false,
      contractStartDate: "",
      contractEndDate: "",
      signatureDate: "",
      signaturePlace: "",
      paymentMethodId: "",
      hasInvalidComponents: false,
      blocking: [],
      representativeAssignmentId: null,
    }

    expect(validateWorkerRegistrationInput(cuadroRegistration)).toBeNull()

    expect(
      validateWorkerRegistrationInput({
        ...cuadroRegistration,
        skipsContractTerms: false,
        contractTypeId: "ct-1",
        contractStartDate: "2026-12-01",
        signatureDate: "2026-12-01",
      })
    ).toBe("El lugar de firma es obligatorio")
  })

  it("createWorkerWithPosition sanitiza cadenas vacías a null y omite contrato/firma para Cuadro", async () => {
    const rpcSpy = vi.spyOn(supabase, "rpc").mockResolvedValue({
      data: { worker_id: "w-cuadro-1" },
      error: null,
    } as never)

    const workerId = await createWorkerWithPosition({
      entityId: "ent-1",
      person: {
        first_name: "Ana",
        first_surname: "Pérez",
        second_surname: null,
        identification: "90010112345",
        birth_date: "1990-01-01",
        gender_id: "g-1",
        marital_status_id: null,
        education_level_id: null,
        specialty: null,
        has_masters_degree: false,
        has_doctorate_degree: false,
        profession_or_trade: "Directiva",
        skin_color_id: null,
        address: "Calle 1",
        province: "La Habana",
        municipality: "Plaza",
        phone: null,
        email: null,
      },
      positionId: "pos-cuadro",
      hireDate: "2026-12-01",
      contractTypeId: "",
      contractStartDate: "",
      contractEndDate: "",
      representativeAssignmentId: "",
      drivingLicenseCategoryIds: [],
      signatureDate: "",
      signaturePlace: "",
      paymentMethodId: "",
      compensationComponents: null,
      paymentScheduleText: "",
    })

    expect(workerId).toBe("w-cuadro-1")
    expect(rpcSpy).toHaveBeenCalledWith(
      "create_worker_with_position",
      expect.objectContaining({
        p_hire_date: "2026-12-01",
        p_contract_type_id: null,
        p_contract_start_date: null,
        p_contract_end_date: null,
        p_representative_assignment_id: null,
        p_signature_date: null,
        p_signature_place: null,
        p_payment_method_id: null,
        p_payment_schedule_text: null,
      })
    )

    rpcSpy.mockRestore()
  })

  it("WorkerForm y HireCandidateDialog omiten firma/contrato y plantilla contractual para Cuadros", () => {
    const workerFormSrc = readFileSync(
      resolve(__dirname, "../presentation/components/WorkerForm.tsx"),
      "utf8"
    )
    const hireDialogSrc = readFileSync(
      resolve(__dirname, "../presentation/components/HireCandidateDialog.tsx"),
      "utf8"
    )

    expect(workerFormSrc).toContain("isCuadroSelected")
    expect(workerFormSrc).toContain("skipsContractTerms: isCuadroSelected")
    expect(workerFormSrc).toContain("Cargo de Cuadro")
    expect(hireDialogSrc).toContain("isCuadro || isDirector || isPrincipalSpecialist")
    expect(hireDialogSrc).toContain("skipsContractTerms: isCuadroOrDirector")
  })

  it("la migración 20261201000003 mantiene paridad con src/db/migrations y no referencia columnas inexistentes ni borra candidatos", () => {
    const rootDir = resolve(__dirname, "../../../..")
    const supabaseSql = readFileSync(
      resolve(rootDir, "supabase/migrations/20261201000003_cuadro_alternativa_2_and_rls_fixes.sql"),
      "utf8"
    )
    const mirrorSql = readFileSync(
      resolve(rootDir, "src/db/migrations/20261201000003_cuadro_alternativa_2_and_rls_fixes.sql"),
      "utf8"
    )

    expect(supabaseSql).toBe(mirrorSql)
    expect(supabaseSql).not.toMatch(/political_affiliation|is_retired_or_rehired|has_disciplinary_measures/i)
    expect(supabaseSql).not.toMatch(/DELETE\s+FROM\s+public\.candidates/i)
    expect(supabaseSql).toContain("UPDATE public.candidates")
    expect(supabaseSql).toContain("SET worker_id = v_worker_id")
    expect(supabaseSql).toContain("cd.original_file_name")
    expect(supabaseSql).not.toContain("cd.file_name")
  })
})
