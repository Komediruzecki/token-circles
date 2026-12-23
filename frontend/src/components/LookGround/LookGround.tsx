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
        send({ scroll: readScroll() })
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
      send({ size: readSize() })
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

  return <canvas ref={canvas} class={styles.ground} aria-hidden="true" data-ground="" />
}
