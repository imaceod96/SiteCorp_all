import { describe, expect, it } from "vitest"
import { buildQrSvgPath, encodeQrMatrix, renderQrSvgMarkup } from "@/shared/lib/qr-code"

function readFormatCopy1(modules: boolean[][]): number {
  let word = 0
  for (let i = 0; i < 15; i++) {
    let bit = false
    if (i < 6) bit = modules[i][8]
    else if (i === 6) bit = modules[7][8]
    else if (i === 7) bit = modules[8][8]
    else if (i === 8) bit = modules[8][7]
    else bit = modules[8][14 - i]
    if (bit) word |= 1 << i
  }
  return word
}

function readFormatCopy2(modules: boolean[][]): number {
  const size = modules.length
  let word = 0
  for (let i = 0; i < 15; i++) {
    const bit = i < 8 ? modules[8][size - 1 - i] : modules[size - 15 + i][8]
    if (bit) word |= 1 << i
  }
  return word
}

describe("Generador propio de códigos QR (ISO/IEC 18004)", () => {
  it("coloca patrones de localización, sincronización, módulo oscuro fijo y bits de formato simétricos", () => {
    const url = "https://sitecorp.cu/registro/9f8e7d6c5b4a32109f8e7d6c5b4a3210"
    const matrix = encodeQrMatrix(url)

    expect(matrix.version).toBeGreaterThanOrEqual(3)
    expect(matrix.size).toBe(matrix.version * 4 + 17)

    // Esquina superior izquierda: patrón de localización 7x7 + separador blanco
    expect(matrix.modules[0][0]).toBe(true)
    expect(matrix.modules[1][1]).toBe(false)
    expect(matrix.modules[3][3]).toBe(true)
    expect(matrix.modules[7][0]).toBe(false)
    expect(matrix.modules[0][7]).toBe(false)

    // Esquina superior derecha e inferior izquierda
    expect(matrix.modules[0][matrix.size - 1]).toBe(true)
    expect(matrix.modules[matrix.size - 1][0]).toBe(true)

    // Patrón de sincronización fila 6 y columna 6
    for (let i = 8; i < matrix.size - 8; i++) {
      expect(matrix.modules[6][i]).toBe(i % 2 === 0)
      expect(matrix.modules[i][6]).toBe(i % 2 === 0)
    }

    // Módulo oscuro fijo ISO/IEC 18004
    expect(matrix.modules[matrix.size - 8][8]).toBe(true)

    // Ambas copias de información de formato coinciden exactamente y representan Nivel M (00)
    const copy1 = readFormatCopy1(matrix.modules)
    const copy2 = readFormatCopy2(matrix.modules)
    expect(copy1).toBe(copy2)

    const unmasked = copy1 ^ 0x5412
    const ecLevelBits = (unmasked >>> 13) & 0b11
    const maskPattern = (unmasked >>> 10) & 0b111
    expect(ecLevelBits).toBe(0b00) // Nivel M
    expect(maskPattern).toBeGreaterThanOrEqual(0)
    expect(maskPattern).toBeLessThanOrEqual(7)
  })

  it("coloca patrones de alineación intermedios sobre la línea de sincronización en Versión 7+", () => {
    const longUrl = `https://app.sitecorp.example.com/registro/${"a".repeat(90)}`
    const matrix = encodeQrMatrix(longUrl)

    expect(matrix.version).toBeGreaterThanOrEqual(7)
    // En Versión 7+, el segundo centro de alineación (6, 22+) cae sobre la fila de sincronización 6:
    // verificamos que su borde oscuro 5x5 alrededor de (6, center) esté presente.
    const center = matrix.version === 7 ? 22 : matrix.version === 8 ? 24 : 26
    expect(matrix.modules[6][center]).toBe(true)
    expect(matrix.modules[4][center - 2]).toBe(true)
    expect(matrix.modules[5][center]).toBe(false)
  })

  it("genera SVG vectorial autónomo sin dependencias ni URLs externas", () => {
    const value = "https://sitecorp.test/registro/abcdef0123456789abcdef0123456789"
    const matrix = encodeQrMatrix(value)
    const path = buildQrSvgPath(matrix, 4)
    expect(path.startsWith("M")).toBe(true)

    const svg = renderQrSvgMarkup(value, { sizePx: 512 })
    expect(svg).toContain("<svg xmlns=\"http://www.w3.org/2000/svg\"")
    expect(svg).toContain("<path d=")
    expect(svg).not.toContain("http://api.qrserver")
    expect(svg).not.toContain("chart.googleapis.com")
  })

  it("soporta texto UTF-8 sin fallar", () => {
    const matrix = encodeQrMatrix("https://sitecorp.cu/registro/entidad-ñ-ó-ú-1234567890123456")
    expect(matrix.size).toBeGreaterThanOrEqual(21)
  })
})
