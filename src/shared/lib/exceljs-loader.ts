import type { Workbook } from "exceljs"

/**
 * Cargador unificado de ExcelJS y descarga de archivos Blob para navegadores
 * (incluyendo Mozilla Firefox).
 *
 * 1. En navegador carga el bundle UMD oficial desde `/vendor/exceljs.min.js`
 *    como script clásico (evitando la re-empaquetación ESM de Vite/Rolldown y
 *    los errores de chunks diferidos en despliegues SPA tras actualizaciones).
 *    Si la carga del script falla, intenta una vez el import dinámico como
 *    respaldo antes de reportar error.
 * 2. En descarga de archivos difiere `URL.revokeObjectURL` con `setTimeout`
 *    (10 s), ya que Firefox inicia la lectura del `blob:` de forma asíncrona
 *    después de `link.click()` y revocarlo síncronamente cancela la descarga.
 */

export type ExcelJSModule = {
  Workbook: typeof Workbook
  default?: { Workbook: typeof Workbook }
}

const EXCELJS_BUNDLE_URL = "/vendor/exceljs.min.js"
const EXCELJS_LOAD_ERROR =
  "No se pudo cargar el generador de Excel de SiteCorp. Recargue la página e intente de nuevo."
const BLOB_REVOKE_DELAY_MS = 10_000

const globalScope = globalThis as typeof globalThis & { ExcelJS?: ExcelJSModule }

let excelJsBundlePromise: Promise<ExcelJSModule> | null = null

async function importExcelJSEsm(): Promise<ExcelJSModule> {
  const mod = (await import("exceljs")) as unknown as ExcelJSModule
  return mod?.default ?? mod
}

export async function loadExcelJS(): Promise<ExcelJSModule> {
  if (globalScope.ExcelJS) return globalScope.ExcelJS
  if (typeof document === "undefined") {
    return importExcelJSEsm()
  }

  if (!excelJsBundlePromise) {
    excelJsBundlePromise = new Promise<ExcelJSModule>((resolve, reject) => {
      const script = document.createElement("script")
      script.src = EXCELJS_BUNDLE_URL
      script.async = true
      script.onload = () => {
        if (globalScope.ExcelJS) {
          resolve(globalScope.ExcelJS)
          return
        }
        excelJsBundlePromise = null
        importExcelJSEsm()
          .then(resolve)
          .catch(() => reject(new Error(EXCELJS_LOAD_ERROR)))
      }
      script.onerror = () => {
        excelJsBundlePromise = null
        importExcelJSEsm()
          .then(resolve)
          .catch(() => reject(new Error(EXCELJS_LOAD_ERROR)))
      }
      document.head.appendChild(script)
    })
  }

  return excelJsBundlePromise
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  link.hidden = true
  link.rel = "noopener"
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, BLOB_REVOKE_DELAY_MS)
}
