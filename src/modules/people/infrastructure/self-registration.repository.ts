import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from "@/lib/supabase"
import type {
  CandidateRegistrationInput,
  CatalogOption,
  CatalogRow,
} from "../domain/entities"

export interface EntitySelfRegistrationLink {
  id: string
  organization_entity_id: string
  token: string
  is_active: boolean
  regenerated_at: string | null
  created_at: string
  updated_at: string
}

export type PublicSelfRegistrationErrorCode =
  | "INVALID_TOKEN"
  | "PAUSED"
  | "INACTIVE_ENTITY"

export class PublicSelfRegistrationError extends Error {
  readonly code?: PublicSelfRegistrationErrorCode
  readonly status?: number

  constructor(
    message: string,
    code?: PublicSelfRegistrationErrorCode,
    status?: number
  ) {
    super(message)
    this.name = "PublicSelfRegistrationError"
    this.code = code
    this.status = status
  }
}

export interface PublicSelfRegistrationPortalData {
  entity: {
    name: string
    logo_url: string | null
  }
  catalogs: {
    genders: CatalogRow[]
    maritalStatuses: CatalogRow[]
    educationLevels: CatalogRow[]
    skinColors: CatalogOption[]
    licenseCategories: CatalogOption[]
    areas: { id: string; name: string }[]
  }
}

export interface PublicSelfRegistrationSubmitResult {
  success: true
  candidate_id: string
  entity_name: string
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || ""
  if (error && typeof error === "object" && "message" in error) {
    const msg = (error as { message?: unknown }).message
    return typeof msg === "string" ? msg : ""
  }
  return ""
}

function mapRpcError(error: unknown, fallback: string): Error {
  const msg = extractErrorMessage(error)
  if (msg) {
    if (
      msg.includes("entity_self_registration_links") ||
      msg.includes("get_or_create_entity_self_registration_link") ||
      msg.includes("set_entity_self_registration_active") ||
      msg.includes("regenerate_entity_self_registration_token")
    ) {
      return new Error(
        "El servicio de enlaces de autoregistro aún no está habilitado en la base de datos. Ejecuta la migración pendiente en Supabase."
      )
    }
    return error instanceof Error ? error : new Error(msg)
  }
  return new Error(fallback)
}

function normalizeLinkRow(data: unknown): EntitySelfRegistrationLink {
  const row = Array.isArray(data) ? data[0] : data
  if (!row || typeof row !== "object") {
    throw new Error("No se recibió la configuración del enlace de autoregistro.")
  }
  return row as EntitySelfRegistrationLink
}

/**
 * Construye el enlace público completo nativo de la aplicación (/registro/:token).
 * Si se configura VITE_PUBLIC_APP_URL en el entorno, usa ese dominio; de lo contrario
 * toma automáticamente el dominio actual de la aplicación (window.location.origin).
 */
export function buildSelfRegistrationPublicUrl(token: string, origin?: string): string {
  const configuredOrigin =
    typeof import.meta !== "undefined" && typeof import.meta.env?.VITE_PUBLIC_APP_URL === "string"
      ? import.meta.env.VITE_PUBLIC_APP_URL.trim()
      : ""

  const validConfigured =
    configuredOrigin.startsWith("https://") || configuredOrigin.startsWith("http://")
      ? configuredOrigin.replace(/\/+$/, "")
      : ""

  const baseOrigin =
    origin ??
    (validConfigured ||
      (typeof window !== "undefined" ? window.location.origin : ""))

  return `${baseOrigin.replace(/\/+$/, "")}/registro/${encodeURIComponent(token)}`
}

const entityLinkCache = new Map<string, EntitySelfRegistrationLink>()

/** Devuelve el enlace ya cargado en memoria para la entidad, si existe. */
export function getCachedEntitySelfRegistrationLink(
  entityId: string
): EntitySelfRegistrationLink | null {
  return entityLinkCache.get(entityId) ?? null
}

/** Obtiene o genera el enlace permanente reutilizable de la entidad. */
export async function getOrCreateEntitySelfRegistrationLink(
  entityId: string
): Promise<EntitySelfRegistrationLink> {
  const { data, error } = await supabase.rpc(
    "get_or_create_entity_self_registration_link",
    { p_entity_id: entityId }
  )
  if (error) {
    throw mapRpcError(error, "No se pudo obtener el enlace de autoregistro.")
  }
  const normalized = normalizeLinkRow(data)
  entityLinkCache.set(entityId, normalized)
  return normalized
}

/** Precarga silenciosamente el enlace de la entidad para abrir el diálogo al instante. */
export function prefetchEntitySelfRegistrationLink(entityId: string): void {
  if (!entityId || entityLinkCache.has(entityId)) return
  void getOrCreateEntitySelfRegistrationLink(entityId).catch(() => undefined)
}

/** Activa o pausa la recepción de postulaciones para la entidad sin cambiar su token. */
export async function setEntitySelfRegistrationActive(
  entityId: string,
  isActive: boolean
): Promise<EntitySelfRegistrationLink> {
  const { data, error } = await supabase.rpc(
    "set_entity_self_registration_active",
    {
      p_entity_id: entityId,
      p_is_active: isActive,
    }
  )
  if (error) {
    throw mapRpcError(error, "No se pudo actualizar el estado del enlace de autoregistro.")
  }
  const normalized = normalizeLinkRow(data)
  entityLinkCache.set(entityId, normalized)
  return normalized
}

