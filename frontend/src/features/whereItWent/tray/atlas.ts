import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace } from 'three'
import { drawTokenFace } from '../faces'
import type { TokenFaceSpec } from '../faces'

export const ATLAS_GRID = 4
export const ATLAS_CELL = 256
export const ATLAS_SIZE = ATLAS_GRID * ATLAS_CELL // 1024

/**
 * Separable 3-pass box blur over a single-channel Float32 buffer (radius r).
 * Hand-written so Safari works identically without relying on `ctx.filter`.
 */
function boxBlur(src: Float32Array, size: number, radius: number): Float32Array {
  const tmp = new Float32Array(size * size)
  const dst = new Float32Array(size * size)
  const win = radius * 2 + 1

  for (let y = 0; y < size; y++) {
    const row = y * size
    for (let x = 0; x < size; x++) {
      let acc = 0
      for (let k = -radius; k <= radius; k++) {
        const sx = Math.max(0, Math.min(size - 1, x + k))
        acc += src[row + sx]!
      }
      tmp[row + x] = acc / win
    }
  }
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      let acc = 0
      for (let k = -radius; k <= radius; k++) {
        const sy = Math.max(0, Math.min(size - 1, y + k))
        acc += tmp[sy * size + x]!
      }
      dst[y * size + x] = acc / win
    }
  }
  return dst
}

/**
 * Build a 1024x1024 RGBA `CanvasTexture` holding up to 16 token faces (4x4 grid of 256px cells):
 * - R: crisp antialiased icon mask (0 = glass/enamel face, 1 = struck/inlaid icon)
 * - G, B: Sobel relief normal X/Y encoded into [0..255] (128 = flat) for subtle engraved edge light
 * - A: 255
 */
export function buildIconAtlas(faces: readonly TokenFaceSpec[], maxAnisotropy = 4): CanvasTexture {
  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = ATLAS_SIZE
  maskCanvas.height = ATLAS_SIZE
  const mctx = maskCanvas.getContext('2d')

  const outCanvas = document.createElement('canvas')
  outCanvas.width = ATLAS_SIZE
  outCanvas.height = ATLAS_SIZE
  const octx = outCanvas.getContext('2d')

  if (mctx && octx) {
    mctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE)
    const maxFaces = Math.min(faces.length, ATLAS_GRID * ATLAS_GRID)

    for (let idx = 0; idx < maxFaces; idx++) {
      const col = idx % ATLAS_GRID
      const row = Math.floor(idx / ATLAS_GRID)
      const cx = col * ATLAS_CELL + ATLAS_CELL / 2
      const cy = row * ATLAS_CELL + ATLAS_CELL / 2
      // Icon spans 60% of the 50-unit diameter disc -> exact 30-unit icon box with generous gutter.
      const iconBox = ATLAS_CELL * 0.6
      drawTokenFace(mctx, faces[idx]!, cx, cy, iconBox, '#ffffff')
    }

    const img = mctx.getImageData(0, 0, ATLAS_SIZE, ATLAS_SIZE)
    const out = octx.createImageData(ATLAS_SIZE, ATLAS_SIZE)
    const outData = out.data

    // Process each occupied cell independently so cell borders stay clean.
    const cellBuf = new Float32Array(ATLAS_CELL * ATLAS_CELL)

    for (let idx = 0; idx < maxFaces; idx++) {
      const gx = (idx % ATLAS_GRID) * ATLAS_CELL
      const gy = Math.floor(idx / ATLAS_GRID) * ATLAS_CELL

      for (let y = 0; y < ATLAS_CELL; y++) {
        for (let x = 0; x < ATLAS_CELL; x++) {
          const p = ((gy + y) * ATLAS_SIZE + (gx + x)) * 4
          cellBuf[y * ATLAS_CELL + x] = (img.data[p + 3] ?? 0) / 255
        }
      }

      const blurred = boxBlur(cellBuf, ATLAS_CELL, 2)

      for (let y = 0; y < ATLAS_CELL; y++) {
        const ym = Math.max(0, y - 1)
        const yp = Math.min(ATLAS_CELL - 1, y + 1)
        for (let x = 0; x < ATLAS_CELL; x++) {
          const xm = Math.max(0, x - 1)
          const xp = Math.min(ATLAS_CELL - 1, x + 1)

          const tl = blurred[ym * ATLAS_CELL + xm]!
          const tc = blurred[ym * ATLAS_CELL + x]!
          const tr = blurred[ym * ATLAS_CELL + xp]!
          const ml = blurred[y * ATLAS_CELL + xm]!
          const mr = blurred[y * ATLAS_CELL + xp]!
          const bl = blurred[yp * ATLAS_CELL + xm]!
          const bc = blurred[yp * ATLAS_CELL + x]!
          const br = blurred[yp * ATLAS_CELL + xp]!

          const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * 0.5
          const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * 0.5

          const p = ((gy + y) * ATLAS_SIZE + (gx + x)) * 4
          const rawAlpha = cellBuf[y * ATLAS_CELL + x]!
          outData[p] = Math.round(rawAlpha * 255)
          outData[p + 1] = Math.max(0, Math.min(255, Math.round((dx * 0.5 + 0.5) * 255)))
          outData[p + 2] = Math.max(0, Math.min(255, Math.round((-dy * 0.5 + 0.5) * 255)))
          outData[p + 3] = 255
        }
      }
    }

    // Fill unused cells with flat normal (0, 128, 128, 255)
    for (let idx = maxFaces; idx < ATLAS_GRID * ATLAS_GRID; idx++) {
      const gx = (idx % ATLAS_GRID) * ATLAS_CELL
      const gy = Math.floor(idx / ATLAS_GRID) * ATLAS_CELL
      for (let y = 0; y < ATLAS_CELL; y++) {
        for (let x = 0; x < ATLAS_CELL; x++) {
          const p = ((gy + y) * ATLAS_SIZE + (gx + x)) * 4
          outData[p] = 0
          outData[p + 1] = 128
          outData[p + 2] = 128
          outData[p + 3] = 255
        }
      }
    }

    octx.putImageData(out, 0, 0)
  }

  const tex = new CanvasTexture(outCanvas)
  tex.colorSpace = NoColorSpace
  tex.generateMipmaps = true
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.anisotropy = Math.min(maxAnisotropy, 8)
  tex.flipY = false
  tex.needsUpdate = true
  return tex
}
