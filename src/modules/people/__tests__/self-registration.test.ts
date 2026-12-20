import { describe, expect, it, vi, afterEach } from "vitest"
import { validateEntityLogoFile } from "@/modules/organization-structure/infrastructure/entity-logo.repository"
import {
  buildSelfRegistrationPublicUrl,
  submitPublicSelfRegistration,
} from "@/modules/people/infrastructure/self-registration.repository"
import { validateCandidateRegistration } from "@/modules/people/domain/rules"
import type { CandidateRegistrationInput } from "@/modules/people/domain/entities"

function makeRegistration(overrides: Partial<CandidateRegistrationInput> = {}): CandidateRegistrationInput {
  return {
    first_name: "Ana",
    first_surname: "Pérez",
    second_surname: "Gómez",
    identification: "92051412345",
    birth_date: "14/05/1992",
    gender_id: "g-f",
    marital_status_id: "",
    skin_color_id: "",
    area_id: "area-entity-x",
    education_level_id: "edu-sup",
    education_level_name: "Superior",
    specialty: "Ingeniería Informática",
    phone: "+53 51234567",
    email: "ana@example.com",
    address: "Calle 23 #45",
    municipality: "Plaza de la Revolución",
    province: "La Habana",
    profession_or_trade: "Ingeniera",
    political_affiliation: "none",
    has_masters_degree: false,
    has_doctorate_degree: false,
    is_retired_or_rehired: "no",
    has_disciplinary_measures: false,
    driving_license_ids: [],
    has_pre_employment_check: false,
    has_criminal_record_check: false,
    pre_employment_check_file: null,
    criminal_record_check_file: null,
    disciplinary_document: null,
    pre_employment_check_present: false,
    criminal_record_check_present: false,
    ...overrides,
  }
}

describe("Autoregistro público por entidad y logotipo", () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it("construye el enlace directo público permanente usando el dominio donde corre la app", () => {
    const url = buildSelfRegistrationPublicUrl("abc123token", "https://miapp.sitecorp.cu/")
    expect(url).toBe("https://miapp.sitecorp.cu/registro/abc123token")

    vi.stubEnv("VITE_PUBLIC_APP_URL", "https://portal.empresa.cu/")
    expect(buildSelfRegistrationPublicUrl("tok-99")).toBe(
      "https://portal.empresa.cu/registro/tok-99"
    )
    vi.unstubAllEnvs()
  })

  it("valida formato y peso del logotipo de entidad (PNG/JPG/WebP <= 5MB)", () => {
    const validPng = new File([new Uint8Array([137, 80, 78, 71])], "logo.png", { type: "image/png" })
    expect(validateEntityLogoFile(validPng)).toBeNull()

    const invalidSvg = new File(["<svg></svg>"], "logo.svg", { type: "image/svg+xml" })
    expect(validateEntityLogoFile(invalidSvg)).toContain("Formato no admitido")

    const emptyFile = new File([], "vacio.png", { type: "image/png" })
    expect(validateEntityLogoFile(emptyFile)).toContain("vacío")

    const hugeFile = new File([new Uint8Array(5 * 1024 * 1024 + 10)], "grande.webp", {
      type: "image/webp",
    })
    expect(validateEntityLogoFile(hugeFile)).toContain("5 MB")
  })

  it("aplica las reglas de validación de ficha de candidato al autoregistro sin verificaciones públicas", () => {
    expect(validateCandidateRegistration(makeRegistration(), null)).toBeNull()
  })

  it("envía el registro público sin verificaciones ni capacidad de inyectar entity_ids externos", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ success: true, candidate_id: "cand-1", entity_name: "Empresa X" }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      )
    )
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const result = await submitPublicSelfRegistration(
      "0123456789abcdef0123456789abcdef",
      makeRegistration()
    )

    expect(result.candidate_id).toBe("cand-1")
    expect(result.entity_name).toBe("Empresa X")
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const [, requestInit] = fetchMock.mock.calls[0]
    expect(requestInit?.method).toBe("POST")
    const parsedBody = JSON.parse(String(requestInit?.body)) as {
      token: string
      payload: Record<string, unknown>
    }
    expect(parsedBody.token).toBe("0123456789abcdef0123456789abcdef")
    expect(parsedBody.payload.has_disciplinary_measures).toBe(false)
    expect(parsedBody.payload.has_pre_employment_check).toBe(false)
    expect(parsedBody.payload.has_criminal_record_check).toBe(false)
    expect(parsedBody.payload.organization_entity_id).toBeUndefined()
    expect(parsedBody.payload.entity_ids).toBeUndefined()
  })
})
