import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

const rpcMock = vi.fn()

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
  },
}))

describe("deleteOrganizationEntity", () => {
  beforeEach(() => {
    rpcMock.mockReset()
  })

  it("invoca la RPC transaccional delete_organization_entity con el ID de la entidad", async () => {
    rpcMock.mockResolvedValue({
      data: { status: "DELETED", entity_id: "entity-1" },
      error: null,
    })

    const { deleteOrganizationEntity } = await import(
      "../application/organization-entities.commands"
    )

    await deleteOrganizationEntity("entity-1")

    expect(rpcMock).toHaveBeenCalledTimes(1)
    expect(rpcMock).toHaveBeenCalledWith("delete_organization_entity", {
      p_entity_id: "entity-1",
    })
  })

  it("propaga el error devuelto por el backend para mostrarlo en la confirmación", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: new Error("No tienes permiso para eliminar entidades organizativas"),
    })

    const { deleteOrganizationEntity } = await import(
      "../application/organization-entities.commands"
    )

    await expect(deleteOrganizationEntity("entity-2")).rejects.toThrow(
      "No tienes permiso para eliminar entidades organizativas"
    )
  })
})

describe("migración SQL delete_organization_entity y manejo de errores en UI", () => {
  it("mantiene paridad entre supabase/migrations y src/db/migrations", () => {
    const supabaseSql = readFileSync(
      resolve(
        process.cwd(),
        "supabase/migrations/20261201000001_delete_organization_entity_rpc.sql"
      ),
      "utf8"
    )
    const dbSql = readFileSync(
      resolve(
        process.cwd(),
        "src/db/migrations/20261201000001_delete_organization_entity_rpc.sql"
      ),
      "utf8"
    )

    expect(supabaseSql).toBe(dbSql)
    expect(supabaseSql).toContain("CREATE OR REPLACE FUNCTION public.delete_organization_entity")
    expect(supabaseSql).toContain("SECURITY DEFINER")
    expect(supabaseSql).toContain("public.has_platform_permission('organizations.delete')")
    expect(supabaseSql).toContain("public.is_deleting_organization_entity")
    expect(supabaseSql).toContain("DELETE FROM public.candidates")
    expect(supabaseSql).toContain("DELETE FROM public.organization_jobs")
    expect(supabaseSql).toContain("DELETE FROM public.organization_entities")
    expect(supabaseSql).toContain("REVOKE ALL ON FUNCTION public.delete_organization_entity(uuid) FROM PUBLIC, anon;")
    expect(supabaseSql).toContain("GRANT EXECUTE ON FUNCTION public.delete_organization_entity(uuid) TO authenticated, service_role;")
  })

  it("muestra errores de eliminación dentro del diálogo en Clientes, Organización y Detalle", () => {
    const files = [
      "src/modules/access-control/presentation/pages/Organizations.tsx",
      "src/modules/organization-structure/presentation/pages/Organization.tsx",
      "src/modules/organization-structure/presentation/pages/OrganizationDetail.tsx",
    ]

    for (const file of files) {
      const source = readFileSync(resolve(process.cwd(), file), "utf8")
      expect(source).toContain("deleteEntityError")
      expect(source).toContain("clearCurrentEntity")
      expect(source).toContain('title="No se pudo eliminar la entidad"')
    }
  })
})
