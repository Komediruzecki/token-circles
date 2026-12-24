/**
 * Prototype only: the ground's render loop, the same in a worker (groundWorker.ts, on an
 * OffscreenCanvas, so the first light never costs the page's main thread a frame) and on the main
 * thread where a browser cannot hand a canvas to a worker.
 *
 * It draws on demand: the light arrives once ("first light", 1.4 s), then the canvas redraws only
 * while the scroll, the pointer or a dialog's focus is still easing toward where it was asked to be.
 *
 * On a fine screen (two or three pixels to a CSS pixel) it draws at MOVING_DPR while something moves
 * and stretches that, then once more with every pixel when it has come to rest: a phone's graphics
 * chip has a quarter of the work a frame, and the picture that stays is sharp.
 */
import { GROUND_FRAGMENT, GROUND_VERTEX } from './groundShader'

export const FIRST_LIGHT_MS = 1400
const MOVING_DPR = 1.5
/** How long nothing has to move before the sharp picture is drawn. */
const REST_MS = 140

/** What the page tells the ground. Every field is optional; only what changed is sent. */
export interface GroundInput {
  look?: number
  size?: { w: number; h: number; dpr: number }
  scroll?: number
  pointer?: { x: number; y: number }
  focus?: { x: number; y: number; on: boolean }
  replay?: boolean
  reduce?: boolean
  visible?: boolean
  /** The month line, in CSS px, when the page has one: the place is composed on it. */
  stage?: { on: boolean; x0: number; y0: number; x1: number; today: number; band: number }
  /** Draw at full light at once (a canvas made ready behind the one on screen). */
  lit?: boolean
  /** The worker's own: draw this look on the canvas behind, or swap the two canvases. */
  prepare?: number
  swap?: boolean
}

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas

interface Clock {
  now: () => number
  frame: (cb: (t: number) => void) => number
  cancel: (id: number) => void
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type)
  if (!sh) return null
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn('ground shader', gl.getShaderInfoLog(sh))
    gl.deleteShader(sh)
    return null
  }
  return sh
}

/** What draws in software calls itself: Chromium's, Mesa's and Windows' renderers. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software/i

function drawsInSoftware(gl: WebGL2RenderingContext): boolean {
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  return SOFTWARE.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))
}

/**
 * Starts the loop on a canvas. Returns null when there is no WebGL2 to draw with, or only one that
 * draws in software. There the page's own frames wait for the ground's: with four processor threads
 * the pointer stood still for three seconds after the page opened, and a press in that time was
 * lost. failIfMajorPerformanceCaveat asks for the same, but SwiftShader started by a flag, as in
 * the browser tests, passes it, so the renderer's name decides.
 */
