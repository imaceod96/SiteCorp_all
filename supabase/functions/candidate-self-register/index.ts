import { serve } from "https://deno.land/std@0.190.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  })

const IDENTIFICATION_LENGTH = 11
const SPECIALTY_EDUCATION_LEVELS = new Set(["Obrero Calificado", "Técnico Medio", "Superior"])

interface PublicRegistrationPayload {
  first_name?: string
  first_surname?: string
  second_surname?: string
  identification?: string
  birth_date?: string
  gender_id?: string
  marital_status_id?: string
  skin_color_id?: string
  area_id?: string | null
  education_level_id?: string
  specialty?: string
  phone?: string
  email?: string
  address?: string
  municipality?: string
  province?: string
  profession_or_trade?: string
  political_affiliation?: string
  has_masters_degree?: boolean
  has_doctorate_degree?: boolean
  is_retired_or_rehired?: string
  driving_license_ids?: string[]
  honeypot?: string
}

function isValidTokenFormat(token: string): boolean {
  return /^[a-zA-Z0-9_-]{32,128}$/.test(token)
}

function ciToBirthDateIso(ci: string): string | null {
  if (!/^\d{11}$/.test(ci)) return null
  const yy = Number(ci.slice(0, 2))
  const mm = Number(ci.slice(2, 4))
  const dd = Number(ci.slice(4, 6))
  const centuryCode = Number(ci.charAt(6))

  let century = 1900
  if (centuryCode === 9) century = 1800
  else if (centuryCode >= 0 && centuryCode <= 5) century = 1900
  else if (centuryCode >= 6 && centuryCode <= 8) century = 2000

  const year = century + yy
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null
  const probe = new Date(Date.UTC(year, mm - 1, dd))
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== mm - 1 ||
    probe.getUTCDate() !== dd
  ) {
    return null
  }
  return `${year}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`
}

function convertDisplayDateToISO(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed)
  if (match) {
    const day = Number(match[1])
    const month = Number(match[2])
    const year = Number(match[3])
    const probe = new Date(Date.UTC(year, month - 1, day))
    if (
      probe.getUTCFullYear() === year &&
      probe.getUTCMonth() === month - 1 &&
      probe.getUTCDate() === day
    ) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    }
    return null
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  return null
}

function validateIdentificationWithBirthDate(ciRaw: string, birthDateDisplay: string): string | null {
  const ci = ciRaw.trim()
  if (!/^\d{11}$/.test(ci)) {
    return `La identificación debe tener exactamente ${IDENTIFICATION_LENGTH} dígitos numéricos`
  }
  const derivedIso = ciToBirthDateIso(ci)
  if (!derivedIso) {
    return "Los primeros 6 dígitos del carnet de identidad no forman una fecha válida"
  }
  const birthIso = convertDisplayDateToISO(birthDateDisplay)
  if (!birthIso) {
    return "El formato de la fecha de nacimiento no es válido (dd/mm/aaaa)"
  }
  if (derivedIso !== birthIso) {
    return "La fecha de nacimiento no coincide con los primeros 6 dígitos del carnet de identidad"
  }
  return null
}

async function resolveActiveEntityByToken(
  adminClient: ReturnType<typeof createClient>,
  token: string
): Promise<
  | {
      ok: true
      entity: {
        id: string
        name: string
        logo_storage_path: string | null
        clientColumn: "company_client_id" | "tenant_id"
        clientId: string | null
      }
    }
  | { ok: false; status: number; error: string; code: "INVALID_TOKEN" | "PAUSED" | "INACTIVE_ENTITY" }
