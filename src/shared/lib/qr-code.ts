/**
 * Generador propio de códigos QR (ISO/IEC 18004, modo Byte, corrección de errores Nivel M).
 *
 * Implementación 100% local en TypeScript sin APIs externas ni dependencias de terceros:
 * calcula la matriz QR, coloca patrones de localización/sincronización/alineación,
 * genera los bloques Reed-Solomon sobre GF(256), evalúa las 8 máscaras oficiales y
 * construye un SVG vectorial único (`<path>`) exportable también a PNG mediante canvas.
 */

export interface QrMatrix {
  version: number
  size: number
  modules: boolean[][]
}

interface VersionEcSpec {
  version: number
  totalDataCodewords: number
  ecCodewordsPerBlock: number
  group1Blocks: number
  group1DataCodewords: number
  group2Blocks: number
  group2DataCodewords: number
  alignmentCenters: number[]
  remainderBits: number
}

// Tabla oficial ISO/IEC 18004 (Versiones 1..15, Nivel de corrección M).
// Capacidad máxima en modo Byte: hasta 412 bytes (suficiente para cualquier URL larga).
const VERSION_SPECS_M: VersionEcSpec[] = [
  { version: 1, totalDataCodewords: 16, ecCodewordsPerBlock: 10, group1Blocks: 1, group1DataCodewords: 16, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [], remainderBits: 0 },
  { version: 2, totalDataCodewords: 28, ecCodewordsPerBlock: 16, group1Blocks: 1, group1DataCodewords: 28, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 18], remainderBits: 7 },
  { version: 3, totalDataCodewords: 44, ecCodewordsPerBlock: 26, group1Blocks: 1, group1DataCodewords: 44, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 22], remainderBits: 7 },
  { version: 4, totalDataCodewords: 64, ecCodewordsPerBlock: 18, group1Blocks: 2, group1DataCodewords: 32, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 26], remainderBits: 7 },
  { version: 5, totalDataCodewords: 86, ecCodewordsPerBlock: 24, group1Blocks: 2, group1DataCodewords: 43, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 30], remainderBits: 7 },
  { version: 6, totalDataCodewords: 108, ecCodewordsPerBlock: 16, group1Blocks: 4, group1DataCodewords: 27, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 34], remainderBits: 7 },
  { version: 7, totalDataCodewords: 124, ecCodewordsPerBlock: 18, group1Blocks: 4, group1DataCodewords: 31, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 22, 38], remainderBits: 0 },
  { version: 8, totalDataCodewords: 154, ecCodewordsPerBlock: 22, group1Blocks: 2, group1DataCodewords: 38, group2Blocks: 2, group2DataCodewords: 39, alignmentCenters: [6, 24, 42], remainderBits: 0 },
  { version: 9, totalDataCodewords: 182, ecCodewordsPerBlock: 22, group1Blocks: 3, group1DataCodewords: 36, group2Blocks: 2, group2DataCodewords: 37, alignmentCenters: [6, 26, 46], remainderBits: 0 },
  { version: 10, totalDataCodewords: 216, ecCodewordsPerBlock: 26, group1Blocks: 4, group1DataCodewords: 43, group2Blocks: 1, group2DataCodewords: 44, alignmentCenters: [6, 28, 50], remainderBits: 0 },
  { version: 11, totalDataCodewords: 254, ecCodewordsPerBlock: 30, group1Blocks: 1, group1DataCodewords: 50, group2Blocks: 4, group2DataCodewords: 51, alignmentCenters: [6, 30, 54], remainderBits: 0 },
  { version: 12, totalDataCodewords: 290, ecCodewordsPerBlock: 22, group1Blocks: 6, group1DataCodewords: 36, group2Blocks: 2, group2DataCodewords: 37, alignmentCenters: [6, 32, 58], remainderBits: 0 },
  { version: 13, totalDataCodewords: 334, ecCodewordsPerBlock: 22, group1Blocks: 8, group1DataCodewords: 37, group2Blocks: 1, group2DataCodewords: 38, alignmentCenters: [6, 34, 62], remainderBits: 0 },
  { version: 14, totalDataCodewords: 365, ecCodewordsPerBlock: 24, group1Blocks: 4, group1DataCodewords: 40, group2Blocks: 5, group2DataCodewords: 41, alignmentCenters: [6, 26, 46, 66], remainderBits: 3 },
  { version: 15, totalDataCodewords: 415, ecCodewordsPerBlock: 24, group1Blocks: 5, group1DataCodewords: 41, group2Blocks: 5, group2DataCodewords: 42, alignmentCenters: [6, 26, 48, 70], remainderBits: 3 },
]