export function createGroundLoop(
  canvas: AnyCanvas,
  clock: Clock,
  onDraw: (kind: 'first' | 'look') => void
): { input: (m: GroundInput) => void } | null {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true,
  }) as WebGL2RenderingContext | null
  if (!gl) return null
  if (drawsInSoftware(gl)) {
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return null
  }
  const vs = compile(gl, gl.VERTEX_SHADER, GROUND_VERTEX)
  const fs = compile(gl, gl.FRAGMENT_SHADER, GROUND_FRAGMENT)
  const prog = gl.createProgram()
  if (!vs || !fs) return null
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null
  gl.useProgram(prog)
  gl.bindVertexArray(gl.createVertexArray())
  const u = (n: string) => gl.getUniformLocation(prog, n)
  const U = {
    res: u('uRes'),
    dpr: u('uDpr'),
    look: u('uLook'),
    light: u('uLight'),
    scroll: u('uScroll'),
    pointer: u('uPointer'),
    focus: u('uFocus'),
    line: u('uLine'),
    band: u('uBand'),
    stageOn: u('uStageOn'),
    stageBlend: u('uStageBlend'),
  }

  let look = -1
  let dpr = 1
  let reduce = false
  let visible = true
  let lightStart = clock.now()
  let light = 0
  const scroll = { v: 0, to: 0 }
  const px = { v: 0, to: 0 }
  const py = { v: 0, to: 0 }
  const focus = { x: 0.5, y: 0.5, v: 0, to: 0 }
  let raf = 0
  let last = 0
  let drawn = false
  let stage = { on: false, x0: 0, y0: 0, x1: 1, today: 0, band: 0 }
  // How much of the stage's composition shows: all of it while the month line is in view, none
  // once it has scrolled away, eased between.
  const blend = { v: 0, to: 0 }

  const ease = (s: { v: number; to: number }, dt: number, tau: number) => {
    s.v += (s.to - s.v) * (1 - Math.exp(-dt / tau))
    if (Math.abs(s.to - s.v) < 0.0004) s.v = s.to
    return s.v !== s.to
  }
  // The smaller picture drawn while something moves.
  let small: { target: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number } | null = null
  const smallTarget = (w: number, h: number) => {
    if (small?.w === w && small.h === h) return small.target
    const target = small?.target ?? gl.createFramebuffer()
    if (small) gl.deleteTexture(small.tex)
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    small = { target, tex, w, h }
    return target
  }
  let resting: ReturnType<typeof setTimeout> | undefined
  const sharpen = () => {
    clearTimeout(resting)
    if (dpr <= MOVING_DPR) return
    resting = setTimeout(() => {
      if (!raf && visible) draw(true)
    }, REST_MS)
  }
  const draw = (sharp: boolean) => {
    if (look < 0 || !canvas.width) return
    const scale = sharp || dpr <= MOVING_DPR ? 1 : MOVING_DPR / dpr
    const w = Math.round(canvas.width * scale)
    const h = Math.round(canvas.height * scale)
    const target = scale < 1 ? smallTarget(w, h) : null
    gl.bindFramebuffer(gl.FRAMEBUFFER, target)
    gl.viewport(0, 0, w, h)
    gl.uniform2f(U.res, w, h)
    gl.uniform1f(U.dpr, dpr * scale)
    gl.uniform1i(U.look, look)
    gl.uniform1f(U.light, light)
    gl.uniform1f(U.scroll, scroll.v)
    gl.uniform2f(U.pointer, px.v, py.v)
    gl.uniform3f(U.focus, focus.x, focus.y, focus.v)
    gl.uniform4f(U.line, stage.x0, stage.y0, stage.x1, stage.today)
    gl.uniform1f(U.band, stage.band)
    gl.uniform1f(U.stageOn, stage.on || blend.v > 0 ? 1 : 0)
    gl.uniform1f(U.stageBlend, blend.v)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (target) {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null)
      gl.blitFramebuffer(
        0,
        0,
        w,
        h,
        0,
        0,
        canvas.width,
        canvas.height,
        gl.COLOR_BUFFER_BIT,
        gl.LINEAR
      )
      sharpen()
    }
    if (!drawn) {
      drawn = true
      onDraw('first')
    }
  }
  const step = (now: number) => {
    raf = 0
    if (!visible || look < 0) return
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016)
    last = now
    let moving = false
    if (reduce) {
      light = 1
      scroll.v = scroll.to
      px.v = px.to
      py.v = py.to
      focus.v = focus.to
      blend.v = blend.to
    } else {
      const t = Math.min(1, (clock.now() - lightStart) / FIRST_LIGHT_MS)
      // The light comes up quickly and settles slowly, like an eye adjusting.
      light = 1 - Math.pow(1 - t, 3)
      moving = t < 1
      moving = ease(scroll, dt, 0.35) || moving
      moving = ease(px, dt, 0.7) || moving
      moving = ease(py, dt, 0.7) || moving
      moving = ease(focus, dt, 0.18) || moving
      moving = ease(blend, dt, 0.22) || moving
    }
    draw(reduce)
    if (moving) kick()
    else last = 0
  }
  const kick = () => {
    if (!raf && visible) raf = clock.frame(step)
  }

  return {
    input(m: GroundInput) {
      if (m.reduce !== undefined) reduce = m.reduce
      if (m.visible !== undefined) visible = m.visible
      if (m.look !== undefined) look = m.look
      if (m.size) {
        dpr = m.size.dpr
        if (canvas.width !== m.size.w || canvas.height !== m.size.h) {
          canvas.width = m.size.w
          canvas.height = m.size.h
        }
      }
      if (m.scroll !== undefined) {
        scroll.to = m.scroll
        // Before the first picture there is nothing to ease from.
        if (!drawn) scroll.v = m.scroll
      }
      if (m.pointer) {
        px.to = m.pointer.x
        py.to = m.pointer.y
      }
      if (m.focus) {
        if (m.focus.on) {
          focus.x = m.focus.x
          focus.y = m.focus.y
        }
        focus.to = m.focus.on ? 1 : 0
      }
      // Off the stage, and staying off it: nothing about the place has changed.
      const away = m.stage && !m.stage.on && !stage.on && blend.v === 0 && drawn && !m.lit
      // The stage moves with the page: it is drawn where it is now, at once.
      if (m.stage && !away) {
        // A line that is out of view hands over to the place's own composition.
        if (m.stage.on) stage = m.stage
        else stage = { ...stage, on: false }
        blend.to = m.stage.on ? Math.min(1, Math.max(0, (m.stage.y0 + 120) / 180)) : 0
        if (!drawn || m.lit) blend.v = blend.to
        if (visible && drawn) draw(reduce)
      }
      if (m.lit) {
        lightStart = clock.now() - FIRST_LIGHT_MS
        light = 1
      }
      if (m.replay) {
        lightStart = clock.now()
        light = 0
      }
      // A new size or look is drawn at once, in the same frame; the rest eases on the clock.
      if ((m.size || m.look !== undefined) && visible) draw(true)
      if (m.look !== undefined && drawn) onDraw('look')
      if (Object.keys(m).some((k) => k !== 'stage') || !away) kick()
    },
  }
}
