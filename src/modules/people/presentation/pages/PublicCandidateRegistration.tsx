import * as React from "react"
import { useParams } from "react-router-dom"
import { Building2, CheckCircle2, Clock, Link2Off, RefreshCw, Send } from "lucide-react"
import { SiteCorpCard } from "@/shared/components/ui/sitecorp-card"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { SiteCorpSelect } from "@/shared/components/ui/sitecorp-select"
import { SiteCorpLoading } from "@/shared/components/ui/sitecorp-loading"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { SelectItem } from "@/shared/components/ui/select"
import { Label } from "@/shared/components/ui/label"
import { Textarea } from "@/shared/components/ui/textarea"
import {
  IDENTIFICATION_LENGTH,
  ciToBirthDate,
  formatIsoDateToDisplay,
  resolveGenderIdFromCi,
  sanitizeIdentificationInput,
  validateIdentificationWithBirthDate,
} from "@/utils/ci"
import { CUBA_PROVINCES_FULL, cubaMunicipalityOptions } from "@/data/cuba-locations-full"
import { DrivingLicenseSelector } from "@/modules/people/presentation/components/DrivingLicenseSelector"
import { AcademicDegreeCheckboxes } from "@/modules/people/presentation/components/AcademicDegreeCheckboxes"
import {
  candidateRequiresSpecialty,
  personFullName,
  validateCandidateRegistration,
} from "@/modules/people/domain/rules"
import type { CandidateRegistrationInput } from "@/modules/people/domain/entities"
import {
  PublicSelfRegistrationError,
  fetchPublicSelfRegistrationPortal,
  submitPublicSelfRegistration,
  type PublicSelfRegistrationErrorCode,
  type PublicSelfRegistrationPortalData,
} from "../../infrastructure/self-registration.repository"

const POLITICAL_AFFILIATIONS = [
  { id: "pcc", name: "PCC" },
  { id: "ujc", name: "UJC" },
  { id: "none", name: "Ninguna" },
]

const RETIRED_REHIRED_OPTIONS = [
  { id: "yes", name: "Sí" },
  { id: "no", name: "No" },
]

const EDUCATION_LEVEL_ORDER = [
  "Primaria",
  "Secundaria",
  "Obrero Calificado",
  "Media",
  "Técnico Medio",
  "Superior",
]

interface PublicCandidateFormState {
  first_name: string
  first_surname: string
  second_surname: string
  identification: string
  birth_date: string
  gender_id: string
  marital_status_id: string
  phone: string
  email: string
  address: string
  municipality: string
  province: string
  education_level_id: string
  specialty: string
  has_masters_degree: boolean
  has_doctorate_degree: boolean
  profession_or_trade: string
  political_affiliation: string
  is_retired_or_rehired: string
  skin_color_id: string
  area_id: string
  driving_license_ids: string[]
}

const emptyFormState: PublicCandidateFormState = {
  first_name: "",
  first_surname: "",
  second_surname: "",
  identification: "",
  birth_date: "",
  gender_id: "",
  marital_status_id: "",
  phone: "",
  email: "",
  address: "",
  municipality: "",
  province: "",
  education_level_id: "",
  specialty: "",
  has_masters_degree: false,
  has_doctorate_degree: false,
  profession_or_trade: "",
  political_affiliation: "",
  is_retired_or_rehired: "",
  skin_color_id: "",
  area_id: "",
  driving_license_ids: [],
}

function getEntityInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return "SC"
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return `${words[0][0]}${words[1][0]}`.toUpperCase()
}

function isSafeHttpUrl(url: string | null | undefined): string | null {
  const trimmed = (url ?? "").trim()
  if (!trimmed) return null
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed
  }
  return null
}

const FormSection: React.FC<{
  title: string
  children: React.ReactNode
}> = ({ title, children }) => (
  <SiteCorpCard>
    <div className="space-y-4">
      <h2 className="border-b border-border pb-2 text-sm font-semibold text-ink">{title}</h2>
      {children}
    </div>
  </SiteCorpCard>
)