// Tablas de exponenciación y logaritmo en GF(256) con polinomio primitivo 0x11d.
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)

function initGaloisTables(): void {
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) {
      x ^= 0x11d
    }
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]
  }
}

initGaloisTables()

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function buildRsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1])
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1)
    const factor = GF_EXP[i]
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], factor)
    }
    poly = next
  }
  return poly
}

function computeRsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = buildRsGenerator(ecCount)
  const buffer = new Uint8Array(data.length + ecCount)
  buffer.set(data, 0)

  for (let i = 0; i < data.length; i++) {
    const lead = buffer[i]
    if (lead === 0) continue
    for (let j = 0; j < gen.length; j++) {
      buffer[i + j] ^= gfMul(gen[j], lead)
    }
  }

  return buffer.slice(data.length)
}

function selectVersionSpec(byteLength: number): VersionEcSpec {
  for (const spec of VERSION_SPECS_M) {
    const charCountBits = spec.version <= 9 ? 8 : 16
    const requiredBits = 4 + charCountBits + byteLength * 8
    const capacityBits = spec.totalDataCodewords * 8
    if (requiredBits <= capacityBits) {
      return spec
    }
  }
  throw new Error("El contenido excede la capacidad máxima soportada por el generador QR.")
}

function pushBits(bits: number[], value: number, count: number): void {
  for (let i = count - 1; i >= 0; i--) {
    bits.push((value >>> i) & 1)
  }
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionEcSpec): Uint8Array {
  const bits: number[] = []
  const charCountBits = spec.version <= 9 ? 8 : 16

  // Indicador de modo Byte (0100) + longitud + bytes
  pushBits(bits, 0b0100, 4)
  pushBits(bits, bytes.length, charCountBits)
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bits, bytes[i], 8)
  }

  const maxBits = spec.totalDataCodewords * 8
  const terminatorLen = Math.min(4, maxBits - bits.length)
  for (let i = 0; i < terminatorLen; i++) {
    bits.push(0)
  }
  while (bits.length % 8 !== 0) {
    bits.push(0)
  }

  const codewords = new Uint8Array(spec.totalDataCodewords)
  let cwIndex = 0
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0
    for (let b = 0; b < 8; b++) {
      byte = (byte << 1) | bits[i + b]
    }
    codewords[cwIndex++] = byte
  }

  const padBytes = [0xec, 0x11]
  let padIdx = 0
  while (cwIndex < spec.totalDataCodewords) {
    codewords[cwIndex++] = padBytes[padIdx % 2]
    padIdx++
  }

  return codewords
}

