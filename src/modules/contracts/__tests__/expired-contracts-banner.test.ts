import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  selectExpiredAndDueTodayAlerts,
  type ContractAlertRow,
} from "../domain/contract-alerts.rules"

function makeAlert(overrides: Partial<ContractAlertRow>): ContractAlertRow {
  return {
    worker_id: "w-1",
    worker_code: "T-001",
    worker_name: "Ana Pérez",
    identification: "90010112345",
    area_name: "Operaciones",
    job_name: "Especialista",
    position_name: "Especialista A",
    position_code: null,
    contract_id: "c-1",
    contract_type_name: "Tiempo determinado",
    contract_type_code: "DETERMINADO",
    contract_start_date: "2026-01-01",
    contract_end_date: "2026-11-25",
    salary_group_id: null,
    salary_scale_id: null,
    salary_group_sequence_number: 5,
    days_remaining: -5,
    alert_state: "OVERDUE",
    assignment_id: "a-1",
    ...overrides,
  }
}

describe("ExpiredContractsBanner — notificaciones de contratos determinados en página inicial", () => {
  it("filtra únicamente contratos vencidos (OVERDUE) y que vencen hoy (DUE_TODAY), ordenados con vencidos primero", () => {
    const rows: ContractAlertRow[] = [
      makeAlert({
        contract_id: "c-soon",
        worker_name: "Carlos Futuro",
        contract_end_date: "2026-12-05",
        days_remaining: 5,
        alert_state: "DUE_IN_7",
      }),
      makeAlert({
        contract_id: "c-today",
        worker_name: "Beatriz Hoy",
        contract_end_date: "2026-11-30",
        days_remaining: 0,
        alert_state: "DUE_TODAY",
      }),
      makeAlert({
        contract_id: "c-overdue-2",
        worker_name: "Elena Reciente",
        contract_end_date: "2026-11-28",
        days_remaining: -2,
        alert_state: "OVERDUE",
      }),
      makeAlert({
        contract_id: "c-overdue-1",
        worker_name: "Alberto Antiguo",
        contract_end_date: "2026-11-15",
        days_remaining: -15,
        alert_state: "OVERDUE",
      }),
      makeAlert({
        contract_id: "c-overdue-1",
        worker_name: "Alberto Antiguo",
        contract_end_date: "2026-11-15",
        days_remaining: -15,
        alert_state: "OVERDUE",
      }),
      makeAlert({
        contract_id: "c-noend",
        worker_name: "Sin Fecha",
        contract_end_date: null,
        days_remaining: null,
        alert_state: "NO_END_DATE",
      }),
    ]

    const selected = selectExpiredAndDueTodayAlerts(rows)

    expect(selected.map((r) => r.contract_id)).toEqual([
      "c-overdue-1",
      "c-overdue-2",
      "c-today",
    ])
  })

  it("EntitySummary integra ExpiredContractsBanner y muestra el indicador de vencidos en Contratos vigentes", () => {
    const summarySrc = fs.readFileSync(
      path.resolve("src/modules/entity-summary/presentation/pages/EntitySummary.tsx"),
      "utf8"
    )
    const contractsIndexSrc = fs.readFileSync(
      path.resolve("src/modules/contracts/index.ts"),
      "utf8"
    )

    expect(contractsIndexSrc).toContain("ExpiredContractsBanner")
    expect(summarySrc).toContain("ExpiredContractsBanner")
    expect(summarySrc).toContain("summary.expirations?.overdue")
    expect(summarySrc).toContain("summary.expirations?.dueToday")
  })
})
