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
  let canvas2!: HTMLCanvasElement

  onMount(() => {
    onCleanup(installSurfaceLight())
    onCleanup(installDialogLight())
    const root = document.documentElement
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    // Nothing draws the ground here: its still picture stands, through a change of look too.
    let still = false
    const fallback = () => {
      still = true
      root.setAttribute('data-lit', '')
      canvas.style.display = 'none'
      canvas2.style.display = 'none'
    }
    const shown = () => {
      canvas.classList.add(styles.shown)
      canvas2.classList.add(styles.shown)
    }

    const readLook = () => {
      const id = root.getAttribute('data-look')
      const look = id && id in LOOK_INDEX ? LOOK_INDEX[id]! : -1
      const hidden = still || look < 0
      canvas.style.display = hidden ? 'none' : ''
      canvas2.style.display = hidden ? 'none' : ''
      return look
    }
    const readSize = () => {
      // Every pixel of the screen, a phone's three to a CSS pixel too.
      const dpr = Math.min(window.devicePixelRatio || 1, 3)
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
      // The Dashboard stays mounted while hidden: a line without width is no line.
      if (!line || !box || !line.getBoundingClientRect().width) return standIn()
      const r = line.getBoundingClientRect()
      const top = box.getBoundingClientRect().top
      const t = Number(line.dataset.now ?? '0')
      const y0 = r.top + 15
      return { on: true, x0: r.left, y0, x1: r.right, today: r.left + t * r.width, band: y0 - top }
    }
    // Under a finger the place stands still behind the page: nothing is drawn while it scrolls.
    const touch = window.matchMedia('(pointer: coarse)').matches
    const readScroll = () => {
      if (touch) return 0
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
    let doubled = false
    if ('transferControlToOffscreen' in canvas && typeof Worker !== 'undefined') {
      const off = canvas.transferControlToOffscreen()
      const off2 = canvas2.transferControlToOffscreen()
      doubled = true
      worker = new Worker(new URL('./groundWorker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (e: MessageEvent<string>) => {
        if (e.data === 'drawn') shown()
        if (e.data === 'look-drawn') window.dispatchEvent(new CustomEvent('tc:ground-drawn'))
        if (e.data === 'prepared') window.dispatchEvent(new CustomEvent('tc:look-prepared'))
        if (e.data === 'nogl') fallback()
      }
      worker.onerror = fallback
      const w = worker
      send = (m) => {
        w.postMessage(m)
      }
      w.postMessage({ ...first, canvas: off, canvas2: off2 }, [off, off2])
    } else {
      canvas2.style.display = 'none'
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
        send(held ? { scroll: readScroll() } : { scroll: readScroll(), stage: readStage() })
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
    // While a view transition holds the old page's picture, the stage waits; it eases in after.
    let held = 0
    const vtDoc = document as Document & {
      startViewTransition?: (cb: () => unknown) => { finished: Promise<void> }
      __tcGround?: boolean
    }
    if (vtDoc.startViewTransition && !vtDoc.__tcGround) {
      vtDoc.__tcGround = true
      const start = vtDoc.startViewTransition.bind(vtDoc)
      vtDoc.startViewTransition = (cb) => {
        held++
        const vt = start(cb)
        const done = () => {
          held = Math.max(0, held - 1)
          if (!held) onLayout()
        }
        vt.finished.then(done, done)
        return vt
      }
    }
    const onLayout = () => {
      if (stageRaf || held) return
      stageRaf = requestAnimationFrame(() => {
        stageRaf = 0
        if (!held) send({ stage: readStage() })
      })
    }
    // A look change drawn behind, then swapped in inside the transition (LookSwitch): the canvas
    // on screen never shows the new place under the old page.
    let front = canvas
    let back = canvas2
    let preparedFor: string | null = null
    const onPrepare = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      if (!doubled || !(id in LOOK_INDEX)) {
        window.dispatchEvent(new CustomEvent('tc:look-prepared'))
        return
      }
      preparedFor = id
      send({ prepare: LOOK_INDEX[id] })
    }
    const onSwap = () => {
      if (!doubled || !preparedFor) return
      preparedFor = null
      back.classList.add(styles.front)
      front.classList.remove(styles.front)
      ;[front, back] = [back, front]
      send({ swap: true })
    }
    const onLook = () => {
      const id = root.getAttribute('data-look')
      // Drawn already on the canvas behind: it is swapped in by LookSwitch (tc:look-swap).
      if (preparedFor && id === preparedFor) {
        readLook()
        return
      }
      preparedFor = null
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
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize)
    ro?.observe(canvas)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pointermove', onPointer, { passive: true })
    window.addEventListener('tc:look', onLook)
    window.addEventListener('tc:look-prepare', onPrepare)
    window.addEventListener('tc:look-swap', onSwap)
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
      ro?.disconnect()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('tc:look', onLook)
      window.removeEventListener('tc:look-prepare', onPrepare)
      window.removeEventListener('tc:look-swap', onSwap)
      window.removeEventListener('tc:replay', onReplay)
      window.removeEventListener('tc:focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
      reduce.removeEventListener('change', onReduce)
      worker?.terminate()
    })
  })

  return (
    <>
      <canvas
        ref={canvas}
        class={`${styles.ground} ${styles.front}`}
        aria-hidden="true"
        data-ground=""
      />
      <canvas ref={canvas2} class={styles.ground} aria-hidden="true" />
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
          {/* Enamel is matte: one soft light from the look's own direction, a thin bright edge. */}
          <radialGradient id="tc-enamel-tr" cx="0.7" cy="0.26" r="0.85">
            <stop offset="0" class="tc-soft-0" />
            <stop offset="1" class="tc-soft-1" />
          </radialGradient>
          <radialGradient id="tc-enamel-b" cx="0.62" cy="0.86" r="0.85">
            <stop offset="0" class="tc-soft-0" />
            <stop offset="1" class="tc-soft-1" />
          </radialGradient>
          <linearGradient id="tc-edge-tr" x1="1" y1="0" x2="0.2" y2="0.9">
            <stop offset="0" class="tc-edge-0" />
            <stop offset="0.55" class="tc-edge-1" />
          </linearGradient>
          <linearGradient id="tc-edge-b" x1="0.7" y1="1" x2="0.3" y2="0">
            <stop offset="0" class="tc-edge-0" />
            <stop offset="0.55" class="tc-edge-1" />
          </linearGradient>
          <linearGradient id="tc-divider-line" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" class="tc-dv-a" />
            <stop offset="0.55" class="tc-dv-b" />
            <stop offset="1" class="tc-dv-c" />
          </linearGradient>
        </defs>
      </svg>
    </>
  )
}
