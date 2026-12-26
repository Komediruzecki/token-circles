/**
 * Immediate 2D canvas painter for In the Jar glass tokens: serves first paint (< 16 ms)
 * and browsers without WebGL. Ported line by line from `REF/flat.js` with zero `three` import.
 */
import { GLASS_LOOKS, hexToLinearRgb, linearRgbToCss, oklabMixLinear } from './looks'
import { JAR, JAR_COS, JAR_SIN, JAR_WIN } from './plan'
import type { ThemeId } from '../../../core/themes'
import type { LinearRgb3 } from './looks'
import type { ColumnFrame, ColumnRenderer } from './types'

const TAU = Math.PI * 2

const ACROSS_LIGHT: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0.05, 0.34],
  [0.1, 0.1, 0.62],
  [0.42, 0.04, 0.6],
  [0.74, 0, 0.4],
  [0.93, 0, 0.24],
  [1, 0.04, 0.3],
]

const ACROSS_DARK: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0.1, 0.75],
  [0.06, 0.42, 0.95],
  [0.2, 0.02, 0.86],
  [0.5, 0, 0.62],
  [0.78, 0.01, 0.4],
  [0.93, 0.1, 0.5],
  [1, 0.03, 0.35],
]

const FOOT_STOPS: ReadonlyArray<readonly [number, number]> = [
  [0, 0.5],
  [0.08, 0.85],
  [0.4, 0.35],
  [0.8, 0.25],
  [1, 0.6],
]

const WALL_STOPS_DARK: ReadonlyArray<readonly [number, number]> = [
  [0, 0.42],
  [0.035, 0.1],
  [0.1, 0],
  [0.9, 0],
  [0.965, 0.1],
  [1, 0.42],
]

const WALL_STOPS_LIGHT: ReadonlyArray<readonly [number, number]> = [
  [0, 0.3],
  [0.035, 0.1],
  [0.1, 0],
  [0.9, 0],
  [0.965, 0.1],
  [1, 0.3],
]

const FOOT_PAPER_BASE = hexToLinearRgb('#d9cfbd')
const FOOT_PAPER_TOP = hexToLinearRgb('#f1eadd')
const LIGHT_PAPER_FACE = hexToLinearRgb('#faf6ee')
const LIGHT_WALL_INK = hexToLinearRgb('#8d7f6c')

function scaleRgb(v: LinearRgb3, s: number): LinearRgb3 {
  return [v[0] * s, v[1] * s, v[2] * s]
}

function addRgb(a: LinearRgb3, b: LinearRgb3): LinearRgb3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

function clampRgb(v: LinearRgb3): LinearRgb3 {
  return [
    Math.min(1, Math.max(0.004, v[0])),
    Math.min(1, Math.max(0.004, v[1])),
    Math.min(1, Math.max(0.004, v[2])),
  ]
}

