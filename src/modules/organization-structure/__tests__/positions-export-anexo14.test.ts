import { afterEach, describe, expect, it, vi } from "vitest"
import ExcelJSNode from "exceljs"
import {
  buildAnexo14WorkbookBlob,
  saveAnexo14Blob,
} from "../infrastructure/positions-export.workbook"
import type { Anexo14Row } from "../domain/entities"

const SAMPLE_ROWS: Anexo14Row[] = [
  {
    area_name: "Dirección General",
    area_code: null,
    area_order: 1,
    job_order: 1,
    job_name: "Director General",
    position_name: "Director General",
    position_order: 1,
    occupational_category: "Cuadro",
    authorized_quantity: 1,
    preparation_levels: "NS",
    salary_group_sequence: 22,
  },
  {
    area_name: "Operaciones",
    area_code: null,
    area_order: 2,
    job_order: 1,
    job_name: "Operario General",
    position_name: "Operario General",
    position_order: 1,
    occupational_category: null,
    authorized_quantity: 4,
    preparation_levels: null,
    salary_group_sequence: null,
  },
]

describe("Anexo 14 — Generación y descarga compatible con Firefox", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("construye el libro Excel del Anexo 14 agrupado por área con totales enteros", async () => {
    const blob = await buildAnexo14WorkbookBlob(SAMPLE_ROWS, {
      entityName: "Empresa de Prueba",
      generatedAt: new Date("2026-12-22T12:00:00Z"),
    })

    expect(blob.type).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )

    const wb = new ExcelJSNode.Workbook()
    await wb.xlsx.load(await blob.arrayBuffer())
    const sheet = wb.getWorksheet("Anexo 14")
    expect(sheet).toBeDefined()

    const rowTexts: string[] = []
    sheet!.eachRow((row) => {
      rowTexts.push(row.values.toString())
    })
    expect(rowTexts.some((t) => t.includes("ÁREA: Dirección General"))).toBe(true)
    expect(rowTexts.some((t) => t.includes("Director General"))).toBe(true)
    expect(rowTexts.some((t) => t.includes("XXII"))).toBe(true)
    expect(rowTexts.some((t) => t.includes("ÁREA: Operaciones"))).toBe(true)
  })

  it("difiere URL.revokeObjectURL después de link.click() para no abortar la descarga en Firefox", () => {
    vi.useFakeTimers()

    const createObjectURL = vi.fn(() => "blob:https://app.sitecorp.cu/test-anexo-14")
    const revokeObjectURL = vi.fn()
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL })

    const click = vi.fn()
    const remove = vi.fn()
    const fakeAnchor = {
      href: "",
      download: "",
      hidden: false,
      rel: "",
      click,
      remove,
    }
    const appendChild = vi.fn()

    vi.stubGlobal("document", {
      createElement: vi.fn(() => fakeAnchor),
      body: { appendChild },
    })

    saveAnexo14Blob(new Blob(["xlsx"]), "Anexo_14_Plantilla_Test.xlsx")

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(appendChild).toHaveBeenCalledWith(fakeAnchor)
    expect(click).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledTimes(1)
    expect(fakeAnchor.download).toBe("Anexo_14_Plantilla_Test.xlsx")

    // Crítico para Firefox: no debe revocarse síncronamente tras link.click()
    expect(revokeObjectURL).not.toHaveBeenCalled()

    vi.advanceTimersByTime(10_000)
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:https://app.sitecorp.cu/test-anexo-14")
  })
})
