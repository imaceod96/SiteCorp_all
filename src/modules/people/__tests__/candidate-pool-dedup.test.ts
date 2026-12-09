import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { deduplicateEntityCandidatesByCi } from "../domain/rules"

const read = (relPath: string) => readFileSync(resolve(process.cwd(), relPath), "utf8")

describe("Prevención de duplicados de candidatos por Carnet de Identidad dentro de una entidad", () => {
  it("deduplicateEntityCandidatesByCi colapsa duplicados con el mismo CI priorizando la fila nativa de la entidad", () => {
    const entityA = "11111111-1111-4111-8111-111111111111"
    const entityB = "22222222-2222-4222-8222-222222222222"

    const result = deduplicateEntityCandidatesByCi(
      [
        {
          id: "cand-other-entity",
          identification: "65071402724",
          organization_entity_id: entityB,
          updated_at: "2026-12-09T12:00:00Z",
        },
        {
          id: "cand-native-entity",
          identification: " 65071402724 ",
          organization_entity_id: entityA,
          updated_at: "2026-12-01T12:00:00Z",
        },
        {
          id: "cand-distinct",
          identification: "92103160006",
          organization_entity_id: entityA,
          updated_at: "2026-12-02T12:00:00Z",
        },
      ],
      entityA
    )

    expect(result).toHaveLength(2)
    expect(result.map((r) => r.id)).toEqual(["cand-native-entity", "cand-distinct"])
  })

  it("prioriza una fila vinculada a trabajador y luego la más reciente ante igual entidad", () => {
    const entityA = "11111111-1111-4111-8111-111111111111"

    const linkedWins = deduplicateEntityCandidatesByCi(
      [
        {
          id: "cand-unlinked-newer",
          identification: "95031512345",
          organization_entity_id: entityA,
          worker: null,
          updated_at: "2026-12-09T18:00:00Z",
        },
        {
          id: "cand-linked-older",
          identification: "95031512345",
          organization_entity_id: entityA,
          worker: { id: "worker-1" },
          updated_at: "2026-12-01T10:00:00Z",
        },
      ],
      entityA
    )
    expect(linkedWins).toHaveLength(1)
    expect(linkedWins[0].id).toBe("cand-linked-older")

    const newerWins = deduplicateEntityCandidatesByCi(
      [
        {
          id: "cand-older",
          identification: "95031512345",
          organization_entity_id: entityA,
          created_at: "2026-12-01T10:00:00Z",
        },
        {
          id: "cand-newer",
          identification: "95031512345",
          organization_entity_id: entityA,
          created_at: "2026-12-09T10:00:00Z",
        },
      ],
      entityA
    )
    expect(newerWins).toHaveLength(1)
    expect(newerWins[0].id).toBe("cand-newer")
  })

  it("AdminCandidates guarda entity_ids aislados por cliente (nunca uniqueTargets multi-tenant)", () => {
    const src = read("src/modules/people/presentation/pages/AdminCandidates.tsx")
    expect(src).toContain("saveCandidateEntitiesMeta(canonical.id, preferredHostEntityId, tenantTargets, tenantId)")
    expect(src).toContain("saveCandidateEntitiesMeta(newId, hostEntityId, entIds, tenantId)")
    expect(src).not.toContain("saveCandidateEntitiesMeta(rec.id, preferredEntityId, uniqueTargets)")
    expect(src).not.toContain("saveCandidateEntitiesMeta(newId, hostEntityId, uniqueTargets)")
    expect(src).toContain("invalidatePoolMetaCache()")
  })

  it("repositorios de Candidatos y Contrataciones filtran por cliente y deduplican por CI", () => {
    const poolMetaSrc = read("src/modules/people/infrastructure/candidate-pool-meta.ts")
    const peopleRepoSrc = read("src/modules/people/infrastructure/people.repository.ts")
    const staffingRepoSrc = read("src/modules/people/infrastructure/staffing.repository.ts")

    expect(poolMetaSrc).toContain("resolveEntityCompanyClientId")
    expect(poolMetaSrc).toContain("entityCompanyClientId?: string | null")
    expect(peopleRepoSrc).toContain("deduplicateEntityCandidatesByCi")
    expect(peopleRepoSrc).toContain("resolveEntityCompanyClientId")
    expect(staffingRepoSrc).toContain("deduplicateEntityCandidatesByCi")
    expect(staffingRepoSrc).toContain("resolveEntityCompanyClientId")
  })

  it("las migraciones de unicidad por entidad y saneamiento coinciden byte a byte", () => {
    const supaSql = read(
      "supabase/migrations/20261209000001_enforce_unique_ci_per_entity_and_clean_pool_meta.sql"
    )
    const mirrorSql = read(
      "src/db/migrations/20261209000001_enforce_unique_ci_per_entity_and_clean_pool_meta.sql"
    )

    expect(supaSql).toBe(mirrorSql)
    expect(supaSql).toContain("candidates_entity_ci_unique")
    expect(supaSql).toContain("workers_entity_ci_unique")
    expect(supaSql).toContain("trg_sanitize_candidate_pool_metadata")
  })
})