function interleaveBlocks(dataCodewords: Uint8Array, spec: VersionEcSpec): number[] {
  const dataBlocks: Uint8Array[] = []
  const ecBlocks: Uint8Array[] = []

  let offset = 0
  for (let i = 0; i < spec.group1Blocks; i++) {
    const block = dataCodewords.slice(offset, offset + spec.group1DataCodewords)
    dataBlocks.push(block)
    ecBlocks.push(computeRsRemainder(block, spec.ecCodewordsPerBlock))
    offset += spec.group1DataCodewords
  }
  for (let i = 0; i < spec.group2Blocks; i++) {
    const block = dataCodewords.slice(offset, offset + spec.group2DataCodewords)
    dataBlocks.push(block)
    ecBlocks.push(computeRsRemainder(block, spec.ecCodewordsPerBlock))
    offset += spec.group2DataCodewords
  }

  const resultBits: number[] = []
  const maxDataLen = Math.max(spec.group1DataCodewords, spec.group2DataCodewords)

  for (let col = 0; col < maxDataLen; col++) {
    for (let b = 0; b < dataBlocks.length; b++) {
      if (col < dataBlocks[b].length) {
        pushBits(resultBits, dataBlocks[b][col], 8)
      }
    }
  }
  for (let col = 0; col < spec.ecCodewordsPerBlock; col++) {
    for (let b = 0; b < ecBlocks.length; b++) {
      pushBits(resultBits, ecBlocks[b][col], 8)
    }
  }
  for (let i = 0; i < spec.remainderBits; i++) {
    resultBits.push(0)
  }

  return resultBits
}

function placeFinderPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  top: number,
  left: number
): void {
  const size = modules.length
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = top + dr
      const c = left + dc
      if (r < 0 || r >= size || c < 0 || c >= size) continue

      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6
      const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4

      modules[r][c] = inOuter && (onBorder || inCenter)
      isFunction[r][c] = true
    }
  }
}

function placeAlignmentPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number
): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const r = centerRow + dr
      const c = centerCol + dc
      const dist = Math.max(Math.abs(dr), Math.abs(dc))
      modules[r][c] = dist === 2 || dist === 0
      isFunction[r][c] = true
    }
  }
}

function computeFormatBits(ecLevelBits: number, maskPattern: number): number {
  const data = (ecLevelBits << 3) | maskPattern
  let rem = data
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ (((rem >>> 9) & 1) * 0x537)
  }
  const combined = ((data << 10) | rem) ^ 0x5412
  return combined
}

function computeVersionBits(version: number): number {
  let rem = version
  for (let i = 0; i < 12; i++) {
    rem = (rem << 1) ^ (((rem >>> 11) & 1) * 0x1f25)
  }
  return (version << 12) | rem
}

function applyFormatAndVersionInfo(
  modules: boolean[][],
  isFunction: boolean[][],
  version: number,
  maskPattern: number
): void {
  const size = modules.length
  // EC Level M = 00 en el estándar ISO/IEC 18004
  const formatBits = computeFormatBits(0b00, maskPattern)

  for (let i = 0; i < 15; i++) {
    const bit = ((formatBits >>> i) & 1) === 1

    // Copia 1 alrededor del patrón superior izquierdo (MSB en (8, 0) hasta LSB en (0, 8))
    if (i < 6) {
      modules[i][8] = bit
      isFunction[i][8] = true
    } else if (i === 6) {
      modules[7][8] = bit
      isFunction[7][8] = true
    } else if (i === 7) {
      modules[8][8] = bit
      isFunction[8][8] = true
    } else if (i === 8) {
      modules[8][7] = bit
      isFunction[8][7] = true
    } else {
      modules[8][14 - i] = bit
      isFunction[8][14 - i] = true
    }

    // Copia 2 dividida entre esquina superior derecha (LSB..7) e inferior izquierda (8..MSB)
    if (i < 8) {
      modules[8][size - 1 - i] = bit
      isFunction[8][size - 1 - i] = true
    } else {
      modules[size - 15 + i][8] = bit
      isFunction[size - 15 + i][8] = true
    }
  }

  // Módulo oscuro fijo
  modules[size - 8][8] = true
  isFunction[size - 8][8] = true

  if (version >= 7) {
    const versionBits = computeVersionBits(version)
    for (let i = 0; i < 18; i++) {
      const bit = ((versionBits >>> i) & 1) === 1
      const a = Math.floor(i / 3)
      const b = (i % 3) + size - 11
      modules[a][b] = bit
      isFunction[a][b] = true
      modules[b][a] = bit
      isFunction[b][a] = true
    }
  }
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0
    case 1:
      return r % 2 === 0
    case 2:
      return c % 3 === 0
    case 3:
      return (r + c) % 3 === 0
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    default:
      return false
  }
}

