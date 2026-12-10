import * as React from "react"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter } from "react-router-dom"
import * as TabsPrimitive from "@radix-ui/react-tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/components/ui/table"
import { SiteCorpTable } from "@/shared/components/ui/sitecorp-table"
import { SiteCorpCard } from "@/shared/components/ui/sitecorp-card"
import { SiteCorpTabTrigger, SiteCorpTabsList } from "@/shared/components/ui/sitecorp-tabs"
import { DialogFooter } from "@/shared/components/ui/dialog"
import { AlertDialogFooter } from "@/shared/components/ui/alert-dialog"
import { ResponsiveAppShell } from "@/shared/components/responsive-app-shell"

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url))
const SRC_ROOT = path.resolve(TEST_DIR, "../..")

function collectTsxFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const results: string[] = []
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectTsxFiles(fullPath))
    } else if (entry.isFile() && entry.name.endsWith(".tsx")) {
      results.push(fullPath)
    }
  }
  return results
}

describe("Shared responsive primitives", () => {
  it("wraps Table in a min-w-0 horizontal scroll container", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        Table,
        { className: "min-w-[720px]" },
        React.createElement(
          TableHeader,
          null,
          React.createElement(
            TableRow,
            null,
            React.createElement(TableHead, null, "Trabajador")
          )
        ),
        React.createElement(
          TableBody,
          null,
          React.createElement(
            TableRow,
            null,
            React.createElement(TableCell, null, "Ana Pérez")
          )
        )
      )
    )

    expect(html).toContain("overflow-x-auto")
    expect(html).toContain("min-w-0")
    expect(html).toContain("min-w-[720px]")
  })

  it("renders SiteCorpTable with nowrap headers inside an overflow-x-auto wrapper", () => {
    const html = renderToStaticMarkup(
      React.createElement(SiteCorpTable, {
        className: "min-w-[640px]",
        columns: [
          { header: "Código", accessor: "code" },
          { header: "Nombre", accessor: "name" },
        ],
        data: [{ code: "EMP-01", name: "Carlos Gómez" }],
      })
    )

    expect(html).toContain("overflow-x-auto")
    expect(html).toContain("whitespace-nowrap")
    expect(html).toContain("min-w-[640px]")
  })

  it("renders SiteCorpCard with mobile-first padding and word-wrapping title", () => {
    const html = renderToStaticMarkup(
      React.createElement(SiteCorpCard, {
        title: "Título extremadamente largo para comprobar ajuste en móvil",
        description: "Descripción responsiva",
        children: React.createElement("div", null, "Contenido"),
      })
    )

    expect(html).toContain("p-4 sm:p-6")
    expect(html).toContain("p-4 pt-0 sm:p-6 sm:pt-0")
    expect(html).toContain("break-words")
  })

  it("renders SiteCorpTabs with flex-wrap and adaptive trigger spacing", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        TabsPrimitive.Root,
        { defaultValue: "uno" },
        React.createElement(
          SiteCorpTabsList,
          null,
          React.createElement(SiteCorpTabTrigger, { value: "uno" }, "General"),
          React.createElement(SiteCorpTabTrigger, { value: "dos" }, "Contratos")
        )
      )
    )

    expect(html).toContain("h-auto")
    expect(html).toContain("flex-wrap")
    expect(html).toContain("whitespace-nowrap")
  })

  it("stacks DialogFooter and AlertDialogFooter with flex-col-reverse on mobile", () => {
    const dialogFooterHtml = renderToStaticMarkup(
      React.createElement(DialogFooter, null, React.createElement("button", null, "Guardar"))
    )
    const alertFooterHtml = renderToStaticMarkup(
      React.createElement(AlertDialogFooter, null, React.createElement("button", null, "Confirmar"))
    )

    expect(dialogFooterHtml).toContain("flex-col-reverse")
    expect(dialogFooterHtml).toContain("sm:flex-row")
    expect(alertFooterHtml).toContain("flex-col-reverse")
    expect(alertFooterHtml).toContain("sm:flex-row")
  })

  it("renders ResponsiveAppShell with dvh viewport height and mobile-collapsible main area", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/home"] },
        React.createElement(ResponsiveAppShell, {
          renderHeader: () => React.createElement("span", null, "SiteCorp"),
          renderNav: () => React.createElement("span", null, "Nav"),
          renderFooter: () => React.createElement("span", null, "User"),
          children: React.createElement("section", null, "Workspace"),
        })
      )
    )

    expect(html).toContain("h-dvh")
    expect(html).toContain("ml-14 md:ml-64")
    expect(html).toContain("min-w-0 flex-1")
    expect(html).toContain("pb-[env(safe-area-inset-bottom)]")
  })
})

describe("Platform-wide responsive source invariants", () => {
  const tsxFiles = collectTsxFiles(SRC_ROOT)

  it("does not leave unprefixed DialogContent max-width overrides or vh viewport units", () => {
    const dialogViolations: string[] = []
    const vhViolations: string[] = []

    for (const filePath of tsxFiles) {
      const rel = path.relative(SRC_ROOT, filePath)
      const lines = fs.readFileSync(filePath, "utf8").split("\n")

      lines.forEach((line, index) => {
        if (
          /<DialogContent[^>]*\bmax-w-(md|lg|xl|2xl|3xl|4xl|5xl|6xl)\b/.test(line) &&
          !/sm:max-w-/.test(line) &&
          !rel.endsWith(path.join("shared", "components", "ui", "dialog.tsx"))
        ) {
          dialogViolations.push(`${rel}:${index + 1}`)
        }

        if (/\bmax-h-\[[0-9]+vh\]/.test(line) || /\bmin-h-screen\b/.test(line)) {
          vhViolations.push(`${rel}:${index + 1}`)
        }
      })
    }

    expect(dialogViolations).toEqual([])
    expect(vhViolations).toEqual([])
  })

  it("ensures every direct Table usage specifies a min-w- horizontal scroll threshold", () => {
    const missingMinWidth: string[] = []

    for (const filePath of tsxFiles) {
      const rel = path.relative(SRC_ROOT, filePath)
      if (rel.endsWith(path.join("shared", "components", "ui", "sitecorp-table.tsx"))) {
        continue
      }
      const lines = fs.readFileSync(filePath, "utf8").split("\n")
      lines.forEach((line, index) => {
        if (/<Table(?:\s|>)/.test(line) && !/min-w-/.test(line)) {
          missingMinWidth.push(`${rel}:${index + 1}`)
        }
      })
    }

    expect(missingMinWidth).toEqual([])
  })
})
