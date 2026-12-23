/**
 * Prototype only: the ground under a look, rendered by one WebGL2 pass (groundShader.ts).
 *
 * It draws on demand and never loops at rest: the light arrives once on load ("first light", 1.4 s),
 * then the canvas redraws only while the scroll, the pointer or a dialog's focus is still easing.
 * Under reduced motion it draws the lit state once. Without WebGL2 the CSS ground stays, and
 * data-lit on <html> fades in its light instead (look-ground.css).
 */
import { onCleanup, onMount } from 'solid-js'
import { installDialogLight } from './dialogLight'
import { GROUND_FRAGMENT, GROUND_VERTEX } from './groundShader'
import styles from './LookGround.module.css'
import { installSurfaceLight } from './surfaceLight'

const LOOK_INDEX: Record<string, number> = { night: 0, dusk: 1, patina: 2, 'patina-light': 3 }
export const FIRST_LIGHT_MS = 1400

/** Start the first light again, from the dark (the switcher's replay). */
export const replayFirstLight = () => window.dispatchEvent(new CustomEvent('tc:replay'))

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

export default function LookGround() {
  let canvas!: HTMLCanvasElement

  onMount(() => {
    onCleanup(installSurfaceLight())
    onCleanup(installDialogLight())
    const root = document.documentElement
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    })
    const fallback = () => {
      root.setAttribute('data-lit', '')
      canvas.style.display = 'none'
    }
    if (!gl) {
      fallback()
      return
    }
    const vs = compile(gl, gl.VERTEX_SHADER, GROUND_VERTEX)
    const fs = compile(gl, gl.FRAGMENT_SHADER, GROUND_FRAGMENT)
    const prog = gl.createProgram()
    if (!vs || !fs || !prog) {
      fallback()
      return
    }
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      fallback()
      return
    }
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
    }

    // What the picture depends on, each easing toward its target.
    let look = -1
    let lightStart = window.performance.now()
    let light = 0
    const scroll = { v: 0, to: 0 }
    const px = { v: 0, to: 0 }
    const py = { v: 0, to: 0 }
    const focus = { x: 0.5, y: 0.5, v: 0, to: 0 }
    let raf = 0
    let last = 0
    let dpr = 1
    let shown = false

    const readLook = () => {
      const id = root.getAttribute('data-look')
      look = id && id in LOOK_INDEX ? LOOK_INDEX[id]! : -1
      canvas.style.display = look < 0 ? 'none' : ''
    }
    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr))
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
    }
    const ease = (s: { v: number; to: number }, dt: number, tau: number) => {
      s.v += (s.to - s.v) * (1 - Math.exp(-dt / tau))
      if (Math.abs(s.to - s.v) < 0.0004) s.v = s.to
      return s.v !== s.to
    }
    const draw = () => {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(U.res, canvas.width, canvas.height)
      gl.uniform1f(U.dpr, dpr)
      gl.uniform1i(U.look, look)
      gl.uniform1f(U.light, light)
      gl.uniform1f(U.scroll, scroll.v)
      gl.uniform2f(U.pointer, px.v, py.v)
      gl.uniform3f(U.focus, focus.x, focus.y, focus.v)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (!shown) {
        shown = true
        canvas.classList.add(styles.shown)
      }
    }
    const frame = (now: number) => {
      raf = 0
      if (document.hidden || look < 0) return
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016)
      last = now
      let moving = false
      if (reduce.matches) {
        light = 1
        scroll.v = scroll.to
        px.v = px.to
        py.v = py.to
        focus.v = focus.to
      } else {
        const t = Math.min(1, (now - lightStart) / FIRST_LIGHT_MS)
        // The light comes up quickly and settles slowly, like an eye adjusting.
        light = 1 - Math.pow(1 - t, 3)
        moving = t < 1
        moving = ease(scroll, dt, 0.35) || moving
        moving = ease(px, dt, 0.7) || moving
        moving = ease(py, dt, 0.7) || moving
        moving = ease(focus, dt, 0.18) || moving
      }
      draw()
      if (moving) kick()
      else last = 0
    }
    const kick = () => {
      if (!raf && !document.hidden) raf = requestAnimationFrame(frame)
    }

    const onScroll = () => {
      const el = document.scrollingElement || root
      const max = Math.max(1, el.scrollHeight - window.innerHeight)
      scroll.to = Math.min(1, Math.max(0, el.scrollTop / max))
      kick()
    }
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      px.to = (e.clientX / window.innerWidth) * 2 - 1
      py.to = (e.clientY / window.innerHeight) * 2 - 1
      kick()
    }
    const onResize = () => {
      size()
      // A resize redraws at once, in the same frame as the layout.
      if (look >= 0 && !document.hidden) draw()
    }
    const onLook = () => {
      readLook()
      size()
      if (look >= 0) draw()
    }
    const onReplay = () => {
      lightStart = window.performance.now()
      light = 0
      kick()
    }
    const onFocus = (e: Event) => {
      const d = (e as CustomEvent<{ x: number; y: number; on: boolean }>).detail
      if (d.on) {
        focus.x = d.x
        focus.y = d.y
      }
      focus.to = d.on ? 1 : 0
      kick()
    }
    const onVisible = () => {
      if (!document.hidden) kick()
    }
    const onLost = (e: Event) => {
      e.preventDefault()
      if (raf) cancelAnimationFrame(raf)
      raf = 0
    }

    const looks = new MutationObserver(onLook)
    looks.observe(root, { attributes: true, attributeFilter: ['data-look'] })
    const ro = new ResizeObserver(onResize)
    ro.observe(canvas)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pointermove', onPointer, { passive: true })
    window.addEventListener('tc:look', onLook)
    window.addEventListener('tc:replay', onReplay)
    window.addEventListener('tc:focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    canvas.addEventListener('webglcontextlost', onLost)

    readLook()
    size()
    onScroll()
    scroll.v = scroll.to
    kick()

    onCleanup(() => {
      if (raf) cancelAnimationFrame(raf)
      looks.disconnect()
      ro.disconnect()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('tc:look', onLook)
      window.removeEventListener('tc:replay', onReplay)
      window.removeEventListener('tc:focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
      canvas.removeEventListener('webglcontextlost', onLost)
    })
  })

  return <canvas ref={canvas} class={styles.ground} aria-hidden="true" data-ground="" />
}