function scorePenalty(modules: boolean[][]): number {
  const size = modules.length
  let penalty = 0

  // Regla N1: secuencias consecutivas de >= 5 módulos iguales en filas y columnas
  for (let r = 0; r < size; r++) {
    let runColor = modules[r][0]
    let runLen = 1
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen++
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5)
        runColor = modules[r][c]
        runLen = 1
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5)
  }

  for (let c = 0; c < size; c++) {
    let runColor = modules[0][c]
    let runLen = 1
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen++
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5)
        runColor = modules[r][c]
        runLen = 1
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5)
  }

  // Regla N2: bloques de 2x2 del mismo color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const color = modules[r][c]
      if (
        modules[r][c + 1] === color &&
        modules[r + 1][c] === color &&
        modules[r + 1][c + 1] === color
      ) {
        penalty += 3
      }
    }
  }

  // Regla N3: patrón 1:1:3:1:1 rodeado de 4 módulos claros
  const matchesPattern = (line: boolean[], start: number): boolean => {
    const p1 = [true, false, true, true, true, false, true, false, false, false, false]
    const p2 = [false, false, false, false, true, false, true, true, true, false, true]
    let m1 = true
    let m2 = true
    for (let i = 0; i < 11; i++) {
      if (line[start + i] !== p1[i]) m1 = false
      if (line[start + i] !== p2[i]) m2 = false
    }
    return m1 || m2
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      if (matchesPattern(modules[r], c)) penalty += 40
    }
  }
  for (let c = 0; c < size; c++) {
    const colLine = Array.from({ length: size }, (_, r) => modules[r][c])
    for (let r = 0; r <= size - 11; r++) {
      if (matchesPattern(colLine, r)) penalty += 40
    }
  }

  // Regla N4: proporción de módulos oscuros respecto al 50%
  let darkCount = 0
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) darkCount++
    }
  }
  const total = size * size
  const percent = (darkCount * 100) / total
  const prevMultiple = Math.floor(Math.abs(percent - 50) / 5) * 5
  const nextMultiple = Math.ceil(Math.abs(percent - 50) / 5) * 5
  penalty += Math.min(prevMultiple, nextMultiple) * 2

  return penalty
}

/** Genera la matriz booleana del código QR para cualquier texto/URL UTF-8. */
export function encodeQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text)
  const spec = selectVersionSpec(bytes.length)
  const size = spec.version * 4 + 17

  const baseModules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false))
  const isFunction: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false))

  // Patrones de localización
  placeFinderPattern(baseModules, isFunction, 0, 0)
  placeFinderPattern(baseModules, isFunction, 0, size - 7)
  placeFinderPattern(baseModules, isFunction, size - 7, 0)

  // Patrones de sincronización (timing)
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0
    if (!isFunction[6][i]) {
      baseModules[6][i] = dark
      isFunction[6][i] = true
    }
    if (!isFunction[i][6]) {
      baseModules[i][6] = dark
      isFunction[i][6] = true
    }
  }

  // Patrones de alineación (omitiendo las 3 esquinas ocupadas por patrones de localización)
  const centers = spec.alignmentCenters
  const maxCenterIdx = centers.length - 1
  for (let ri = 0; ri < centers.length; ri++) {
    for (let ci = 0; ci < centers.length; ci++) {
      const isFinderCorner =
        (ri === 0 && ci === 0) ||
        (ri === 0 && ci === maxCenterIdx) ||
        (ri === maxCenterIdx && ci === 0)
      if (isFinderCorner) continue
      placeAlignmentPattern(baseModules, isFunction, centers[ri], centers[ci])
    }
  }

  // Reservar áreas de formato y versión antes de colocar los datos
  applyFormatAndVersionInfo(baseModules, isFunction, spec.version, 0)

  // Colocación zig-zag de bits de datos + corrección
  const dataCodewords = encodeDataCodewords(bytes, spec)
  const bitStream = interleaveBlocks(dataCodewords, spec)

  let bitIdx = 0
  let upward = true
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step
      for (let offset = 0; offset < 2; offset++) {
        const c = rightCol - offset
        if (!isFunction[r][c]) {
          const bit = bitIdx < bitStream.length ? bitStream[bitIdx] === 1 : false
          baseModules[r][c] = bit
          bitIdx++
        }
      }
    }
    upward = !upward
  }

  // Selección de máscara óptima entre las 8 oficiales
  let bestPenalty = Number.POSITIVE_INFINITY
  let bestModules: boolean[][] = baseModules

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.map((row, r) =>
      row.map((val, c) => (isFunction[r][c] ? val : maskCondition(mask, r, c) ? !val : val))
    )
    applyFormatAndVersionInfo(candidate, isFunction, spec.version, mask)
    const penalty = scorePenalty(candidate)
    if (penalty < bestPenalty) {
      bestPenalty = penalty
      bestModules = candidate
    }
  }

  return {
    version: spec.version,
    size,
    modules: bestModules,
  }
}

