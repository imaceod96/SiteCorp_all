import fs from "fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import { supabase } from "@/lib/supabase"
import { linkMigratedWorker } from "@/modules/people/application/worker-migration.commands"

describe("worker-migration · fecha de inicio al vincular trabajador migrado a plantilla", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("usa la fecha de incorporación (hire_date) del trabajador al vincular cuando no se pasa fecha explícita", async () => {
    const rpcSpy = vi.spyOn(supabase, "rpc").mockResolvedValue({
      data: {
        assignment_id: "asg-1",
        position_id: "pos-1",
        position_name: "Especialista",
        start_date: "2024-03-15",
      },
      error: null,
    } as never)

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "workers") {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({
            data: {
              hire_date: "2024-03-15",
              employment_start_date: "2024-03-15",
            },
            error: null,
          }),
        }
        return chain as never
      }
      throw new Error(`Tabla inesperada: ${table}`)
    })

    await linkMigratedWorker("wrk-1", "pos-1")

    expect(rpcSpy).toHaveBeenCalledWith("link_worker_to_position", {
      p_worker_id: "wrk-1",
      p_position_id: "pos-1",
      p_start_date: "2024-03-15",
    })
  })

  it("usa employment_start_date como respaldo si hire_date es nulo", async () => {
    const rpcSpy = vi.spyOn(supabase, "rpc").mockResolvedValue({
      data: {
        assignment_id: "asg-2",
        position_id: "pos-2",
        position_name: "Operario",
        start_date: "2023-07-01",
      },
      error: null,
    } as never)

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "workers") {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({
            data: {
              hire_date: null,
              employment_start_date: "2023-07-01",
            },
            error: null,
          }),
        }
        return chain as never
      }
      throw new Error(`Tabla inesperada: ${table}`)
    })

    await linkMigratedWorker("wrk-2", "pos-2")

    expect(rpcSpy).toHaveBeenCalledWith("link_worker_to_position", {
      p_worker_id: "wrk-2",
      p_position_id: "pos-2",
      p_start_date: "2023-07-01",
    })
  })

  it("sincroniza la migración 20261130000010_fix_migrated_worker_link_start_date.sql entre supabase y src/db", () => {
    const supaSql = fs.readFileSync(
      "supabase/migrations/20261130000010_fix_migrated_worker_link_start_date.sql",
      "utf8"
    )
    const mirrorSql = fs.readFileSync(
      "src/db/migrations/20261130000010_fix_migrated_worker_link_start_date.sql",
      "utf8"
    )
    expect(supaSql).toBe(mirrorSql)
    expect(supaSql).toContain("CREATE OR REPLACE FUNCTION public.link_worker_to_position")
    expect(supaSql).toContain("v_incorporation_date")
    expect(supaSql).toContain("UPDATE public.worker_position_assignments a")
  })
})
