import { jsPDF } from "jspdf"
import {
  MANUAL_METADATA,
  BEFORE_YOU_START_ITEMS,
  SETUP_PHASES,
  SETUP_GUIDE_STEPS,
  CLOSING_CHECKLIST_ITEMS,
  MANUAL_SECTIONS,
  ROLES_MATRIX,
  GLOSSARY_TERMS,
} from "../domain/manual-data"

interface LoadedImageData {
  dataUrl: string
  format: "JPEG" | "PNG"
  width: number
  height: number
}

async function loadImageForPdf(url: string): Promise<LoadedImageData | null> {
  if (typeof window === "undefined" || !url) return null
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = "Anonymous"
    const timeoutId = window.setTimeout(() => resolve(null), 8000)

    img.onload = () => {
      window.clearTimeout(timeoutId)
      try {
        const naturalW = img.naturalWidth || img.width
        const naturalH = img.naturalHeight || img.height
        if (!naturalW || !naturalH) return resolve(null)

        // Escala máxima razonable para mantener nitidez sin inflar el tamaño del PDF
        const maxW = 1400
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
          dataUrl: canvas.toDataURL("image/jpeg", 0.85),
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

export class UserManualPdfService {
  /**
   * Genera el PDF del Manual de Gestor (v2.5.0) y dispara su descarga.
   */
  public static async generateAndDownload(
    mode: "global" | "gestor" | "entity" = "global"
  ): Promise<void> {
    return this.generateAndDownloadManual(mode)
  }

  public static async generateAndDownloadManual(
    mode: "global" | "gestor" | "entity" = "gestor"
  ): Promise<void> {
    const doc = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "a4",
    })

    const pageWidth = doc.internal.pageSize.getWidth() // 210 mm
    const pageHeight = doc.internal.pageSize.getHeight() // 297 mm
    const margin = 14
    const contentWidth = pageWidth - margin * 2 // 182 mm
    const bottomLimit = pageHeight - 16

    const isEntity = mode === "entity"
    const activeReferenceSections = isEntity
      ? MANUAL_SECTIONS.filter((s) => s.category !== "global")
      : MANUAL_SECTIONS

    let currentPage = 1

    const addHeaderAndFooter = (sectionTitle: string) => {
      doc.setFont("helvetica", "normal")
      doc.setFontSize(7.5)
      doc.setTextColor(100, 116, 139)

      doc.text(
        `SITECORP · ${MANUAL_METADATA.moduleName.toUpperCase()} v${MANUAL_METADATA.version}`,
        margin,
        9
      )
      doc.text(sectionTitle, pageWidth - margin, 9, { align: "right" })

      doc.setDrawColor(226, 232, 240)
      doc.setLineWidth(0.3)
      doc.line(margin, 11.5, pageWidth - margin, 11.5)

      doc.line(margin, pageHeight - 11.5, pageWidth - margin, pageHeight - 11.5)
      doc.text(`${MANUAL_METADATA.code} · ${MANUAL_METADATA.editionDate}`, margin, pageHeight - 7)
      doc.text(`Página ${currentPage}`, pageWidth - margin, pageHeight - 7, { align: "right" })
    }

    const startNewPage = (headerTitle: string): number => {
      doc.addPage()
      currentPage++
      addHeaderAndFooter(headerTitle)
      return 18
    }

    const ensureSpace = (cursorY: number, neededHeight: number, headerTitle: string): number => {
      if (cursorY + neededHeight <= bottomLimit) return cursorY
      return startNewPage(headerTitle)
    }

    // =========================================================================
    // PÁGINA 1: PORTADA
    // =========================================================================
    doc.setFillColor(15, 23, 42)
    doc.rect(0, 0, pageWidth, 56, "F")
    doc.setFillColor(37, 99, 235)
    doc.rect(0, 53, pageWidth, 3, "F")

    doc.setFont("helvetica", "bold")
    doc.setFontSize(26)
    doc.setTextColor(255, 255, 255)
    doc.text("SITECORP", margin, 27)

    doc.setFont("helvetica", "normal")
    doc.setFontSize(10)
    doc.setTextColor(191, 219, 254)
    doc.text(`${MANUAL_METADATA.moduleName.toUpperCase()} · EDICIÓN ${MANUAL_METADATA.editionDate.toUpperCase()}`, margin, 37)

    doc.setFont("helvetica", "bold")
    doc.setFontSize(19)
    doc.setTextColor(15, 23, 42)
    const coverTitleLines = doc.splitTextToSize(MANUAL_METADATA.title, contentWidth)
    doc.text(coverTitleLines, margin, 74)

    doc.setFont("helvetica", "normal")
    doc.setFontSize(11)
    doc.setTextColor(71, 85, 105)
    doc.text(MANUAL_METADATA.subtitle, margin, 85)

    // Recuadro cómo leer las capturas y regla por entidad
    doc.setFillColor(248, 250, 252)
    doc.setDrawColor(226, 232, 240)
    doc.roundedRect(margin, 94, contentWidth, 36, 2.5, 2.5, "FD")

    doc.setFont("helvetica", "bold")
    doc.setFontSize(8.5)
    doc.setTextColor(30, 58, 138)
    doc.text("CÓMO USAR ESTA GUÍA", margin + 5, 101)

    doc.setFont("helvetica", "normal")
    doc.setFontSize(8)
    doc.setTextColor(51, 65, 85)
    const readLines = doc.splitTextToSize(MANUAL_METADATA.howToReadScreenshots, contentWidth - 10)
    doc.text(readLines, margin + 5, 107)

    const repeatLines = doc.splitTextToSize(MANUAL_METADATA.repeatRule, contentWidth - 10)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(180, 83, 9)
    doc.text(repeatLines, margin + 5, 121)

    // Ficha técnica
    const metaY = 138
    doc.setFillColor(255, 255, 255)
    doc.setDrawColor(226, 232, 240)
    doc.roundedRect(margin, metaY, contentWidth, 44, 2, 2, "FD")

    doc.setFillColor(241, 245, 249)
    doc.roundedRect(margin, metaY, contentWidth, 8, 2, 2, "F")
    doc.setFont("helvetica", "bold")
    doc.setFontSize(8.5)
    doc.setTextColor(15, 23, 42)
    doc.text("FICHA TÉCNICA", margin + 5, metaY + 5.5)

    const metaItems = [
      ["Versión:", `${MANUAL_METADATA.version} (${MANUAL_METADATA.editionDate})`],
      ["Código:", MANUAL_METADATA.code],
      ["Alcance:", "4 Fases · 16 Pasos de configuración + Lista de cierre + Referencia de pantallas"],
      ["Perfil:", isEntity ? "Operación y configuración de Entidad" : "Gestor de Plataforma y Entidad"],
    ]

    let curMetaY = metaY + 14
    metaItems.forEach(([label, val]) => {
      doc.setFont("helvetica", "bold")
      doc.setFontSize(8)
      doc.setTextColor(71, 85, 105)
      doc.text(label, margin + 5, curMetaY)

      doc.setFont("helvetica", "normal")
      doc.setTextColor(15, 23, 42)
      doc.text(val, margin + 32, curMetaY, { maxWidth: contentWidth - 36 })
      curMetaY += 7
    })

    // Resumen en 4 Fases en portada
    const phasesBoxY = 192
    doc.setFont("helvetica", "bold")
    doc.setFontSize(10)
    doc.setTextColor(15, 23, 42)
    doc.text("ESTRUCTURA DE LA RUTA EN 4 FASES (16 PASOS)", margin, phasesBoxY)

    const colW = (contentWidth - 6) / 2
    SETUP_PHASES.forEach((phase, idx) => {
      const col = idx % 2
      const row = Math.floor(idx / 2)
      const boxX = margin + col * (colW + 6)
      const boxY = phasesBoxY + 5 + row * 38

      doc.setFillColor(248, 250, 252)
      doc.setDrawColor(203, 213, 225)
      doc.roundedRect(boxX, boxY, colW, 34, 2, 2, "FD")

      doc.setFont("helvetica", "bold")
      doc.setFontSize(8.5)
      doc.setTextColor(37, 99, 235)
      doc.text(`${phase.code.toUpperCase()} · ${phase.title.toUpperCase()}`, boxX + 4, boxY + 6)

      const pSteps = SETUP_GUIDE_STEPS.filter((s) => s.phaseId === phase.id)
      let lineY = boxY + 12
      pSteps.forEach((st) => {
        doc.setFont("helvetica", "normal")
        doc.setFontSize(7.5)
        doc.setTextColor(30, 41, 59)
        doc.text(`${st.stepNumber}. ${st.title}`, boxX + 4, lineY, { maxWidth: colW - 8 })
        lineY += 4.5
      })
    })

    // =========================================================================
    // PÁGINA 2: ANTES DE EMPEZAR + LA RUTA COMPLETA
    // =========================================================================
    let y = startNewPage("Antes de empezar y Ruta completa")

    doc.setFont("helvetica", "bold")
    doc.setFontSize(13)
    doc.setTextColor(15, 23, 42)
    doc.text("Antes de empezar: qué pedirle al cliente", margin, y)
    y += 5

    doc.setFont("helvetica", "normal")
    doc.setFontSize(8)
    doc.setTextColor(71, 85, 105)
    doc.text("Reúna estos datos antes de iniciar el Paso 1:", margin, y)
    y += 5

    BEFORE_YOU_START_ITEMS.forEach((item, idx) => {
      const lines = doc.splitTextToSize(`${idx + 1}. ${item}`, contentWidth - 8)
      y = ensureSpace(y, lines.length * 3.8 + 2, "Antes de empezar")
      doc.setFont("helvetica", "normal")
      doc.setFontSize(8)
      doc.setTextColor(30, 41, 59)
      doc.text(lines, margin + 2, y)
      y += lines.length * 3.8 + 1.5
    })

    y += 4
    y = ensureSpace(y, 28, "La ruta completa")

    doc.setFont("helvetica", "bold")
    doc.setFontSize(13)
    doc.setTextColor(15, 23, 42)
    doc.text("La ruta completa (16 pasos en 4 fases)", margin, y)
    y += 6

    SETUP_PHASES.forEach((phase) => {
      y = ensureSpace(y, 18, "La ruta completa")
      doc.setFillColor(241, 245, 249)
      doc.rect(margin, y, contentWidth, 6, "F")
      doc.setFont("helvetica", "bold")
      doc.setFontSize(8.5)
      doc.setTextColor(15, 23, 42)
      doc.text(`${phase.code}. ${phase.title} (${phase.stepRange})`, margin + 3, y + 4.2)
      y += 7.5

      const steps = SETUP_GUIDE_STEPS.filter((s) => s.phaseId === phase.id)
      steps.forEach((st) => {
        const lineText = `${st.stepNumber}. ${st.title} — ${st.where} (Necesita: ${st.needsBefore})`
        const lines = doc.splitTextToSize(lineText, contentWidth - 6)
        y = ensureSpace(y, lines.length * 3.6 + 1.5, "La ruta completa")
        doc.setFont("helvetica", "normal")
        doc.setFontSize(7.5)
        doc.setTextColor(51, 65, 85)
        doc.text(lines, margin + 4, y)
        y += lines.length * 3.6 + 1.5
      })
      y += 2
    })

    // =========================================================================
    // PASOS 1 A 16 CON SUS CAPTURAS NUMERADAS
    // =========================================================================
    for (const step of SETUP_GUIDE_STEPS) {
      let stepY = startNewPage(`Paso ${step.stepNumber}: ${step.title}`)

      // Cabecera del paso
      doc.setFillColor(15, 23, 42)
      doc.roundedRect(margin, stepY, contentWidth, 14, 2, 2, "F")

      doc.setFont("helvetica", "bold")
      doc.setFontSize(11)
      doc.setTextColor(255, 255, 255)
      doc.text(`PASO ${step.stepNumber}. ${step.title.toUpperCase()}`, margin + 4, stepY + 6.5)

      doc.setFont("helvetica", "normal")
      doc.setFontSize(8)
      doc.setTextColor(191, 219, 254)
      doc.text(`${step.phaseTitle} · ${step.route}`, margin + 4, stepY + 11.5)

      stepY += 17

      // Ficha Dónde / Para qué / Necesita antes
      doc.setFillColor(248, 250, 252)
      doc.setDrawColor(226, 232, 240)
      doc.roundedRect(margin, stepY, contentWidth, 17, 1.5, 1.5, "FD")

      doc.setFont("helvetica", "bold")
      doc.setFontSize(7.5)
      doc.setTextColor(71, 85, 105)
      doc.text("Dónde:", margin + 3, stepY + 4.5)
      doc.setFont("helvetica", "normal")
      doc.setTextColor(15, 23, 42)
      doc.text(step.where, margin + 20, stepY + 4.5, { maxWidth: contentWidth - 24 })

      doc.setFont("helvetica", "bold")
      doc.setTextColor(71, 85, 105)
      doc.text("Para qué:", margin + 3, stepY + 9.5)
      doc.setFont("helvetica", "normal")
      doc.setTextColor(15, 23, 42)
      doc.text(step.purpose, margin + 20, stepY + 9.5, { maxWidth: contentWidth - 24 })

      doc.setFont("helvetica", "bold")
      doc.setTextColor(71, 85, 105)
      doc.text("Antes:", margin + 3, stepY + 14.5)
      doc.setFont("helvetica", "normal")
      doc.setTextColor(15, 23, 42)
      doc.text(step.needsBefore, margin + 20, stepY + 14.5, { maxWidth: contentWidth - 24 })

      stepY += 21

      // Procedimiento paso a paso
      for (const proc of step.procedures) {
        if (proc.title) {
          stepY = ensureSpace(stepY, 8, `Paso ${step.stepNumber}: ${step.title}`)
          doc.setFont("helvetica", "bold")
          doc.setFontSize(8.5)
          doc.setTextColor(37, 99, 235)
          doc.text(proc.title, margin, stepY)
          stepY += 4.5
        }

        proc.items.forEach((item, idx) => {
          const itemLines = doc.splitTextToSize(item, contentWidth - 9)
          const h = itemLines.length * 3.8 + 1.8
          stepY = ensureSpace(stepY, h, `Paso ${step.stepNumber}: ${step.title}`)

          doc.setFont("helvetica", "bold")
          doc.setFontSize(8)
          doc.setTextColor(30, 58, 138)
          doc.text(`${idx + 1}.`, margin + 1, stepY)

          doc.setFont("helvetica", "normal")
          doc.setTextColor(30, 41, 59)
          doc.text(itemLines, margin + 7, stepY)
          stepY += h
        })
        stepY += 2
      }

      // Compruebe
      const chkText = step.checkResult.map((c) => `• ${c}`).join("\n")
      const chkLines = doc.splitTextToSize(chkText, contentWidth - 8)
      const chkBoxH = chkLines.length * 3.8 + 8
      stepY = ensureSpace(stepY, chkBoxH + 3, `Paso ${step.stepNumber}: ${step.title}`)
      doc.setFillColor(236, 253, 245)
      doc.setDrawColor(167, 243, 208)
      doc.roundedRect(margin, stepY, contentWidth, chkBoxH, 1.5, 1.5, "FD")
      doc.setFont("helvetica", "bold")
      doc.setFontSize(8)
      doc.setTextColor(6, 95, 70)
      doc.text("COMPRUEBE:", margin + 4, stepY + 4.5)
      doc.setFont("helvetica", "normal")
      doc.setFontSize(7.5)
      doc.text(chkLines, margin + 4, stepY + 8.5)
      stepY += chkBoxH + 3

      // Tenga en cuenta
      const tipText = step.keepInMind.map((t) => `• ${t}`).join("\n")
      const tipLines = doc.splitTextToSize(tipText, contentWidth - 8)
      const tipBoxH = tipLines.length * 3.8 + 8
      stepY = ensureSpace(stepY, tipBoxH + 3, `Paso ${step.stepNumber}: ${step.title}`)
      doc.setFillColor(255, 251, 235)
      doc.setDrawColor(253, 230, 138)
      doc.roundedRect(margin, stepY, contentWidth, tipBoxH, 1.5, 1.5, "FD")
      doc.setFont("helvetica", "bold")
      doc.setFontSize(8)
      doc.setTextColor(146, 64, 14)
      doc.text("TENGA EN CUENTA:", margin + 4, stepY + 4.5)
      doc.setFont("helvetica", "normal")
      doc.setFontSize(7.5)
      doc.text(tipLines, margin + 4, stepY + 8.5)
      stepY += tipBoxH + 5

      // Capturas del paso (respetando relación de aspecto)
      for (const shot of step.screenshots) {
        const loaded = await loadImageForPdf(shot.imagePath)
        const maxImgW = contentWidth
        const rawH = loaded ? (loaded.height / loaded.width) * maxImgW : 50
        const imgH = Math.min(rawH, 92)
        const imgW = loaded ? (imgH * loaded.width) / loaded.height : maxImgW
        const markersLine = shot.markers.map((m) => `[${m.number}] ${m.label}`).join("   ")
        const markerLines = doc.splitTextToSize(markersLine, contentWidth - 4)
        const blockH = imgH + 10 + markerLines.length * 3.4

        stepY = ensureSpace(stepY, blockH + 4, `Paso ${step.stepNumber} · Capturas`)

        doc.setFont("helvetica", "bold")
        doc.setFontSize(7.5)
        doc.setTextColor(51, 65, 85)
        doc.text(`Captura ${shot.code} — ${shot.title}`, margin, stepY)
        stepY += 3

        if (loaded) {
          const imgX = margin + (contentWidth - imgW) / 2
          doc.setDrawColor(203, 213, 225)
          doc.rect(imgX, stepY, imgW, imgH, "D")
          doc.addImage(loaded.dataUrl, loaded.format, imgX, stepY, imgW, imgH, undefined, "FAST")
          stepY += imgH + 3.5
        } else {
          doc.setFillColor(248, 250, 252)
          doc.setDrawColor(203, 213, 225)
          doc.rect(margin, stepY, contentWidth, 24, "FD")
          doc.setFont("helvetica", "normal")
          doc.setFontSize(7.5)
          doc.text(shot.caption, margin + 4, stepY + 12, { maxWidth: contentWidth - 8 })
          stepY += 27
        }

        if (markerLines.length > 0) {
          doc.setFont("helvetica", "normal")
          doc.setFontSize(7)
          doc.setTextColor(71, 85, 105)
          doc.text(markerLines, margin + 2, stepY)
          stepY += markerLines.length * 3.4 + 4
        }
      }
    }

    // =========================================================================
    // LISTA DE CIERRE IMPRIMIBLE
    // =========================================================================
    let chkY = startNewPage("Lista de cierre")
    doc.setFont("helvetica", "bold")
    doc.setFontSize(14)
    doc.setTextColor(15, 23, 42)
    doc.text("Lista de cierre de la entidad", margin, chkY)
    chkY += 5.5

    doc.setFont("helvetica", "normal")
    doc.setFontSize(8.5)
    doc.setTextColor(71, 85, 105)
    doc.text("Marque cada casilla al finalizar la puesta en marcha de cada entidad con Cuenta SiteCorp.", margin, chkY)
    chkY += 7

    CLOSING_CHECKLIST_ITEMS.forEach((item) => {
      const labelLines = doc.splitTextToSize(`${item.label} (Paso ${item.stepRef})`, contentWidth - 12)
      const detailLines = doc.splitTextToSize(item.detail, contentWidth - 12)
      const rowH = labelLines.length * 3.8 + detailLines.length * 3.4 + 4
      chkY = ensureSpace(chkY, rowH + 2, "Lista de cierre")

      doc.setFillColor(248, 250, 252)
      doc.setDrawColor(226, 232, 240)
      doc.roundedRect(margin, chkY, contentWidth, rowH, 1.5, 1.5, "FD")

      // Casilla vacía dibujada
      doc.setDrawColor(100, 116, 139)
      doc.setFillColor(255, 255, 255)
      doc.rect(margin + 3.5, chkY + 3.2, 4, 4, "FD")

      doc.setFont("helvetica", "bold")
      doc.setFontSize(8)
      doc.setTextColor(15, 23, 42)
      doc.text(labelLines, margin + 10, chkY + 5.8)

      doc.setFont("helvetica", "normal")
      doc.setFontSize(7.2)
      doc.setTextColor(71, 85, 105)
      doc.text(detailLines, margin + 10, chkY + 5.8 + labelLines.length * 3.8)

      chkY += rowH + 2
    })

    // =========================================================================
    // REFERENCIA DE PANTALLAS DE CONSULTA Y OPERACIÓN
    // =========================================================================
    for (const section of activeReferenceSections) {
      let secY = startNewPage(`Referencia: ${section.title}`)

      doc.setFillColor(30, 58, 138)
      doc.roundedRect(margin, secY, contentWidth, 14, 2, 2, "F")
      doc.setFont("helvetica", "bold")
      doc.setFontSize(11)
      doc.setTextColor(255, 255, 255)
      doc.text(section.title.toUpperCase(), margin + 4, secY + 6.5)
      doc.setFont("helvetica", "normal")
      doc.setFontSize(8)
      doc.setTextColor(203, 213, 225)
      doc.text(section.subtitle, margin + 4, secY + 11.5, { maxWidth: contentWidth - 48 })

      if (section.route) {
        doc.setFillColor(255, 255, 255)
        doc.roundedRect(pageWidth - margin - 42, secY + 3.5, 38, 7, 1.5, 1.5, "F")
        doc.setFont("helvetica", "bold")
        doc.setFontSize(7)
        doc.setTextColor(15, 23, 42)
        doc.text(section.route, pageWidth - margin - 23, secY + 8, { align: "center" })
      }
      secY += 18

      doc.setFont("helvetica", "bold")
      doc.setFontSize(8)
      doc.setTextColor(15, 23, 42)
      doc.text("Para qué sirve:", margin, secY)
      doc.setFont("helvetica", "normal")
      const pLines = doc.splitTextToSize(section.purpose, contentWidth - 26)
      doc.text(pLines, margin + 24, secY)
      secY += pLines.length * 3.8 + 4

      if (section.realImagePath) {
        const loaded = await loadImageForPdf(section.realImagePath)
        if (loaded) {
          const imgH = Math.min((loaded.height / loaded.width) * contentWidth, 88)
          const imgW = (imgH * loaded.width) / loaded.height
          const imgX = margin + (contentWidth - imgW) / 2
          doc.setDrawColor(203, 213, 225)
          doc.rect(imgX, secY, imgW, imgH, "D")
          doc.addImage(loaded.dataUrl, loaded.format, imgX, secY, imgW, imgH, undefined, "FAST")
          secY += imgH + 5
        }
      }

      section.workflows.forEach((wf) => {
        secY = ensureSpace(secY, 18, `Referencia: ${section.title}`)
        doc.setFont("helvetica", "bold")
        doc.setFontSize(8.5)
        doc.setTextColor(37, 99, 235)
        doc.text(wf.title, margin, secY)
        secY += 4.5

        wf.steps.forEach((st, idx) => {
          const sLines = doc.splitTextToSize(`${idx + 1}. ${st}`, contentWidth - 6)
          secY = ensureSpace(secY, sLines.length * 3.6 + 2, `Referencia: ${section.title}`)
          doc.setFont("helvetica", "normal")
          doc.setFontSize(7.5)
          doc.setTextColor(30, 41, 59)
          doc.text(sLines, margin + 3, secY)
          secY += sLines.length * 3.6 + 1.5
        })
        secY += 2
      })
    }

    // =========================================================================
    // PÁGINA FINAL: ROLES Y GLOSARIO
    // =========================================================================
    let gY = startNewPage("Roles y Glosario")
    doc.setFont("helvetica", "bold")
    doc.setFontSize(13)
    doc.setTextColor(15, 23, 42)
    doc.text("Roles principales y Glosario", margin, gY)
    gY += 7

    ROLES_MATRIX.forEach((role) => {
      const descLines = doc.splitTextToSize(role.description, contentWidth - 8)
      const h = descLines.length * 3.6 + 9
      gY = ensureSpace(gY, h + 2, "Roles y Glosario")
      doc.setFillColor(248, 250, 252)
      doc.setDrawColor(226, 232, 240)
      doc.roundedRect(margin, gY, contentWidth, h, 1.5, 1.5, "FD")
      doc.setFont("helvetica", "bold")
      doc.setFontSize(8)
      doc.setTextColor(30, 58, 138)
      doc.text(`${role.roleName} (${role.tier})`, margin + 4, gY + 4.5)
      doc.setFont("helvetica", "normal")
      doc.setFontSize(7.5)
      doc.setTextColor(51, 65, 85)
      doc.text(descLines, margin + 4, gY + 8.5)
      gY += h + 2
    })

    gY += 4
    GLOSSARY_TERMS.forEach((gt) => {
      const defLines = doc.splitTextToSize(gt.definition, contentWidth - 8)
      const h = defLines.length * 3.6 + 9
      gY = ensureSpace(gY, h + 2, "Roles y Glosario")
      doc.setFillColor(248, 250, 252)
      doc.setDrawColor(226, 232, 240)
      doc.roundedRect(margin, gY, contentWidth, h, 1.5, 1.5, "FD")
      doc.setFont("helvetica", "bold")
      doc.setFontSize(8)
      doc.setTextColor(30, 58, 138)
      doc.text(gt.term, margin + 4, gY + 4.5)
      doc.setFont("helvetica", "normal")
      doc.setFontSize(7.5)
      doc.setTextColor(51, 65, 85)
      doc.text(defLines, margin + 4, gY + 8.5)
      gY += h + 2
    })

    // Disparo de descarga
    const pdfBlob = doc.output("blob")
    const blobUrl = URL.createObjectURL(pdfBlob)
    const downloadAnchor = document.createElement("a")
    downloadAnchor.href = blobUrl
    downloadAnchor.download = isEntity
      ? `Manual_SiteCorp_Entidad_v${MANUAL_METADATA.version}.pdf`
      : `Manual_SiteCorp_Gestor_v${MANUAL_METADATA.version}.pdf`
    document.body.appendChild(downloadAnchor)
    downloadAnchor.click()
    document.body.removeChild(downloadAnchor)
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10000)
  }
}