const PublicCandidateRegistration = () => {
  const { token = "" } = useParams<{ token: string }>()

  const [portal, setPortal] = React.useState<PublicSelfRegistrationPortalData | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [portalError, setPortalError] = React.useState<{
    message: string
    code?: PublicSelfRegistrationErrorCode
  } | null>(null)
  const [logoError, setLogoError] = React.useState(false)

  const [formData, setFormData] = React.useState<PublicCandidateFormState>(emptyFormState)
  const [municipalities, setMunicipalities] = React.useState<{ id: string; name: string }[]>([])
  const [honeypot, setHoneypot] = React.useState("")
  const [submitting, setSubmitting] = React.useState(false)
  const [formError, setFormError] = React.useState<string | null>(null)
  const [submittedCandidateName, setSubmittedCandidateName] = React.useState<string | null>(null)

  const birthDateClearedRef = React.useRef(false)

  const loadPortal = React.useCallback(async () => {
    const cleanToken = token.trim()
    if (!cleanToken) {
      setPortalError({
        message: "El enlace de registro no es válido.",
        code: "INVALID_TOKEN",
      })
      setLoading(false)
      return
    }

    setLoading(true)
    setPortalError(null)
    setLogoError(false)

    try {
      const data = await fetchPublicSelfRegistrationPortal(cleanToken)
      setPortal(data)
    } catch (err) {
      if (err instanceof PublicSelfRegistrationError) {
        setPortalError({ message: err.message, code: err.code })
      } else {
        setPortalError({
          message: "No se pudo cargar el formulario de registro.",
        })
      }
      setPortal(null)
    } finally {
      setLoading(false)
    }
  }, [token])

  React.useEffect(() => {
    void loadPortal()
  }, [loadPortal])

  React.useEffect(() => {
    if (!portal?.entity.name) return
    const previousTitle = document.title
    document.title = `Registro de candidato · ${portal.entity.name}`
    return () => {
      document.title = previousTitle
    }
  }, [portal?.entity.name])

  const genders = React.useMemo(() => portal?.catalogs.genders ?? [], [portal])
  const maritalStatuses = React.useMemo(() => portal?.catalogs.maritalStatuses ?? [], [portal])
  const educationLevels = React.useMemo(() => portal?.catalogs.educationLevels ?? [], [portal])
  const skinColors = React.useMemo(() => portal?.catalogs.skinColors ?? [], [portal])
  const drivingLicenseCategories = React.useMemo(
    () => portal?.catalogs.licenseCategories ?? [],
    [portal]
  )
  const areas = React.useMemo(() => portal?.catalogs.areas ?? [], [portal])

  const provinces = React.useMemo(
    () => CUBA_PROVINCES_FULL.map((name) => ({ id: name, name })),
    []
  )

  const handleFormChange = (
    field: keyof PublicCandidateFormState,
    value: string | boolean
  ) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
  }

  const handleIdentificationChange = (value: string) => {
    const cleaned = sanitizeIdentificationInput(value)

    setFormData((prev) => {
      const prevDerivedIso = ciToBirthDate(prev.identification)
      const prevDerivedDisplay = prevDerivedIso ? formatIsoDateToDisplay(prevDerivedIso) : ""
      const nextDerivedIso = ciToBirthDate(cleaned)
      const nextDerivedDisplay = nextDerivedIso ? formatIsoDateToDisplay(nextDerivedIso) : ""

      let nextBirthDate = prev.birth_date
      const firstSixChanged = cleaned.slice(0, 6) !== prev.identification.slice(0, 6)
      if (firstSixChanged || nextDerivedDisplay) {
        birthDateClearedRef.current = false
      }

      if (
        nextDerivedDisplay &&
        (!birthDateClearedRef.current ||
          firstSixChanged ||
          !prev.birth_date ||
          prev.birth_date === prevDerivedDisplay)
      ) {
        nextBirthDate = nextDerivedDisplay
      }

      const prevDerivedGenderId = resolveGenderIdFromCi(prev.identification, genders)
      const nextDerivedGenderId = resolveGenderIdFromCi(cleaned, genders)
      let nextGenderId = prev.gender_id
      if (nextDerivedGenderId && (!prev.gender_id || prev.gender_id === prevDerivedGenderId)) {
        nextGenderId = nextDerivedGenderId
      }

      return {
        ...prev,
        identification: cleaned,
        birth_date: nextBirthDate,
        gender_id: nextGenderId,
      }
    })
  }

  React.useEffect(() => {
    if (genders.length === 0 || formData.gender_id || !formData.identification) return
    const derivedGenderId = resolveGenderIdFromCi(formData.identification, genders)
    if (derivedGenderId) {
      setFormData((prev) => (prev.gender_id ? prev : { ...prev, gender_id: derivedGenderId }))
    }
  }, [genders, formData.identification, formData.gender_id])

  const handleProvinceChange = (province: string) => {
    setFormData((prev) => ({ ...prev, province, municipality: "" }))
    setMunicipalities(
      province ? cubaMunicipalityOptions(province).map((name) => ({ id: name, name })) : []
    )
  }

  const educationLevelName = () =>
    educationLevels.find((level) => level.id === formData.education_level_id)?.name || ""

  const handleEducationLevelChange = (value: string) => {
    const levelId = value === "__placeholder__" ? "" : value
    const level = educationLevels.find((l) => l.id === levelId)
    const needsSpecialty = candidateRequiresSpecialty(level?.name)
    setFormData((prev) => ({
      ...prev,
      education_level_id: levelId,
      specialty: needsSpecialty ? prev.specialty : "",
    }))
  }

  const buildRegistrationInput = (): CandidateRegistrationInput => ({
    first_name: formData.first_name,
    first_surname: formData.first_surname,
    second_surname: formData.second_surname,
    identification: formData.identification,
    birth_date: formData.birth_date,
    gender_id: formData.gender_id,
    marital_status_id: formData.marital_status_id,
    skin_color_id: formData.skin_color_id,
    area_id: formData.area_id || null,
    education_level_id: formData.education_level_id,
    education_level_name: educationLevelName(),
    specialty: formData.specialty,
    phone: formData.phone,
    email: formData.email,
    address: formData.address,
    municipality: formData.municipality,
    province: formData.province,
    profession_or_trade: formData.profession_or_trade,
    political_affiliation: formData.political_affiliation,
    has_masters_degree: formData.has_masters_degree,
    has_doctorate_degree: formData.has_doctorate_degree,
    is_retired_or_rehired: formData.is_retired_or_rehired,
    has_disciplinary_measures: false,
    driving_license_ids: formData.driving_license_ids,
    has_pre_employment_check: false,
    has_criminal_record_check: false,
    pre_employment_check_file: null,
    criminal_record_check_file: null,
    disciplinary_document: null,
    pre_employment_check_present: false,
    criminal_record_check_present: false,
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return

    const registration = buildRegistrationInput()
    const validationError = validateCandidateRegistration(
      registration,
      validateIdentificationWithBirthDate(formData.identification, formData.birth_date)
    )

    if (validationError) {
      setFormError(validationError)
      return
    }

    setSubmitting(true)
    setFormError(null)

    try {
      await submitPublicSelfRegistration(token, registration, honeypot)
      const fullName = personFullName({
        first_name: formData.first_name.trim(),
        first_surname: formData.first_surname.trim(),
        second_surname: formData.second_surname.trim() || null,
      })
      setSubmittedCandidateName(fullName)
      birthDateClearedRef.current = false
      setFormData(emptyFormState)
      setMunicipalities([])
      window.scrollTo({ top: 0, behavior: "smooth" })
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "No se pudo completar el registro. Inténtalo de nuevo."
      )
    } finally {
      setSubmitting(false)
    }
  }

  const safeLogoUrl = isSafeHttpUrl(portal?.entity.logo_url)
  const requiresSpecialty = candidateRequiresSpecialty(educationLevelName())

  if (loading) {
    return (
      <div className="min-h-dvh bg-sitecorp-background px-4 py-10 sm:px-6">
        <div className="mx-auto max-w-3xl space-y-6">
          <SiteCorpCard>
            <SiteCorpLoading rows={5} />
          </SiteCorpCard>
        </div>
      </div>
    )
  }

  if (portalError || !portal) {
    const isPaused = portalError?.code === "PAUSED"
    const isInvalid = portalError?.code === "INVALID_TOKEN"

    return (
      <div className="flex min-h-dvh items-center justify-center bg-sitecorp-background px-4 py-10">
        <div className="w-full max-w-lg rounded-2xl border border-border bg-white p-6 text-center shadow-sm sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-sitecorp-primary/10 text-sitecorp-primary">
            {isPaused ? <Clock className="h-6 w-6" /> : <Link2Off className="h-6 w-6" />}
          </div>
          <h1 className="mt-4 text-xl font-bold text-ink">
            {isPaused
              ? "Convocatoria pausada"
              : isInvalid
                ? "Enlace no disponible"
                : "No se pudo abrir el formulario"}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {portalError?.message ||
              "Este enlace de registro no está activo o no es válido actualmente."}
          </p>
          {!isPaused && !isInvalid && (
            <SiteCorpButton className="mt-6" onClick={() => void loadPortal()}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Reintentar
            </SiteCorpButton>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-dvh bg-sitecorp-background">
      {/* Encabezado superior centrado con nombre y logotipo de la entidad */}
      <header className="border-b border-border bg-white">
        <div className="mx-auto flex max-w-3xl flex-col items-center px-4 py-6 text-center sm:px-6">
          {safeLogoUrl && !logoError ? (
            <div className="mb-3 flex max-h-24 max-w-[240px] items-center justify-center rounded-xl border border-border bg-white p-2">
              <img
                src={safeLogoUrl}
                alt={`Logotipo de ${portal.entity.name}`}
                className="max-h-20 w-auto object-contain"
                onError={() => setLogoError(true)}
              />
            </div>
          ) : (
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-xl bg-sitecorp-primary/10 text-sitecorp-primary">
              <Building2 className="h-6 w-6" />
              <span className="sr-only">{getEntityInitials(portal.entity.name)}</span>
            </div>
          )}
          <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">
            {portal.entity.name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Formulario de registro de candidato
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
        {submittedCandidateName ? (
          <SiteCorpCard>
            <div className="py-6 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-sitecorp-success/15 text-sitecorp-success">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h2 className="mt-4 text-xl font-bold text-ink">
                Registro enviado correctamente
              </h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                Los datos de <span className="font-semibold text-ink">{submittedCandidateName}</span>{" "}
                quedaron registrados como candidato en{" "}
                <span className="font-semibold text-ink">{portal.entity.name}</span>.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <SiteCorpButton
                  type="button"
                  onClick={() => {
                    setSubmittedCandidateName(null)
                    setFormError(null)
                  }}
                >
                  Registrar otro candidato
                </SiteCorpButton>
              </div>
            </div>
          </SiteCorpCard>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Campo trampa oculto para bots automatizados */}
            <div className="sr-only" aria-hidden="true">
              <label htmlFor="company-website-check">Sitio web</label>
              <input
                id="company-website-check"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </div>

            <p className="text-xs text-muted-foreground">
              Complete sus datos personales y profesionales. Los campos marcados con * son
              obligatorios.
            </p>

            {/* Sección 1: Identificación */}
            <FormSection title="Identificación">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Nombre *</Label>
                  <SiteCorpInput
                    type="text"
                    placeholder="Nombre"
                    value={formData.first_name}
                    onChange={(e) => handleFormChange("first_name", e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Primer apellido *</Label>
                  <SiteCorpInput
                    type="text"
                    placeholder="Primer apellido"
                    value={formData.first_surname}
                    onChange={(e) => handleFormChange("first_surname", e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Segundo apellido</Label>
                  <SiteCorpInput
                    type="text"
                    placeholder="Segundo apellido"
                    value={formData.second_surname}
                    onChange={(e) => handleFormChange("second_surname", e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Identificación *</Label>
                  <SiteCorpInput
                    type="text"
                    inputMode="numeric"
                    maxLength={IDENTIFICATION_LENGTH}
                    placeholder="11 dígitos"
                    value={formData.identification}
                    onChange={(e) => handleIdentificationChange(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Fecha de nacimiento (dd/mm/aaaa) *</Label>
                  <SiteCorpInput
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="dd/mm/aaaa"
                    value={formData.birth_date}
                    required
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, "").substring(0, 8)
                      let formatted = val
                      if (val.length > 4) {
                        formatted = `${val.substring(0, 2)}/${val.substring(2, 4)}/${val.substring(4, 8)}`
                      } else if (val.length > 2) {
                        formatted = `${val.substring(0, 2)}/${val.substring(2)}`
                      }
                      birthDateClearedRef.current = formatted.length === 0
                      handleFormChange("birth_date", formatted)
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Sexo</Label>
                  <SiteCorpSelect
                    value={formData.gender_id || undefined}
                    onValueChange={(value) =>
                      handleFormChange("gender_id", value === "__placeholder__" ? "" : value)
                    }
                  >
                    <SelectItem value="__placeholder__">Seleccionar...</SelectItem>
                    {genders.map((gender) => (
                      <SelectItem key={gender.id} value={gender.id}>
                        {gender.name}
                      </SelectItem>
                    ))}
                  </SiteCorpSelect>
                </div>
                <div className="space-y-1.5">
                  <Label>Color de piel</Label>
                  <SiteCorpSelect
                    value={formData.skin_color_id || undefined}
                    onValueChange={(value) =>
                      handleFormChange("skin_color_id", value === "__placeholder__" ? "" : value)
                    }
                  >
                    <SelectItem value="__placeholder__">Seleccionar...</SelectItem>
                    {skinColors.map((color) => (
                      <SelectItem key={color.id} value={color.id}>
                        {color.name}
                      </SelectItem>
                    ))}
                  </SiteCorpSelect>
                </div>
              </div>
            </FormSection>

            {/* Sección 2: Datos personales */}
            <FormSection title="Datos personales">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Estado civil</Label>
                  <SiteCorpSelect
                    value={formData.marital_status_id || undefined}
                    onValueChange={(value) =>
                      handleFormChange(
                        "marital_status_id",
                        value === "__placeholder__" ? "" : value
                      )
                    }
                  >
                    <SelectItem value="__placeholder__">Seleccionar...</SelectItem>
                    {maritalStatuses.map((status) => (
                      <SelectItem key={status.id} value={status.id}>
                        {status.name}
                      </SelectItem>
                    ))}
                  </SiteCorpSelect>
                </div>
                <div className="space-y-1.5">
                  <Label>Afiliación política</Label>
                  <SiteCorpSelect
                    value={formData.political_affiliation || undefined}
                    onValueChange={(value) =>
                      handleFormChange(
                        "political_affiliation",
                        value === "__placeholder__" ? "" : value
                      )
                    }
                  >
                    <SelectItem value="__placeholder__">Seleccionar...</SelectItem>
                    {POLITICAL_AFFILIATIONS.map((aff) => (
                      <SelectItem key={aff.id} value={aff.id}>
                        {aff.name}
                      </SelectItem>
                    ))}
                  </SiteCorpSelect>
                </div>
                <div className="space-y-1.5">
                  <Label>Retirado o Recontratado</Label>
                  <SiteCorpSelect
                    value={formData.is_retired_or_rehired || undefined}
                    onValueChange={(value) =>
                      handleFormChange(
                        "is_retired_or_rehired",
                        value === "__placeholder__" ? "" : value
                      )
                    }
                  >
                    <SelectItem value="__placeholder__">Seleccionar...</SelectItem>
                    {RETIRED_REHIRED_OPTIONS.map((opt) => (
                      <SelectItem key={opt.id} value={opt.id}>
                        {opt.name}
                      </SelectItem>
                    ))}
                  </SiteCorpSelect>
                </div>
              </div>
            </FormSection>

            {/* Sección 3: Contacto y dirección */}
            <FormSection title="Contacto y dirección">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Teléfono</Label>
                  <SiteCorpInput
                    type="tel"
                    placeholder="+53 5 123 4567"
                    value={formData.phone}
                    onChange={(e) => handleFormChange("phone", e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Email</Label>
                  <SiteCorpInput
                    type="email"
                    placeholder="correo@ejemplo.com"
                    value={formData.email}
                    onChange={(e) => handleFormChange("email", e.target.value)}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Dirección particular *</Label>
                  <Textarea
                    placeholder="Dirección completa"
                    value={formData.address}
                    onChange={(e) => handleFormChange("address", e.target.value)}
                    rows={2}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Provincia *</Label>
                  <SiteCorpSelect
                    value={formData.province || undefined}
                    onValueChange={(value) =>
                      handleProvinceChange(value === "__placeholder__" ? "" : value)
                    }
                  >
                    <SelectItem value="__placeholder__">Seleccionar...</SelectItem>
                    {provinces.map((province) => (
                      <SelectItem key={province.id} value={province.id}>
                        {province.name}
                      </SelectItem>
                    ))}
                  </SiteCorpSelect>
                </div>
                <div className="space-y-1.5">
                  <Label>Municipio *</Label>
                  <SiteCorpSelect
                    value={formData.municipality || undefined}
                    onValueChange={(value) =>
                      handleFormChange("municipality", value === "__placeholder__" ? "" : value)
                    }
                    disabled={!formData.province}
                  >
                    <SelectItem value="__placeholder__">Seleccionar...</SelectItem>
                    {municipalities.map((muni) => (
                      <SelectItem key={muni.id} value={muni.id}>
                        {muni.name}
                      </SelectItem>
                    ))}
                  </SiteCorpSelect>
                </div>
              </div>
            </FormSection>

            {/* Sección 4: Formación */}
            <FormSection title="Formación">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Área de interés</Label>
                  <SiteCorpSelect
                    value={formData.area_id || undefined}
                    onValueChange={(value) =>
                      handleFormChange("area_id", value === "__placeholder__" ? "" : value)
                    }
                  >
                    <SelectItem value="__placeholder__">Seleccionar área...</SelectItem>
                    {areas.map((area) => (
                      <SelectItem key={area.id} value={area.id}>
                        {area.name}
                      </SelectItem>
                    ))}
                  </SiteCorpSelect>
                </div>
                <div className="space-y-1.5">
                  <Label>Nivel educacional</Label>
                  <SiteCorpSelect
                    value={formData.education_level_id || undefined}
                    onValueChange={handleEducationLevelChange}
                  >
                    <SelectItem value="__placeholder__">Seleccionar...</SelectItem>
                    {EDUCATION_LEVEL_ORDER.map((name) =>
                      educationLevels.find((level) => level.name === name)
                    )
                      .filter((level): level is { id: string; name: string } => Boolean(level))
                      .map((level) => (
                        <SelectItem key={level.id} value={level.id}>
                          {level.name}
                        </SelectItem>
                      ))}
                  </SiteCorpSelect>
                </div>
                {requiresSpecialty && (
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Especialidad *</Label>
                    <SiteCorpInput
                      type="text"
                      placeholder="Especialidad"
                      value={formData.specialty}
                      onChange={(e) => handleFormChange("specialty", e.target.value)}
                      required
                    />
                  </div>
                )}
              </div>

              <div className="space-y-3 border-t border-border pt-4">
                <div>
                  <p className="text-sm font-medium text-ink">Formación académica adicional</p>
                  <p className="text-xs text-muted-foreground">
                    Marque los estudios de postgrado obtenidos. Puede marcar ambos.
                  </p>
                </div>
                <AcademicDegreeCheckboxes
                  hasMastersDegree={formData.has_masters_degree}
                  hasDoctorateDegree={formData.has_doctorate_degree}
                  onMastersChange={(checked) => handleFormChange("has_masters_degree", checked)}
                  onDoctorateChange={(checked) =>
                    handleFormChange("has_doctorate_degree", checked)
                  }
                  disabled={submitting}
                />
              </div>
            </FormSection>

            {/* Sección 5: Información profesional */}
            <FormSection title="Información profesional">
              <div className="space-y-1.5">
                <Label>Profesión u oficio *</Label>
                <SiteCorpInput
                  type="text"
                  placeholder="Ej.: Chofer profesional, Albañil, Técnico en redes"
                  value={formData.profession_or_trade}
                  onChange={(e) => handleFormChange("profession_or_trade", e.target.value)}
                  required
                />
                <p className="text-xs text-muted-foreground">
                  Dato propio de la persona. No sustituye al cargo ni al puesto que ocupe.
                </p>
              </div>

              <DrivingLicenseSelector
                categories={drivingLicenseCategories}
                value={formData.driving_license_ids}
                onChange={(ids) =>
                  setFormData((prev) => ({ ...prev, driving_license_ids: ids }))
                }
                hint="Seleccione todas las categorías vigentes. Puede dejarlo vacío si no conduce."
              />
            </FormSection>

            {formError && <SiteCorpAlert type="danger">{formError}</SiteCorpAlert>}

            <div className="flex flex-col gap-3 rounded-xl border border-border bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-muted-foreground">
                Tu ficha se registrará directamente en{" "}
                <span className="font-medium text-ink">{portal.entity.name}</span>.
              </p>
              <SiteCorpButton
                type="submit"
                disabled={submitting}
                className="whitespace-nowrap shrink-0"
              >
                <Send className="mr-2 h-4 w-4" />
                {submitting ? "Enviando registro..." : "Enviar registro"}
              </SiteCorpButton>
            </div>
          </form>
        )}
      </main>
    </div>
  )
}

export default PublicCandidateRegistration
