import { supabase } from "@/lib/supabase"

export const ENTITY_LOGO_BUCKET = "entity-logos"
export const ENTITY_LOGO_MAX_BYTES = 5 * 1024 * 1024

const ALLOWED_LOGO_MIME = new Set(["image/png", "image/jpeg", "image/webp"])
const MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
}

const ALLOWED_EXT_REGEX = /\.(png|jpe?g|webp)$/i

function mapLogoError(error: unknown, fallback: string): Error {
  const msg =
    error instanceof Error
      ? error.message || ""
      : error && typeof error === "object" && "message" in error && typeof (error as { message?: unknown }).message === "string"
        ? (error as { message: string }).message
        : ""
  if (msg) {
    if (
      msg.includes("save_entity_logo") ||
      msg.includes("Bucket not found") ||
      msg.includes("logo_storage_path")
    ) {
      return new Error(
        "El almacenamiento de logotipos aún no está habilitado en la base de datos. Ejecuta la migración pendiente en Supabase."
      )
    }
    return error instanceof Error ? error : new Error(msg)
  }
  return new Error(fallback)
}

/** Valida formato y peso del archivo de logotipo antes de subirlo. */
export function validateEntityLogoFile(file: File): string | null {
  if (!file || file.size === 0) {
    return "El archivo seleccionado está vacío."
  }
  if (file.size > ENTITY_LOGO_MAX_BYTES) {
    return "El logotipo no puede superar los 5 MB."
  }
  const hasValidMime = ALLOWED_LOGO_MIME.has(file.type)
  const hasValidExt = ALLOWED_EXT_REGEX.test(file.name)
  if (!hasValidMime || !hasValidExt) {
    return "Formato no admitido. Usa una imagen PNG, JPG o WebP."
  }
  return null
}

/** Resuelve la URL pública del logotipo en el bucket `entity-logos` (solo http/https). */
export function resolveEntityLogoUrl(storagePath: string | null | undefined): string | null {
  const trimmed = (storagePath ?? "").trim()
  if (!trimmed) return null

  const { data } = supabase.storage.from(ENTITY_LOGO_BUCKET).getPublicUrl(trimmed)
  const publicUrl = data?.publicUrl?.trim() || ""
  if (!publicUrl.startsWith("https://") && !publicUrl.startsWith("http://")) {
    return null
  }
  return publicUrl
}

/** Sube un nuevo logotipo institucional, lo asocia a la entidad y limpia el anterior si existía. */
export async function uploadEntityLogoFile(
  entityId: string,
  file: File,
  previousPath?: string | null
): Promise<string> {
  const validationError = validateEntityLogoFile(file)
  if (validationError) {
    throw new Error(validationError)
  }

  const ext = MIME_TO_EXT[file.type] || "png"
  const randomSuffix = Math.random().toString(36).slice(2, 10)
  const newPath = `${entityId}/logo_${Date.now()}_${randomSuffix}.${ext}`

  const { error: uploadError } = await supabase.storage
    .from(ENTITY_LOGO_BUCKET)
    .upload(newPath, file, {
      contentType: file.type,
      cacheControl: "3600",
      upsert: false,
    })

  if (uploadError) {
    throw mapLogoError(uploadError, "No se pudo subir el logotipo a almacenamiento.")
  }

  const { error: rpcError } = await supabase.rpc("save_entity_logo", {
    p_entity_id: entityId,
    p_logo_storage_path: newPath,
  })

  if (rpcError) {
    await supabase.storage.from(ENTITY_LOGO_BUCKET).remove([newPath]).catch(() => undefined)
    throw mapLogoError(rpcError, "No se pudo guardar el logotipo en la entidad.")
  }

  if (previousPath && previousPath !== newPath) {
    await supabase.storage.from(ENTITY_LOGO_BUCKET).remove([previousPath]).catch(() => undefined)
  }

  return newPath
}

/** Elimina la referencia al logotipo de la entidad y borra el archivo previo del bucket. */
export async function removeEntityLogoFile(
  entityId: string,
  previousPath?: string | null
): Promise<void> {
  const { error: rpcError } = await supabase.rpc("save_entity_logo", {
    p_entity_id: entityId,
    p_logo_storage_path: null,
  })

  if (rpcError) {
    throw mapLogoError(rpcError, "No se pudo eliminar el logotipo de la entidad.")
  }

  if (previousPath) {
    await supabase.storage.from(ENTITY_LOGO_BUCKET).remove([previousPath]).catch(() => undefined)
  }
}