/** Genera un nuevo token criptográfico e invalida de inmediato el enlace y QR anteriores. */
export async function regenerateEntitySelfRegistrationToken(
  entityId: string
): Promise<EntitySelfRegistrationLink> {
  const { data, error } = await supabase.rpc(
    "regenerate_entity_self_registration_token",
    { p_entity_id: entityId }
  )
  if (error) {
    throw mapRpcError(error, "No se pudo regenerar el enlace de autoregistro.")
  }
  const normalized = normalizeLinkRow(data)
  entityLinkCache.set(entityId, normalized)
  return normalized
}

function edgeFunctionUrl(): string {
  return `${SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/candidate-self-register`
}

/** Carga pública ultrarrápida (sin sesión) del encabezado de marca de la entidad y catálogos del formulario. */
export async function fetchPublicSelfRegistrationPortal(
  token: string
): Promise<PublicSelfRegistrationPortalData> {
  const cleanToken = token.trim()

  const { data: rpcData, error: rpcError } = await supabase.rpc(
    "get_public_self_registration_portal",
    { p_token: cleanToken }
  )

  if (!rpcError && rpcData && typeof rpcData === "object") {
    const payload = rpcData as {
      ok?: boolean
      code?: PublicSelfRegistrationErrorCode
      error?: string
      entity?: { name?: string; logo_storage_path?: string | null }
      catalogs?: PublicSelfRegistrationPortalData["catalogs"]
    }

    if (!payload.ok) {
      throw new PublicSelfRegistrationError(
        payload.error || "El enlace de registro no se encuentra disponible.",
        payload.code,
        payload.code === "PAUSED" || payload.code === "INACTIVE_ENTITY" ? 403 : 404
      )
    }

    const storagePath = (payload.entity?.logo_storage_path ?? "").trim()
    const logoUrl = storagePath
      ? supabase.storage.from("entity-logos").getPublicUrl(storagePath).data?.publicUrl || null
      : null

    return {
      entity: {
        name: payload.entity?.name || "Entidad",
        logo_url: logoUrl,
      },
      catalogs: payload.catalogs ?? {
        genders: [],
        maritalStatuses: [],
        educationLevels: [],
        skinColors: [],
        licenseCategories: [],
        areas: [],
      },
    }
  }

  let response: Response
  try {
    response = await fetch(
      `${edgeFunctionUrl()}?token=${encodeURIComponent(cleanToken)}`,
      {
        method: "GET",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      }
    )
  } catch {
    throw new PublicSelfRegistrationError(
      "No se pudo conectar con el servicio de autoregistro. Comprueba tu conexión e inténtalo de nuevo."
    )
  }

  let body: Record<string, unknown> = {}
  try {
    body = (await response.json()) as Record<string, unknown>
  } catch {
    body = {}
  }

  if (!response.ok) {
    const code = body.code as PublicSelfRegistrationErrorCode | undefined
    const msg =
      typeof body.error === "string" && body.error.trim()
        ? body.error
        : "El enlace de registro no se encuentra disponible."
    throw new PublicSelfRegistrationError(msg, code, response.status)
  }

  return body as unknown as PublicSelfRegistrationPortalData
}

/** Envío público (sin sesión) de la ficha de candidato hacia la entidad dueña del token. */
export async function submitPublicSelfRegistration(
  token: string,
  registration: CandidateRegistrationInput,
  honeypot = ""
): Promise<PublicSelfRegistrationSubmitResult> {
  const payload = {
    first_name: registration.first_name,
    first_surname: registration.first_surname,
    second_surname: registration.second_surname,
    identification: registration.identification,
    birth_date: registration.birth_date,
    gender_id: registration.gender_id,
    marital_status_id: registration.marital_status_id,
    skin_color_id: registration.skin_color_id,
    area_id: registration.area_id,
    education_level_id: registration.education_level_id,
    specialty: registration.specialty,
    phone: registration.phone,
    email: registration.email,
    address: registration.address,
    municipality: registration.municipality,
    province: registration.province,
    profession_or_trade: registration.profession_or_trade,
    political_affiliation: registration.political_affiliation,
    has_masters_degree: registration.has_masters_degree,
    has_doctorate_degree: registration.has_doctorate_degree,
    is_retired_or_rehired: registration.is_retired_or_rehired,
    has_disciplinary_measures: false,
    driving_license_ids: registration.driving_license_ids,
    has_pre_employment_check: false,
    has_criminal_record_check: false,
    honeypot,
  }

  let response: Response
  try {
    response = await fetch(edgeFunctionUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({ token: token.trim(), payload }),
    })
  } catch {
    throw new PublicSelfRegistrationError(
      "No se pudo enviar el registro por un problema de conexión. Inténtalo nuevamente."
    )
  }

  let body: Record<string, unknown> = {}
  try {
    body = (await response.json()) as Record<string, unknown>
  } catch {
    body = {}
  }

  if (!response.ok) {
    const code = body.code as PublicSelfRegistrationErrorCode | undefined
    const msg =
      typeof body.error === "string" && body.error.trim()
        ? body.error
        : "No se pudo completar el registro."
    throw new PublicSelfRegistrationError(msg, code, response.status)
  }

  return body as unknown as PublicSelfRegistrationSubmitResult
}
