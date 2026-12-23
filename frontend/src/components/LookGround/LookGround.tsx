/**
 * Prototype only: the ground under a look, rendered by one WebGL2 pass (groundShader.ts).
 *
 * Where the browser allows it the canvas is handed to a worker (groundWorker.ts), so the ground's
 * first light and its easing never cost the page a frame; elsewhere the same loop runs here
 * (groundLoop.ts). It draws on demand and never loops at rest. Without WebGL2 the CSS ground stays,
 * and data-lit on <html> fades its light in instead (look-ground.css).
 */
import { onCleanup, onMount } from 'solid-js'
import { installDialogLight } from './dialogLight'
import { createGroundLoop } from './groundLoop'
import styles from './LookGround.module.css'
import { installSurfaceLight } from './surfaceLight'
import type { GroundInput } from './groundLoop'

const LOOK_INDEX: Record<string, number> = { night: 0, dusk: 1, patina: 2, 'patina-light': 3 }

export default function LookGround() {
  let canvas!: HTMLCanvasElement

  onMount(() => {
    onCleanup(installSurfaceLight())
    onCleanup(installDialogLight())
    const root = document.documentElement
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const fallback = () => {
      root.setAttribute('data-lit', '')
      canvas.style.display = 'none'
    }
    const shown = () => {
      canvas.classList.add(styles.shown)
    }

    const readLook = () => {
      const id = root.getAttribute('data-look')
      const look = id && id in LOOK_INDEX ? LOOK_INDEX[id]! : -1
      canvas.style.display = look < 0 ? 'none' : ''
      return look
    }
    const readSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      return {
        w: Math.max(1, Math.round(canvas.clientWidth * dpr)),
        h: Math.max(1, Math.round(canvas.clientHeight * dpr)),
        dpr,
      }
    }
    // Until the Dashboard's month line is mounted on a first visit, the ground stands its place
    // where the line will be (measured at 390 to 1440 px), so the line arrives on it without a cut.
    const mountedAt = window.performance.now()
    const standIn = () => {
      const route = window.location.hash.slice(1).split('?')[0]
      const first = window.performance.now() - mountedAt < 8000
      if (!first || (route !== '' && route !== 'dashboard')) {
        return { on: false, x0: 0, y0: 0, x1: 1, today: 0, band: 0 }
      }
      const W = window.innerWidth
      const mainL = document.querySelector('main')?.getBoundingClientRect().left ?? 0
      const x0 = mainL + (W >= 600 ? 125 : 99)
      const x1 = W - (W >= 600 ? 92 : 10)
      const y0 = W > 1024 ? 239 : W >= 600 ? 275 : 333
      const d = new Date()
      const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
      const today = x0 + ((d.getDate() - 0.5) / days) * (x1 - x0)
      return { on: true, x0, y0, x1, today, band: 79 }
    }
    // The month line, when the page has one: the ground composes its place on it.
    const readStage = () => {
      const line = document.querySelector<HTMLElement>('[data-stage-line]')
      const box = line?.closest<HTMLElement>('[data-month-line]')
      if (!line || !box) return standIn()
      const r = line.getBoundingClientRect()
      const top = box.getBoundingClientRect().top
      const t = Number(line.dataset.now ?? '0')
      const y0 = r.top + 15
      return { on: true, x0: r.left, y0, x1: r.right, today: r.left + t * r.width, band: y0 - top }
    }
    const readScroll = () => {
      const el = document.scrollingElement || root
      const max = Math.max(1, el.scrollHeight - window.innerHeight)
      return Math.min(1, Math.max(0, el.scrollTop / max))
    }

    // Send to the worker, or to the loop on this thread.
    let send: (m: GroundInput) => void
    let worker: Worker | null = null
    const first: GroundInput = {
      look: readLook(),
      size: readSize(),
      scroll: readScroll(),
      reduce: reduce.matches,
      visible: !document.hidden,
      replay: true,
      stage: readStage(),
    }
    if ('transferControlToOffscreen' in canvas && typeof Worker !== 'undefined') {
      const off = canvas.transferControlToOffscreen()
      worker = new Worker(new URL('./groundWorker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (e: MessageEvent<string>) => {
        if (e.data === 'drawn') shown()
        if (e.data === 'look-drawn') window.dispatchEvent(new CustomEvent('tc:ground-drawn'))
        if (e.data === 'nogl') fallback()
      }
      worker.onerror = fallback
      const w = worker
      send = (m) => {
        w.postMessage(m)
      }
      w.postMessage({ ...first, canvas: off }, [off])
    } else {
      const loop = createGroundLoop(
        canvas,
        {
          now: () => window.performance.now(),
          frame: (cb) => requestAnimationFrame(cb),
          cancel: (id) => {
            cancelAnimationFrame(id)
          },
        },
        (kind) => {
          if (kind === 'first') shown()
          else window.dispatchEvent(new CustomEvent('tc:ground-drawn'))
        }
      )
      if (!loop) {
        fallback()
        return
      }
      send = loop.input
      send(first)
    }

    let scrollRaf = 0
    const onScroll = () => {
      // One message a frame at most.
      if (scrollRaf) return
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0
        send({ scroll: readScroll(), stage: readStage() })
      })
    }
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      send({
        pointer: {
          x: (e.clientX / window.innerWidth) * 2 - 1,
          y: (e.clientY / window.innerHeight) * 2 - 1,
        },
      })
    }
    const onResize = () => {
      send({ size: readSize(), stage: readStage() })
    }
    // A page change or a late card can move the month line: look again, once a frame at most.
    let stageRaf = 0
    const onLayout = () => {
      if (stageRaf) return
      stageRaf = requestAnimationFrame(() => {
        stageRaf = 0
        send({ stage: readStage() })
      })
    }
    const onLook = () => {
      send({ look: readLook(), size: readSize() })
    }
    const onReplay = () => {
      send({ replay: true })
    }
    const onFocus = (e: Event) => {
      send({ focus: (e as CustomEvent<{ x: number; y: number; on: boolean }>).detail })
    }
    const onVisible = () => {
      send({ visible: !document.hidden })
    }
    const onReduce = () => {
      send({ reduce: reduce.matches })
    }

    const pages = new MutationObserver(onLayout)
    pages.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('tc:settled', onLayout)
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
    reduce.addEventListener('change', onReduce)

    onCleanup(() => {
      if (scrollRaf) cancelAnimationFrame(scrollRaf)
      if (stageRaf) cancelAnimationFrame(stageRaf)
      pages.disconnect()
      window.removeEventListener('tc:settled', onLayout)
      looks.disconnect()
      ro.disconnect()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('tc:look', onLook)
      window.removeEventListener('tc:replay', onReplay)
      window.removeEventListener('tc:focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
      reduce.removeEventListener('change', onReduce)
      worker?.terminate()
    })
  })

  return (
    <>
      <canvas ref={canvas} class={styles.ground} aria-hidden="true" data-ground="" />
      {/* Shared paints for the app's own round tokens under a look (look-surfaces.css): a rim of
          the look's metal, and the gloss on enamel set into it. */}
      <svg class={styles.defs} aria-hidden="true">
        <defs>
          <linearGradient id="tc-metal-ring" x1="0.15" y1="0" x2="0.85" y2="1">
            <stop offset="0" class="tc-stop-hi" />
            <stop offset="0.38" class="tc-stop-1" />
            <stop offset="0.72" class="tc-stop-2" />
            <stop offset="1" class="tc-stop-3" />
          </linearGradient>
          <radialGradient id="tc-enamel-gloss" cx="0.36" cy="0.28" r="0.75">
            <stop offset="0" class="tc-gloss-0" />
            <stop offset="0.55" class="tc-gloss-1" />
            <stop offset="1" class="tc-gloss-2" />
          </radialGradient>
        </defs>
      </svg>
    </>
  )
}
