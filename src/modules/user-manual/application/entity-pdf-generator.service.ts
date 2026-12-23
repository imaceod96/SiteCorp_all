import { jsPDF } from "jspdf"
import {
  ENTITY_MANUAL_METADATA,
  QUICK_TASK_ROUTES,
  ENTITY_CHAPTERS,
  type EntityManualBlock,
  type EntityScreenshotItem,
} from "../domain/entity-manual-data"

interface LoadedPdfImage {
  dataUrl: string
  format: "JPEG"
  width: number
  height: number
}

interface TocEntry {
  label: string
  page: number
  isMainChapter: boolean
}

function cleanPdfText(text: string): string {
  return text.replace(/\*\*/g, "").replace(/`/g, "")
}

async function loadImageForPdf(url: string): Promise<LoadedPdfImage | null> {
  if (typeof window === "undefined" || !url) return null
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = "Anonymous"
    const timeoutId = window.setTimeout(() => resolve(null), 10000)

    img.onload = () => {
      window.clearTimeout(timeoutId)
      try {
        const naturalW = img.naturalWidth || img.width
        const naturalH = img.naturalHeight || img.height
        if (!naturalW || !naturalH) return resolve(null)

        const maxW = 1100
        const scale = naturalW > maxW ? maxW / naturalW : 1
        const canvas = document.createElement("canvas")
        canvas.width = Math.round(naturalW * scale)
        canvas.height = Math.round(naturalH * scale)
        const ctx = canvas.getContext("2d")
        if (!ctx) return resolve(null)

        ctx.fillStyle = "#FFFFFF"
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

        resolve({
          dataUrl: canvas.toDataURL("image/jpeg", 0.8),
          format: "JPEG",
          width: canvas.width,
          height: canvas.height,
        })
      } catch {
        resolve(null)
      }
    }

    img.onerror = () => {
      window.clearTimeout(timeoutId)
      resolve(null)
    }

    img.src = url
  })
}

async function preloadAllImages(urls: string[]): Promise<Map<string, LoadedPdfImage | null>> {
  const uniqueUrls = Array.from(new Set(urls.filter(Boolean)))
  const cache = new Map<string, LoadedPdfImage | null>()
  const batchSize = 12

  for (let i = 0; i < uniqueUrls.length; i += batchSize) {
    const batch = uniqueUrls.slice(i, i + batchSize)
    const results = await Promise.all(
      batch.map(async (url) => ({ url, data: await loadImageForPdf(url) }))
    )
    for (const item of results) {
      cache.set(item.url, item.data)
    }
  }

  return cache
}

export class EntityPdfGeneratorService {
  public static async generateAndDownload(): Promise<void> {
    const allImageUrls: string[] = []
    for (const ch of ENTITY_CHAPTERS) {
      for (const b of ch.introBlocks ?? []) {
        if (b.type === "screenshot") allImageUrls.push(b.src)
        if (b.type === "screenshot_pair") {
          for (const s of b.screenshots) allImageUrls.push(s.src)
        }
      }
      for (const g of ch.guides) {
        for (const b of g.blocks) {
          if (b.type === "screenshot") allImageUrls.push(b.src)
          if (b.type === "screenshot_pair") {
            for (const s of b.screenshots) allImageUrls.push(s.src)
          }
        }
      }
    }

    const imageCache = await preloadAllImages(allImageUrls)

    const doc = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "a4",
    })

    const pageWidth = doc.internal.pageSize.getWidth() // 210 mm
    const pageHeight = doc.internal.pageSize.getHeight() // 297 mm
    const margin = 14
    const contentWidth = pageWidth - margin * 2 // 182 mm
    const topStart = 18
    const bottomLimit = pageHeight - 16

    const pageSectionTitles: Record<number, string> = {}
    const tocEntries: TocEntry[] = []

    // =========================================================================
    // PÁGINA 1: PORTADA
    // =========================================================================
    doc.setFillColor(15, 23, 42)
    doc.rect(0, 0, pageWidth, 64, "F")
    doc.setFillColor(37, 99, 235)
    doc.rect(0, 61, pageWidth, 3, "F")

    doc.setFont("helvetica", "bold")
    doc.setFontSize(26)
    doc.setTextColor(255, 255, 255)
    doc.text("SITECORP", margin, 28)

    doc.setFont("helvetica", "normal")
    doc.setFontSize(10.5)
    doc.setTextColor(191, 219, 254)
    doc.text(
      `MANUAL DE USUARIO · EDICIÓN ${ENTITY_MANUAL_METADATA.editionDate.toUpperCase()}`,
      margin,
      40
    )

    doc.setFont("helvetica", "bold")
    doc.setFontSize(21)
    doc.setTextColor(15, 23, 42)
    doc.text(ENTITY_MANUAL_METADATA.title, margin, 84)

    doc.setFont("helvetica", "normal")
    doc.setFontSize(11)
    doc.setTextColor(71, 85, 105)
    const subtitleLines = doc.splitTextToSize(ENTITY_MANUAL_METADATA.subtitle, contentWidth)
    doc.text(subtitleLines, margin, 93)

    // Cómo leer las capturas
    doc.setFillColor(248, 250, 252)
    doc.setDrawColor(203, 213, 225)
    doc.roundedRect(margin, 112, contentWidth, 30, 2, 2, "FD")
    doc.setFillColor(37, 99, 235)
    doc.rect(margin, 112, 2.2, 30, "F")

    doc.setFont("helvetica", "bold")
    doc.setFontSize(9)
    doc.setTextColor(15, 23, 42)
    doc.text("CÓMO LEER LAS CAPTURAS", margin + 6, 120)

    doc.setFont("helvetica", "normal")
    doc.setFontSize(8.5)
    doc.setTextColor(51, 65, 85)
    const readLines = doc.splitTextToSize(
      ENTITY_MANUAL_METADATA.howToReadScreenshots,
      contentWidth - 12
    )
    doc.text(readLines, margin + 6, 126.5)

    // Ficha técnica
    doc.setFillColor(255, 255, 255)
    doc.setDrawColor(203, 213, 225)
    doc.roundedRect(margin, 150, contentWidth, 38, 2, 2, "FD")
    doc.setFillColor(241, 245, 249)
    doc.rect(margin, 150, contentWidth, 8, "F")

    doc.setFont("helvetica", "bold")
    doc.setFontSize(8.5)
    doc.setTextColor(15, 23, 42)
    doc.text("FICHA DEL DOCUMENTO", margin + 5, 155.5)

    const coverMeta: [string, string][] = [
      ["Versión:", `${ENTITY_MANUAL_METADATA.version} (${ENTITY_MANUAL_METADATA.editionDate})`],
      ["Contenido:", "19 capítulos · Guía «Qué quiere hacer» · Rutinas y glosario"],
      ["Dirigido a:", ENTITY_MANUAL_METADATA.audienceLabel],
    ]
    let metaY = 165
    for (const [label, value] of coverMeta) {
      doc.setFont("helvetica", "bold")
      doc.setFontSize(8.5)
      doc.setTextColor(71, 85, 105)
      doc.text(label, margin + 5, metaY)
      doc.setFont("helvetica", "normal")
      doc.setTextColor(15, 23, 42)
      doc.text(value, margin + 32, metaY)
      metaY += 7
    }

    // =========================================================================
    // PÁGINA 2 RESERVADA PARA EL ÍNDICE GENERAL (se rellena al final con páginas exactas)
    // =========================================================================
    doc.addPage()
    const tocPageNumber = doc.getNumberOfPages()
    pageSectionTitles[tocPageNumber] = "Índice general"

    // =========================================================================
    // PÁGINA 3: QUÉ QUIERE HACER
    // =========================================================================
    let currentPage = tocPageNumber
    let cursorY = topStart
    let currentHeaderTitle = "Qué quiere hacer"

    const startNewPage = (headerTitle: string) => {
      doc.addPage()
      currentPage = doc.getNumberOfPages()
      currentHeaderTitle = headerTitle
      pageSectionTitles[currentPage] = headerTitle
      cursorY = topStart
    }

    const ensureSpace = (neededHeight: number, headerTitle = currentHeaderTitle) => {
      if (cursorY + neededHeight <= bottomLimit) return
      startNewPage(headerTitle)
    }

    startNewPage("Qué quiere hacer")
    tocEntries.push({
      label: "Qué quiere hacer",
      page: currentPage,
      isMainChapter: true,
    })

    const drawTable = (headers: string[], rows: string[][], title?: string) => {
      if (title) {
        ensureSpace(12)
        doc.setFont("helvetica", "bold")
        doc.setFontSize(9.5)
        doc.setTextColor(15, 23, 42)
        doc.text(cleanPdfText(title), margin, cursorY)
        cursorY += 5
      }

      const colCount = headers.length
      const colWidths: number[] = (() => {
        if (colCount === 2) {
          return [Math.round(contentWidth * 0.34), Math.round(contentWidth * 0.66)]
        }
        if (colCount === 3) {
          return [
            Math.round(contentWidth * 0.2),
            Math.round(contentWidth * 0.36),
            Math.round(contentWidth * 0.44),
          ]
        }
        const each = contentWidth / colCount
        return Array.from({ length: colCount }, () => each)
      })()

      const drawHeaderRow = () => {
        const headerHeight = 7.5
        ensureSpace(headerHeight + 8)
        doc.setFillColor(241, 245, 249)
        doc.setDrawColor(148, 163, 184)
        doc.rect(margin, cursorY, contentWidth, headerHeight, "FD")
        doc.setFont("helvetica", "bold")
        doc.setFontSize(8)
        doc.setTextColor(15, 23, 42)

        let x = margin
        headers.forEach((h, i) => {
          doc.text(cleanPdfText(h), x + 2.5, cursorY + 5, { maxWidth: colWidths[i] - 5 })
          if (i > 0) {
            doc.line(x, cursorY, x, cursorY + headerHeight)
          }
          x += colWidths[i]
        })
        cursorY += headerHeight
      }

      drawHeaderRow()

      rows.forEach((row, rIdx) => {
        doc.setFont("helvetica", "normal")
        doc.setFontSize(8)
        const wrappedCells = row.map((cell, cIdx) =>
          doc.splitTextToSize(cleanPdfText(cell || "—"), colWidths[cIdx] - 5)
        )
        const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length))
        const rowHeight = maxLines * 4 + 3.5

        if (cursorY + rowHeight > bottomLimit) {
          startNewPage(currentHeaderTitle)
          drawHeaderRow()
        }

        if (rIdx % 2 === 1) {
          doc.setFillColor(248, 250, 252)
          doc.rect(margin, cursorY, contentWidth, rowHeight, "F")
        }
        doc.setDrawColor(203, 213, 225)
        doc.rect(margin, cursorY, contentWidth, rowHeight, "S")

        let x = margin
        wrappedCells.forEach((lines, cIdx) => {
          if (cIdx > 0) {
            doc.line(x, cursorY, x, cursorY + rowHeight)
          }
          doc.setFont("helvetica", cIdx === 0 ? "bold" : "normal")
          doc.setTextColor(30, 41, 59)
          doc.text(lines, x + 2.5, cursorY + 4.5)
          x += colWidths[cIdx]
        })

        cursorY += rowHeight
      })

      cursorY += 4
    }

    const drawParagraph = (text: string, fontSize = 9, bold = false) => {
      const cleaned = cleanPdfText(text)
      doc.setFont("helvetica", bold ? "bold" : "normal")
      doc.setFontSize(fontSize)
      doc.setTextColor(30, 41, 59)
      const lines = doc.splitTextToSize(cleaned, contentWidth)
      const lineH = fontSize * 0.45 + 0.5
      for (const line of lines) {
        ensureSpace(lineH + 1)
        doc.text(line, margin, cursorY)
        cursorY += lineH
      }
      cursorY += 2.5
    }

    const drawScreenshot = (item: EntityScreenshotItem) => {
      const loaded = imageCache.get(item.src)
      const maxImgW = contentWidth
      const maxImgH = 88

      let drawW = maxImgW
      let drawH = 48

      if (loaded) {
        const ratio = loaded.width / loaded.height
        drawW = maxImgW
        drawH = drawW / ratio
        if (drawH > maxImgH) {
          drawH = maxImgH
          drawW = drawH * ratio
        }
      }

      doc.setFont("helvetica", "normal")
      doc.setFontSize(7.5)
      const captionText = item.caption ? cleanPdfText(item.caption) : item.alt
      const captionLines = doc.splitTextToSize(captionText, contentWidth - 4)
      const captionH = captionLines.length * 3.5 + 3
      const totalNeeded = drawH + captionH + 6

      ensureSpace(totalNeeded)

      const imgX = margin + (contentWidth - drawW) / 2
      if (loaded) {
        doc.setDrawColor(203, 213, 225)
        doc.rect(imgX - 0.5, cursorY - 0.5, drawW + 1, drawH + 1, "S")
        doc.addImage(loaded.dataUrl, loaded.format, imgX, cursorY, drawW, drawH, undefined, "FAST")
      } else {
        doc.setFillColor(248, 250, 252)
        doc.setDrawColor(203, 213, 225)
        doc.rect(margin, cursorY, contentWidth, drawH, "FD")
        doc.setTextColor(100, 116, 139)
        doc.text(item.alt, margin + 4, cursorY + drawH / 2)
      }
      cursorY += drawH + 2.5

      doc.setFont("helvetica", "italic")
      doc.setFontSize(7.5)
      doc.setTextColor(71, 85, 105)
      doc.text(captionLines, margin + 2, cursorY)
      cursorY += captionH + 2
    }

    const drawScreenshotPair = (items: EntityScreenshotItem[]) => {
      if (items.length === 1) {
        drawScreenshot(items[0])
        return
      }

      const gap = 5
      const colW = (contentWidth - gap) / 2
      const maxImgH = 66

      const dims = items.map((item) => {
        const loaded = imageCache.get(item.src)
        let drawW = colW
        let drawH = 42
        if (loaded) {
          const ratio = loaded.width / loaded.height
          drawW = colW
          drawH = drawW / ratio
          if (drawH > maxImgH) {
            drawH = maxImgH
            drawW = drawH * ratio
          }
        }
        doc.setFont("helvetica", "italic")
        doc.setFontSize(7)
        const capLines = doc.splitTextToSize(
          item.caption ? cleanPdfText(item.caption) : item.alt,
          colW - 2
        )
        return { item, loaded, drawW, drawH, capLines }
      })

      const maxRowImgH = Math.max(...dims.map((d) => d.drawH))
      const maxCapH = Math.max(...dims.map((d) => d.capLines.length * 3.2))
      const totalNeeded = maxRowImgH + maxCapH + 8

      ensureSpace(totalNeeded)

      dims.forEach((d, idx) => {
        const colX = margin + idx * (colW + gap)
        const imgX = colX + (colW - d.drawW) / 2
        if (d.loaded) {
          doc.setDrawColor(203, 213, 225)
          doc.rect(imgX - 0.4, cursorY - 0.4, d.drawW + 0.8, d.drawH + 0.8, "S")
          doc.addImage(
            d.loaded.dataUrl,
            d.loaded.format,
            imgX,
            cursorY,
            d.drawW,
            d.drawH,
            undefined,
            "FAST"
          )
        }
        doc.setFont("helvetica", "italic")
        doc.setFontSize(7)
        doc.setTextColor(71, 85, 105)
        doc.text(d.capLines, colX + 1, cursorY + maxRowImgH + 3.5)
      })

      cursorY += maxRowImgH + maxCapH + 6
    }

    const drawCallout = (
      variant: "check" | "error" | "tip" | "warning",
      title: string,
      items: string[]
    ) => {
      const palette = {
        check: { label: "COMPRUEBE", bg: [240, 253, 244], border: [22, 163, 74] },
        error: { label: "ERROR FRECUENTE", bg: [254, 242, 242], border: [220, 38, 38] },
        warning: { label: "ATENCIÓN", bg: [255, 251, 235], border: [217, 119, 6] },
        tip: { label: "NOTA", bg: [239, 246, 255], border: [37, 99, 235] },
      }[variant]

      doc.setFont("helvetica", "normal")
      doc.setFontSize(8.5)
      const wrappedItems = items.map((it) =>
        doc.splitTextToSize(`• ${cleanPdfText(it)}`, contentWidth - 10)
      )
      const bodyHeight = wrappedItems.reduce((sum, lines) => sum + lines.length * 4 + 1, 0)
      const boxHeight = 9 + bodyHeight + 2.5

      ensureSpace(boxHeight + 3)

      doc.setFillColor(palette.bg[0], palette.bg[1], palette.bg[2])
      doc.setDrawColor(palette.border[0], palette.border[1], palette.border[2])
      doc.roundedRect(margin, cursorY, contentWidth, boxHeight, 1.5, 1.5, "FD")
      doc.setFillColor(palette.border[0], palette.border[1], palette.border[2])
      doc.rect(margin, cursorY, 2, boxHeight, "F")

      doc.setFont("helvetica", "bold")
      doc.setFontSize(8)
      doc.setTextColor(15, 23, 42)
      doc.text(`[${palette.label}] ${cleanPdfText(title)}`, margin + 5, cursorY + 5.5)

      let innerY = cursorY + 10.5
      doc.setFont("helvetica", "normal")
      doc.setFontSize(8.5)
      doc.setTextColor(30, 41, 59)
      for (const lines of wrappedItems) {
        doc.text(lines, margin + 5, innerY)
        innerY += lines.length * 4 + 1
      }

      cursorY += boxHeight + 3.5
    }

    const renderPdfBlock = (block: EntityManualBlock) => {
      switch (block.type) {
        case "paragraph":
          drawParagraph(block.text)
          break
        case "subheading":
          ensureSpace(9)
          doc.setFont("helvetica", "bold")
          doc.setFontSize(9.5)
          doc.setTextColor(15, 23, 42)
          doc.text(cleanPdfText(block.text), margin, cursorY)
          doc.setDrawColor(226, 232, 240)
          doc.line(margin, cursorY + 1.5, margin + contentWidth, cursorY + 1.5)
          cursorY += 6
          break
        case "bullets":
          for (const item of block.items) {
            doc.setFont("helvetica", "normal")
            doc.setFontSize(8.5)
            doc.setTextColor(30, 41, 59)
            const lines = doc.splitTextToSize(`• ${cleanPdfText(item)}`, contentWidth - 4)
            const needed = lines.length * 4 + 1.5
            ensureSpace(needed)
            doc.text(lines, margin + 2, cursorY)
            cursorY += needed
          }
          cursorY += 2
          break
        case "steps":
          if (block.title) {
            ensureSpace(8)
            doc.setFont("helvetica", "bold")
            doc.setFontSize(8.5)
            doc.setTextColor(30, 58, 138)
            doc.text(cleanPdfText(block.title).toUpperCase(), margin, cursorY)
            cursorY += 4.5
          }
          block.items.forEach((item, idx) => {
            doc.setFont("helvetica", "normal")
            doc.setFontSize(8.5)
            doc.setTextColor(30, 41, 59)
            const prefix = `${idx + 1}. `
            const lines = doc.splitTextToSize(cleanPdfText(item), contentWidth - 8)
            const needed = lines.length * 4 + 2
            ensureSpace(needed)
            doc.setFont("helvetica", "bold")
            doc.text(prefix, margin + 1, cursorY)
            doc.setFont("helvetica", "normal")
            doc.text(lines, margin + 6.5, cursorY)
            cursorY += needed
          })
          cursorY += 2
          break
        case "table":
          drawTable(block.headers, block.rows, block.title)
          break
        case "screenshot":
          drawScreenshot({ src: block.src, alt: block.alt, caption: block.caption })
          break
        case "screenshot_pair":
          drawScreenshotPair(block.screenshots)
          break
        case "callout":
          drawCallout(block.variant, block.title, block.items)
          break
        case "checklist":
          for (const group of block.groups) {
            ensureSpace(12)
            doc.setFont("helvetica", "bold")
            doc.setFontSize(9.5)
            doc.setTextColor(15, 23, 42)
            doc.text(group.title, margin, cursorY)
            cursorY += 5
            for (const item of group.items) {
              ensureSpace(6.5)
              doc.setDrawColor(100, 116, 139)
              doc.rect(margin + 1, cursorY - 3, 3.2, 3.2, "S")
              doc.setFont("helvetica", "normal")
              doc.setFontSize(8.5)
              doc.setTextColor(30, 41, 59)
              doc.text(item.text, margin + 7, cursorY - 0.3)
              cursorY += 5.5
            }
            cursorY += 3
          }
          break
      }
    }

    // Título y tabla «Qué quiere hacer» en Página 3
    doc.setFont("helvetica", "bold")
    doc.setFontSize(14)
    doc.setTextColor(15, 23, 42)
    doc.text("Qué quiere hacer", margin, cursorY)
    cursorY += 6
    drawTable(
      ["Necesito…", "Ir a"],
      QUICK_TASK_ROUTES.map((r) => [r.need, r.targetLabel])
    )

    // =========================================================================
    // CAPÍTULOS 1 AL 19
    // =========================================================================
    for (const chapter of ENTITY_CHAPTERS) {
      const chHeaderTitle = `${chapter.number}. ${chapter.title}`
      startNewPage(chHeaderTitle)

      tocEntries.push({
        label: chHeaderTitle,
        page: currentPage,
        isMainChapter: true,
      })

      // Banda de capítulo
      doc.setFillColor(15, 23, 42)
      doc.roundedRect(margin, cursorY, contentWidth, 14, 2, 2, "F")
      doc.setFont("helvetica", "bold")
      doc.setFontSize(13)
      doc.setTextColor(255, 255, 255)
      doc.text(chHeaderTitle, margin + 4, cursorY + 6.5)
      doc.setFont("helvetica", "normal")
      doc.setFontSize(8)
      doc.setTextColor(203, 213, 225)
      doc.text(chapter.summary, margin + 4, cursorY + 11.5, { maxWidth: contentWidth - 8 })
      cursorY += 19

      for (const introBlock of chapter.introBlocks ?? []) {
        renderPdfBlock(introBlock)
      }

      for (const guide of chapter.guides) {
        const showGuideHeader = chapter.guides.length > 1 || chapter.number < 17
        if (showGuideHeader) {
          ensureSpace(18)
          doc.setFillColor(241, 245, 249)
          doc.setDrawColor(203, 213, 225)
          doc.roundedRect(margin, cursorY, contentWidth, 8.5, 1.5, 1.5, "FD")
          doc.setFont("helvetica", "bold")
          doc.setFontSize(10.5)
          doc.setTextColor(15, 23, 42)
          doc.text(`${guide.numberLabel} ${guide.title}`, margin + 3.5, cursorY + 5.8)
          cursorY += 11

          if (guide.where || guide.purpose) {
            const metaText = [
              guide.where ? `Dónde: ${guide.where}` : "",
              guide.purpose ? `Para qué: ${guide.purpose}` : "",
            ]
              .filter(Boolean)
              .join("   |   ")
            drawParagraph(metaText, 8.5, false)
          }
        } else if (guide.purpose) {
          drawParagraph(guide.purpose, 8.5, false)
        }

        for (const block of guide.blocks) {
          renderPdfBlock(block)
        }
        cursorY += 3
      }
    }

    // =========================================================================
    // RELLENAR ÍNDICE GENERAL EN LA PÁGINA 2 CON NÚMEROS DE PÁGINA REALES
    // =========================================================================
    doc.setPage(tocPageNumber)
    let tocY = topStart
    doc.setFont("helvetica", "bold")
    doc.setFontSize(15)
    doc.setTextColor(15, 23, 42)
    doc.text("Índice general", margin, tocY)
    tocY += 4
    doc.setFont("helvetica", "normal")
    doc.setFontSize(8.5)
    doc.setTextColor(71, 85, 105)
    doc.text("Contenido organizado por capítulos con su número de página.", margin, tocY + 2)
    tocY += 9

    for (const entry of tocEntries) {
      doc.setFont("helvetica", "bold")
      doc.setFontSize(9.5)
      doc.setTextColor(15, 23, 42)
      doc.text(entry.label, margin, tocY)

      const pageStr = String(entry.page)
      doc.setFont("helvetica", "bold")
      doc.text(pageStr, pageWidth - margin, tocY, { align: "right" })

      const labelW = doc.getTextWidth(entry.label)
      const numW = doc.getTextWidth(pageStr)
      doc.setDrawColor(203, 213, 225)
      doc.setLineDashPattern([0.8, 1.4], 0)
      doc.line(margin + labelW + 3, tocY - 1, pageWidth - margin - numW - 3, tocY - 1)
      doc.setLineDashPattern([], 0)

      tocY += 8.2
    }

    // =========================================================================
    // ENCABEZADO Y PIE DE PÁGINA EN TODAS LAS PÁGINAS DE CONTENIDO (PÁG. 2 EN ADELANTE)
    // =========================================================================
    const totalPages = doc.getNumberOfPages()
    for (let p = 2; p <= totalPages; p++) {
      doc.setPage(p)
      const headerSection = pageSectionTitles[p] || "Manual de usuario"

      doc.setFont("helvetica", "normal")
      doc.setFontSize(7.5)
      doc.setTextColor(100, 116, 139)

      doc.text(
        `SITECORP · MANUAL DE USUARIO v${ENTITY_MANUAL_METADATA.version}`,
        margin,
        9
      )
      doc.text(headerSection, pageWidth - margin, 9, { align: "right" })

      doc.setDrawColor(226, 232, 240)
      doc.setLineWidth(0.3)
      doc.line(margin, 11.5, pageWidth - margin, 11.5)
      doc.line(margin, pageHeight - 11.5, pageWidth - margin, pageHeight - 11.5)

      doc.text(
        `Manual de usuario · ${ENTITY_MANUAL_METADATA.editionDate}`,
        margin,
        pageHeight - 7
      )
      doc.text(`Página ${p} de ${totalPages}`, pageWidth - margin, pageHeight - 7, {
        align: "right",
      })
    }

    doc.save(`Manual_de_Usuario_SiteCorp_v${ENTITY_MANUAL_METADATA.version}.pdf`)
  }
}
