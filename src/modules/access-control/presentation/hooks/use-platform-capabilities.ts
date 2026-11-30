import * as React from "react"
import { useAuth } from "@/contexts/AuthContext"
import {
  ALL_PLATFORM_PERMISSION_CODES,
  resolvePlatformCapabilities,
  type PlatformCapabilities,
  type PlatformPermissionCode,
} from "../../domain/platform-access.rules"

const EMPTY_SET: ReadonlySet<string> = new Set()

/**
 * Carga y resuelve las capacidades de plataforma de la sesión actual consultando
 * `hasPlatformPermission` para el conjunto de permisos solicitado (o todos por defecto).
 */
export function usePlatformCapabilities(
  codes: readonly PlatformPermissionCode[] = ALL_PLATFORM_PERMISSION_CODES
): { capabilities: PlatformCapabilities; loading: boolean } {
  const { isPlatformSuperAdmin, hasPlatformPermission } = useAuth()
  const codesKey = codes.join(",")

  const [grantedCodes, setGrantedCodes] = React.useState<ReadonlySet<string>>(EMPTY_SET)
  const [loading, setLoading] = React.useState(!isPlatformSuperAdmin)

  React.useEffect(() => {
    if (isPlatformSuperAdmin) {
      setGrantedCodes(EMPTY_SET)
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)

    const requestedCodes = codesKey
      ? (codesKey.split(",") as PlatformPermissionCode[])
      : ALL_PLATFORM_PERMISSION_CODES

    void Promise.all(
      requestedCodes.map(async (code) => ({
        code,
        allowed: await hasPlatformPermission(code),
      }))
    )
      .then((results) => {
        if (cancelled) return
        const granted = new Set<string>()
        for (const item of results) {
          if (item.allowed) granted.add(item.code)
        }
        setGrantedCodes(granted)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [isPlatformSuperAdmin, hasPlatformPermission, codesKey])

  const capabilities = React.useMemo(
    () => resolvePlatformCapabilities(isPlatformSuperAdmin, grantedCodes),
    [isPlatformSuperAdmin, grantedCodes]
  )

  return { capabilities, loading }
}