> {
  const { data: link, error: linkError } = await adminClient
    .from("entity_self_registration_links")
    .select("id, organization_entity_id, is_active")
    .eq("token", token)
    .maybeSingle()

  if (linkError) {
    console.error("[candidate-self-register] error leyendo enlace", linkError)
    throw new Error("No se pudo verificar el enlace de registro.")
  }

  if (!link) {
    return {
      ok: false,
      status: 404,
      code: "INVALID_TOKEN",
      error: "El enlace de registro no existe o fue reemplazado por la entidad.",
    }
  }

  if (!link.is_active) {
    return {
      ok: false,
      status: 403,
      code: "PAUSED",
      error: "La convocatoria de registro para esta entidad está pausada actualmente.",
    }
  }

  const { data: entityRow, error: entityError } = await adminClient
    .from("organization_entities")
    .select("*")
    .eq("id", link.organization_entity_id)
    .maybeSingle()

  if (entityError || !entityRow) {
    console.error("[candidate-self-register] error leyendo entidad", entityError)
    return {
      ok: false,
      status: 404,
      code: "INACTIVE_ENTITY",
      error: "La entidad asociada a este enlace no se encuentra disponible.",
    }
  }

  if (entityRow.is_active === false || (entityRow.is_sitecorp_account === true && entityRow.account_is_active === false)) {
    return {
      ok: false,
      status: 403,
      code: "INACTIVE_ENTITY",
      error: "La entidad asociada a este enlace no se encuentra activa actualmente.",
    }
  }

  const hasCompanyClientCol = Object.prototype.hasOwnProperty.call(entityRow, "company_client_id")
  const clientColumn: "company_client_id" | "tenant_id" = hasCompanyClientCol
    ? "company_client_id"
    : "tenant_id"
  const clientId = (hasCompanyClientCol ? entityRow.company_client_id : entityRow.tenant_id) ?? null

  return {
    ok: true,
    entity: {
      id: entityRow.id as string,
      name: (entityRow.name as string) || "Entidad",
      logo_storage_path: (entityRow.logo_storage_path as string | null) ?? null,
      clientColumn,
      clientId,
    },
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders })
  }

  const adminClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  )

  try {
    if (req.method === "GET") {
      const url = new URL(req.url)
      const token = (url.searchParams.get("token") ?? "").trim()
      if (!isValidTokenFormat(token)) {
        return json({ error: "El enlace de registro no es válido.", code: "INVALID_TOKEN" }, 404)
      }

      const resolved = await resolveActiveEntityByToken(adminClient, token)
      if (!resolved.ok) {
        return json({ error: resolved.error, code: resolved.code }, resolved.status)
      }

      const { entity } = resolved

      let logoUrl: string | null = null
      if (entity.logo_storage_path) {
        const { data: pubData } = adminClient.storage
          .from("entity-logos")
          .getPublicUrl(entity.logo_storage_path)
        logoUrl = pubData?.publicUrl || null
      }

      const [gendersRes, maritalRes, eduRes, skinRes, licenseRes, areasRes] = await Promise.all([
        adminClient.from("genders").select("id, name").order("name"),
        adminClient.from("marital_statuses").select("id, name").order("name"),
        adminClient.from("education_levels").select("id, name").order("name"),
        adminClient.from("skin_colors").select("id, name").order("name"),
        adminClient
          .from("driving_license_categories")
          .select("id, name, display_order")
          .order("display_order", { ascending: true }),
        adminClient
          .from("organization_areas")
          .select("id, name")
          .eq("organization_entity_id", entity.id)
          .eq("is_active", true)
          .order("name"),
      ])

      return json({
        entity: {
          name: entity.name,
          logo_url: logoUrl,
        },
        catalogs: {
          genders: gendersRes.data ?? [],
          maritalStatuses: maritalRes.data ?? [],
          educationLevels: eduRes.data ?? [],
          skinColors: skinRes.data ?? [],
          licenseCategories: (licenseRes.data ?? []).map((r: { id: string; name: string }) => ({
            id: r.id,
            name: r.name,
          })),
          areas: areasRes.data ?? [],
        },
      })
    }

    if (req.method === "POST") {
      const contentType = (req.headers.get("content-type") ?? "").toLowerCase()
      let token = ""
      let payload: PublicRegistrationPayload = {}

      if (contentType.includes("multipart/form-data")) {
        const form = await req.formData()
        token = String(form.get("token") ?? "").trim()
        const rawPayload = String(form.get("payload") ?? "{}")
        payload = JSON.parse(rawPayload) as PublicRegistrationPayload
      } else {
        const body = (await req.json()) as { token?: string; payload?: PublicRegistrationPayload }
        token = String(body.token ?? "").trim()
        payload = body.payload ?? {}
      }

      if (payload.honeypot && payload.honeypot.trim().length > 0) {
        return json({ error: "Solicitud no válida." }, 400)
      }

      if (!isValidTokenFormat(token)) {
        return json({ error: "El enlace de registro no es válido.", code: "INVALID_TOKEN" }, 404)
      }

      const resolved = await resolveActiveEntityByToken(adminClient, token)
      if (!resolved.ok) {
        return json({ error: resolved.error, code: resolved.code }, resolved.status)
      }

      const { entity } = resolved

      const firstName = (payload.first_name ?? "").trim()
      const firstSurname = (payload.first_surname ?? "").trim()
      const secondSurname = (payload.second_surname ?? "").trim()
      const identification = (payload.identification ?? "").trim()
      const birthDate = (payload.birth_date ?? "").trim()
      const address = (payload.address ?? "").trim()
      const province = (payload.province ?? "").trim()
      const municipality = (payload.municipality ?? "").trim()
      const professionOrTrade = (payload.profession_or_trade ?? "").trim()
      const email = (payload.email ?? "").trim()
      const phone = (payload.phone ?? "").trim()
      const specialty = (payload.specialty ?? "").trim()
      const genderId = (payload.gender_id ?? "").trim() || null
      const maritalStatusId = (payload.marital_status_id ?? "").trim() || null
      const skinColorId = (payload.skin_color_id ?? "").trim() || null
      const educationLevelId = (payload.education_level_id ?? "").trim() || null
      const politicalAffiliation = (payload.political_affiliation ?? "").trim() || null
      const areaId = (payload.area_id ?? "").trim() || null

      if (!firstName) return json({ error: "El nombre es obligatorio" }, 400)
      if (!firstSurname) return json({ error: "El primer apellido es obligatorio" }, 400)
      if (!identification) return json({ error: "La identificación es obligatoria" }, 400)

      const ciError = validateIdentificationWithBirthDate(identification, birthDate)
      if (ciError) return json({ error: ciError }, 400)

      if (!address) return json({ error: "La dirección particular es obligatoria" }, 400)
      if (!province) return json({ error: "La provincia es obligatoria" }, 400)
      if (!municipality) return json({ error: "El municipio es obligatorio" }, 400)
      if (!professionOrTrade) return json({ error: "La profesión u oficio es obligatorio" }, 400)

      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return json({ error: "El formato del email no es válido" }, 400)
      }

      const birthIso = convertDisplayDateToISO(birthDate)
      if (!birthIso) {
        return json({ error: "El formato de la fecha de nacimiento no es válido (dd/mm/aaaa)" }, 400)
      }

      // Verificar especialidad según nivel educacional en servidor
      let resolvedSpecialty: string | null = null
      if (educationLevelId) {
        const { data: eduRow } = await adminClient
          .from("education_levels")
          .select("name")
          .eq("id", educationLevelId)
          .maybeSingle()
        const eduName = (eduRow as { name?: string } | null)?.name ?? ""
        if (SPECIALTY_EDUCATION_LEVELS.has(eduName)) {
          if (!specialty) {
            return json({ error: "La especialidad es obligatoria para el nivel educacional seleccionado" }, 400)
          }
          resolvedSpecialty = specialty
        }
      }

      // Verificaciones y medidas disciplinarias se registran exclusivamente en el formulario interno

      // Validar que area_id pertenezca exclusivamente a la entidad destino
      let validAreaId: string | null = null
      if (areaId) {
        const { data: areaRow } = await adminClient
          .from("organization_areas")
          .select("id")
          .eq("id", areaId)
          .eq("organization_entity_id", entity.id)
          .eq("is_active", true)
          .maybeSingle()
        if (areaRow?.id) {
          validAreaId = areaRow.id as string
        }
      }

      // Validar unicidad de identidad en la entidad y cliente
      const [entityCandDup, entityWorkerDup, idStatusRes] = await Promise.all([
        adminClient
          .from("candidates")
          .select("id")
          .eq("organization_entity_id", entity.id)
          .eq("identification", identification)
          .limit(1)
          .maybeSingle(),
        adminClient
          .from("workers")
          .select("id, employment_status")
          .eq("organization_entity_id", entity.id)
          .eq("identification", identification)
          .limit(1)
          .maybeSingle(),
        adminClient.rpc("person_identification_status", {
          p_entity_id: entity.id,
          p_identification: identification,
        }),
      ])

      if (entityWorkerDup.data) {
        const status = (entityWorkerDup.data as { employment_status?: string }).employment_status
        return json(
          {
            error:
              status === "active"
                ? "Ya existe un trabajador registrado con este carnet de identidad en esta entidad."
                : "Esta persona ya cuenta con un expediente laboral previo en esta entidad.",
          },
          409
        )
      }

      if (entityCandDup.data) {
        return json(
          {
            error: "Ya existe un candidato registrado con este carnet de identidad en esta entidad.",
          },
          409
        )
      }

      if (!idStatusRes.error && idStatusRes.data) {
        const statusData = idStatusRes.data as {
          worker_id?: string | null
          worker_status?: string | null
          candidate_count?: number | null
        }
        if (statusData.worker_id) {
          return json(
            {
              error:
                statusData.worker_status === "active"
                  ? "Esta persona ya está registrada como trabajador en esta organización."
                  : "Esta persona ya existe y figura en Reingresos dentro de esta organización.",
            },
            409
          )
        }
        if ((statusData.candidate_count ?? 0) > 0) {
          return json(
            {
              error: "Ya existe un candidato registrado con este número de identificación en esta organización.",
            },
            409
          )
        }
      }

      // Inserción aislada en la entidad X
      const insertPayload: Record<string, unknown> = {
        [entity.clientColumn]: entity.clientId,
        organization_entity_id: entity.id,
        first_name: firstName,
        first_surname: firstSurname,
        second_surname: secondSurname || null,
        identification,
        birth_date: birthIso,
        gender_id: genderId,
        marital_status_id: maritalStatusId,
        phone: phone || null,
        email: email || null,
        address,
        municipality,
        province,
        education_level_id: educationLevelId,
        specialty: resolvedSpecialty,
        has_masters_degree: Boolean(payload.has_masters_degree),
        has_doctorate_degree: Boolean(payload.has_doctorate_degree),
        profession_or_trade: professionOrTrade,
        skin_color_id: skinColorId,
        political_affiliation: politicalAffiliation,
        is_retired_or_rehired: payload.is_retired_or_rehired === "yes",
        has_disciplinary_measures: false,
        status: "active",
      }

      const { data: insertedCand, error: insertError } = await adminClient
        .from("candidates")
        .insert(insertPayload)
        .select("id")
        .single()

      if (insertError || !insertedCand) {
        console.error("[candidate-self-register] insert failed", insertError)
        const pgCode = (insertError as { code?: string } | null)?.code
        if (pgCode === "23505") {
          return json(
            { error: "Ya existe una persona registrada con este carnet de identidad en esta entidad." },
            409
          )
        }
        return json({ error: "No se pudo completar el registro. Inténtalo de nuevo." }, 500)
      }

      const candidateId = (insertedCand as { id: string }).id

      // Metadatos de Bolsa Global: estrictamente SOLO entity.id (sin entidades superiores)
      const poolMetaPayload: Record<string, unknown> = {
        candidate_id: candidateId,
        organization_entity_id: entity.id,
        area_id: validAreaId,
        entity_ids: [entity.id],
        updated_at: new Date().toISOString(),
      }
      if (entity.clientId) {
        poolMetaPayload.company_client_id = entity.clientId
      }

      const { error: poolMetaError } = await adminClient
        .from("candidate_pool_metadata")
        .upsert(poolMetaPayload, { onConflict: "candidate_id" })

      if (poolMetaError) {
        console.warn("[candidate-self-register] pool metadata upsert warning", poolMetaError)
      }

      // Licencias de conducción (validadas contra el catálogo global)
      const requestedLicenses = Array.isArray(payload.driving_license_ids)
        ? Array.from(new Set(payload.driving_license_ids.map((id) => String(id).trim()).filter(Boolean)))
        : []

      if (requestedLicenses.length > 0) {
        const { data: validCats } = await adminClient
          .from("driving_license_categories")
          .select("id")
          .in("id", requestedLicenses)
        const validIds = ((validCats as { id: string }[] | null) ?? []).map((c) => c.id)
        if (validIds.length > 0) {
          await adminClient.from("candidate_driving_license_categories").insert(
            validIds.map((catId) => ({
              candidate_id: candidateId,
              driving_license_category_id: catId,
            }))
          )
        }
      }

      return json(
        {
          success: true,
          candidate_id: candidateId,
          entity_name: entity.name,
        },
        201
      )
    }

    return json({ error: "Método no permitido" }, 405)
  } catch (err) {
    console.error("[candidate-self-register] unexpected error", err)
    return json({ error: "Error inesperado al procesar el autoregistro." }, 500)
  }
})