/** Construye una ruta SVG única para todos los módulos oscuros del código QR. */
export function buildQrSvgPath(matrix: QrMatrix, quietZone = 4): string {
  const parts: string[] = []
  for (let r = 0; r < matrix.size; r++) {
    for (let c = 0; c < matrix.size; c++) {
      if (matrix.modules[r][c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`)
      }
    }
  }
  return parts.join("")
}

/** Genera un documento SVG autónomo y nítido listo para visualizar o descargar. */
export function renderQrSvgMarkup(
  text: string,
  options?: {
    sizePx?: number
    quietZone?: number
    foreground?: string
    background?: string
  }
): string {
  const quietZone = options?.quietZone ?? 4
  const sizePx = options?.sizePx ?? 512
  const foreground = options?.foreground ?? "#111827"
  const background = options?.background ?? "#FFFFFF"

  const matrix = encodeQrMatrix(text)
  const viewBoxSize = matrix.size + quietZone * 2
  const pathData = buildQrSvgPath(matrix, quietZone)

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewBoxSize} ${viewBoxSize}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" role="img" aria-label="Código QR de registro">`,
    `<rect width="${viewBoxSize}" height="${viewBoxSize}" fill="${background}" />`,
    `<path d="${pathData}" fill="${foreground}" />`,
    `</svg>`,
  ].join("")
}

/** Convierte la matriz del QR propio a una imagen PNG de alta resolución (sin servicios externos). */
export async function renderQrPngBlob(
  text: string,
  options?: {
    sizePx?: number
    quietZone?: number
    foreground?: string
    background?: string
  }
): Promise<Blob> {
  const quietZone = options?.quietZone ?? 4
  const targetPx = options?.sizePx ?? 1024
  const foreground = options?.foreground ?? "#111827"
  const background = options?.background ?? "#FFFFFF"

  const matrix = encodeQrMatrix(text)
  const totalModules = matrix.size + quietZone * 2
  const scale = Math.max(4, Math.floor(targetPx / totalModules))
  const canvasPx = totalModules * scale

  const canvas = document.createElement("canvas")
  canvas.width = canvasPx
  canvas.height = canvasPx
  const ctx = canvas.getContext("2d")
  if (!ctx) {
    throw new Error("No se pudo inicializar el lienzo para exportar el código QR.")
  }

  ctx.fillStyle = background
  ctx.fillRect(0, 0, canvasPx, canvasPx)

  ctx.fillStyle = foreground
  for (let r = 0; r < matrix.size; r++) {
    for (let c = 0; c < matrix.size; c++) {
      if (matrix.modules[r][c]) {
        ctx.fillRect((c + quietZone) * scale, (r + quietZone) * scale, scale, scale)
      }
    }
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("No se pudo generar el archivo PNG del código QR."))
        return
      }
      resolve(blob)
    }, "image/png")
  })
}