export function createFlatColumnRenderer(initialTheme: ThemeId): ColumnRenderer {
  const canvas = document.createElement('canvas')
  let currentLook: ThemeId = initialTheme

  const draw = (frame: ColumnFrame, pxPerUnit: number): CanvasImageSource => {
    currentLook = frame.look
    const G = GLASS_LOOKS[currentLook]
    const pose = frame.pose
    const k = Math.max(0.15, pxPerUnit)
    const w = Math.max(1, Math.round(JAR_WIN.w * k))
    const h = Math.max(1, Math.round(JAR_WIN.h(pose.h) * k))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const g = canvas.getContext('2d')
    if (!g) return canvas

    g.clearRect(0, 0, w, h)

    const young = hexToLinearRgb(G.young)
    const old = hexToLinearRgb(G.old)
    const warm = hexToLinearRgb(G.warm)
    const lamp = hexToLinearRgb(G.lamp)
    const card = hexToLinearRgb(G.card)
    const s = Math.sign(G.toward[0]) || 1
    const across = G.light ? ACROSS_LIGHT : ACROSS_DARK

    const cx = w / 2
    const foot = h - JAR_WIN.below * k
    const R = JAR.tokenR * k
    const half = (pose.thick * (G.light ? 1 : 0.88) * JAR_COS * k) / 2
    const Y = (yUnits: number) => foot - yUnits * JAR_COS * k

    const slab = (x: number, y: number, r: number, hh: number, fill: string | CanvasGradient) => {
      g.fillStyle = fill
      g.beginPath()
      g.ellipse(x, y - hh, r, r * JAR_SIN, 0, Math.PI, 0, true)
      g.ellipse(x, y + hh, r, r * JAR_SIN, 0, 0, Math.PI)
      g.closePath()
      g.fill()
    }

    // Glass foot slab
    const foots = g.createLinearGradient(cx - 96 * k, 0, cx + 96 * k, 0)
    for (const [t, a] of FOOT_STOPS) {
      foots.addColorStop(
        s > 0 ? t : 1 - t,
        linearRgbToCss(G.light ? FOOT_PAPER_BASE : scaleRgb(lamp, a * 0.55))
      )
    }
    slab(cx, Y(6.5), 96 * k, 5 * JAR_COS * k, foots)

    g.fillStyle = linearRgbToCss(G.light ? FOOT_PAPER_TOP : scaleRgb(card, 1.6))
    g.beginPath()
    g.ellipse(cx, Y(11.5), 95 * k, 95 * JAR_SIN * k, 0, 0, TAU)
    g.fill()

    // Tokens drawn bottom-to-top
    const list = pose.tokens.filter((t) => t.alpha > 0.004).sort((a, b) => a.y - b.y)

    for (let i = 0; i < list.length; i++) {
      const t = list[i]!
      let own = oklabMixLinear(young, old, Math.pow(t.age, 0.75))
      if (G.light) {
        own = clampRgb([
          Math.pow(own[0], 1.7) * 1.45,
          Math.pow(own[1], 1.25) * 1.45,
          Math.pow(own[2], 1.5) * 1.45,
        ])
      }
      const c = t.warm > 0.001 ? oklabMixLinear(own, warm, t.warm) : own
      const lit = Math.min(1.35, 0.72 + 0.34 * (1 - t.age) + 0.25 * (t.hold - 1) + 0.2 * t.warm)
      const x = cx + t.x * k
      const y = Y(t.y)
      const add = t.spill * G.spill * 0.22

      const gr = g.createLinearGradient(x - R, 0, x + R, 0)
      for (const [at, lAmt, body] of across) {
        const col = addRgb(
          addRgb(scaleRgb(c, body * lit), scaleRgb(lamp, lAmt * 0.8)),
          scaleRgb(warm, add)
        )
        gr.addColorStop(s > 0 ? at : 1 - at, linearRgbToCss(col))
      }

      g.globalAlpha = t.alpha
      slab(x, y, R, half, gr)

      const under = list[i - 1]
      const drawSeam = (dy: number, ink: string, lw: number) => {
        g.strokeStyle = ink
        g.lineWidth = lw
        g.beginPath()
        g.ellipse(x, y + half + dy, R, R * JAR_SIN, 0, 0.02, Math.PI - 0.02)
        g.stroke()
      }
      if (G.light && under && t.y - under.y < pose.thick * 1.3) {
        const z = Math.max(0.8, pose.thick * 0.13 * k)
        drawSeam(z * 0.9, linearRgbToCss(lamp, 0.55), z * 0.8)
        drawSeam(0, linearRgbToCss(scaleRgb(c, 0.16), 0.8), z)
      }

      const next = list[i + 1]
      const open = !next || next.y - t.y > pose.thick * 1.3
      if (open) {
        const faceGrad = g.createRadialGradient(x - 0.3 * R * s, y - half, 0, x, y - half, R)
        const faceStop = (k0: number, k1: number, lAmt: number) =>
          linearRgbToCss(
            addRgb(
              scaleRgb(c, k0 + k1 * t.warm),
              scaleRgb(G.light ? LIGHT_PAPER_FACE : lamp, lAmt * t.warm)
            )
          )
        faceGrad.addColorStop(0, G.light ? faceStop(0.8, 0.2, 0.12) : faceStop(0.46, 0.42, 0.06))
        faceGrad.addColorStop(1, G.light ? faceStop(0.66, 0.16, 0.1) : faceStop(0.26, 0.46, 0.05))
        g.fillStyle = faceGrad
        g.beginPath()
        g.ellipse(x, y - half, R * 0.985, R * 0.985 * JAR_SIN, 0, 0, TAU)
        g.fill()

        g.strokeStyle = linearRgbToCss(lamp, G.light ? 0.5 : 0.35)
        g.lineWidth = Math.max(0.75, 0.5 * k)
        g.stroke()

        if (t.etched > 0.5) {
          g.save()
          g.translate(x, y - half)
          g.scale(R, R * JAR_SIN)
          const inkRgb = G.light
            ? addRgb(scaleRgb(c, 0.42 + 0.14 * t.warm), scaleRgb(lamp, 0.05 * t.warm))
            : addRgb(c, scaleRgb(lamp, 0.3 * t.warm))
          const ink = linearRgbToCss(inkRgb)
          g.strokeStyle = ink
          g.fillStyle = ink
          g.lineWidth = 0.058
          g.beginPath()
          g.arc(0, 0, 0.76, 0, TAU)
          g.stroke()
          g.lineWidth = 0.072
          g.beginPath()
          g.arc(0, 0, 0.513, -1.4224 + 0.56, -1.4224 - 0.56 + TAU)
          g.stroke()
          g.beginPath()
          g.arc(0, 0, 0.215, 0, TAU)
          g.fill()
          g.beginPath()
          g.arc(0.534, -0.555, 0.092, 0, TAU)
          g.fill()
          g.restore()
        }
      } else if (!G.light) {
        g.strokeStyle = linearRgbToCss(scaleRgb(card, 0.35), 0.55)
        g.lineWidth = Math.max(0.6, pose.thick * 0.14 * k)
        g.beginPath()
        g.ellipse(x, y - half, R, R * JAR_SIN, 0, 0, Math.PI)
        g.stroke()
      }
      g.globalAlpha = 1
    }

    // Inter-year & goal orbit lines (goal line uses high-contrast #645343 in Patina light)
    const lightGoalInk = hexToLinearRgb('#645343')
    for (const o of pose.orbits) {
      const isLightGoal = Boolean(o.isGoal && G.light)
      const ink = isLightGoal ? lightGoalInk : lamp
      const gr = g.createLinearGradient(cx - 93 * k, 0, cx + 93 * k, 0)
      gr.addColorStop(s > 0 ? 0 : 1, linearRgbToCss(ink, (isLightGoal ? 0.84 : 0.35) * o.alpha))
      gr.addColorStop(s > 0 ? 1 : 0, linearRgbToCss(ink, (isLightGoal ? 0.98 : 0.95) * o.alpha))
      g.strokeStyle = gr
      g.lineWidth = isLightGoal ? Math.max(1.4, 1.5 * k * 0.65) : Math.max(0.9, 1.24 * k * 0.6)
      g.beginPath()
      g.ellipse(cx, Y(o.y), JAR.orbitR * k, JAR.orbitR * JAR_SIN * k, 0, -0.15, Math.PI + 0.15)
      g.stroke()
    }

    // Cylinder limb lines & vertical soft window reflections
    const top = Y(pose.h) + 12 * k
    const wall = g.createLinearGradient(cx - 100 * k, 0, cx + 100 * k, 0)
    const wallInk = G.light ? LIGHT_WALL_INK : lamp
    for (const [at, a] of G.light ? WALL_STOPS_LIGHT : WALL_STOPS_DARK) {
      wall.addColorStop(at, linearRgbToCss(wallInk, a))
    }
    g.fillStyle = wall
    g.fillRect(cx - 100 * k, Y(pose.h), 200 * k, foot - Y(pose.h))

    const paintWin = (at: number, wd: number, a: number) => {
      const wx = cx + s * 100 * k * at
      const wb = Y(16)
      const gr = g.createLinearGradient(0, top, 0, wb)
      gr.addColorStop(0, linearRgbToCss(lamp, 0))
      gr.addColorStop(0.14, linearRgbToCss(lamp, a))
      gr.addColorStop(0.86, linearRgbToCss(lamp, a))
      gr.addColorStop(1, linearRgbToCss(lamp, 0))
      g.fillStyle = gr
      g.fillRect(wx - (wd * k) / 2, top, wd * k, wb - top)
    }
    paintWin(0.58, 9, G.light ? 0.62 : 0.3)
    paintWin(0.69, 2, G.light ? 0.45 : 0.24)
    paintWin(-0.83, 3, G.light ? 0.4 : 0.2)

    return canvas
  }

  return {
    kind: 'flat',
    draw,
    setLook(look: ThemeId) {
      currentLook = look
    },
    dispose() {
      canvas.width = 0
      canvas.height = 0
    },
  }
}
