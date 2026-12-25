/**
 * The page's ground, drawn: one WebGL2 pass (groundShader.ts) on a canvas behind everything, over
 * the stylesheet's still picture of the same place (styles/ground.css).
 *
 * The canvas goes to a worker where the browser can hand one over (groundWorker.ts), so the first
 * light and the easing never cost the page a frame; elsewhere the same loop runs here
 * (groundLoop.ts). It draws when something changes and never at rest. Without WebGL2, with a
 * renderer that draws in software, or once the graphics chip has let go of the canvas, the still
 * picture stands and data-lit turns its light on.
 *
 * core/ground.ts loads this file once the first screen is painted, and passes on what the app says.
 */
import { groundHeld, groundIsDrawn, stageLine } from '../../core/ground'
import { isThemeId } from '../../core/themes'
import { LINE_Y0 } from '../dividerMotion'
import { watchDialogs } from './dialogLight'
import styles from './Ground.module.css'
import { createGroundLoop } from './groundLoop'
import { watchCards } from './surfaceLight'
import type { ThemeId } from '../../core/themes'
import type { GroundInput, GroundStage } from './groundLoop'
import type { GroundAnswer, GroundMessage } from './groundWorker'

/** The shader's number for each theme's place (uPlace). */
const PLACE: Readonly<Record<ThemeId, number>> = { dark: 0, dusk: 1, patina: 2, light: 3 }

const OFF_STAGE: GroundStage = { on: false, x0: 0, y0: 0, x1: 1, today: 0, band: 0 }

const themeOnPage = (): ThemeId => {
  const id = document.documentElement.getAttribute('data-theme')
  return isThemeId(id) ? id : 'dark'
}

function makeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.className = styles.ground
  canvas.setAttribute('aria-hidden', 'true')
  return canvas
}

/** Draws the ground and answers what takes it away again. */
export function drawGround(): () => void {
  const root = document.documentElement
  const undo: (() => void)[] = []
  const listen = (
    target: EventTarget,
    type: string,
    hear: EventListener,
    options?: AddEventListenerOptions
  ) => {
    target.addEventListener(type, hear, options)
    undo.push(() => {
      target.removeEventListener(type, hear, options)
    })
  }
  const stop = () => {
    for (const step of undo.splice(0).reverse()) step()
  }

  // The light on the cards and toward a dialog is the stylesheet's, whatever draws the ground.
  undo.push(watchCards())
  let send: ((change: GroundInput) => void) | null = null
  const dialogs = watchDialogs((focus) => {
    send?.({ focus })
  })
  undo.push(dialogs.stop)

  // Two canvases: the one on screen, and one behind it where the next theme's place is drawn.
  let front = makeCanvas()
  let back = makeCanvas()
  front.classList.add(styles.front)
  front.dataset.ground = ''
  document.body.append(front, back)
  const canvases = [front, back]
  undo.push(() => {
    for (const canvas of canvases) canvas.remove()
  })

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
  const readSize = () => {
    // Every pixel of the screen, a phone's three to a CSS pixel too.
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    return {
      w: Math.max(1, Math.round(front.clientWidth * dpr)),
      h: Math.max(1, Math.round(front.clientHeight * dpr)),
      dpr,
    }
  }
  const readStage = (): GroundStage => {
    const on = stageLine()
    const line = on?.line.getBoundingClientRect()
    // The Dashboard stays on the page behind another one: a line with no width is not on screen.
    if (!on || !line?.width) return OFF_STAGE
    const y0 = line.top + LINE_Y0
    return {
      on: true,
      x0: line.left,
      y0,
      x1: line.right,
      today: line.left + on.today() * line.width,
      band: y0 - on.box.getBoundingClientRect().top,
    }
  }
  // Under a finger the place stands still behind the page: nothing is drawn while it scrolls.
  const touch = window.matchMedia('(pointer: coarse)').matches
  const readScroll = () => {
    if (touch) return 0
    const page = document.scrollingElement ?? root
    const length = Math.max(1, page.scrollHeight - window.innerHeight)
    return Math.min(1, Math.max(0, page.scrollTop / length))
  }

  const show = () => {
    for (const canvas of canvases) canvas.classList.add(styles.shown)
  }
  // The theme drawn on the canvas behind, for `swap`, and who waits for it.
  let ready: ThemeId | null = null
  let prepared: (() => void) | null = null
  let worker: Worker | null = null
  const standStill = () => {
    send = null
    worker?.terminate()
    worker = null
    root.setAttribute('data-lit', '')
    for (const canvas of canvases) canvas.remove()
    prepared?.()
  }

  const first: GroundInput = {
    place: PLACE[themeOnPage()],
    size: readSize(),
    scroll: readScroll(),
    reduce: reduce.matches,
    visible: !document.hidden,
    stage: readStage(),
  }
  if (typeof WebGL2RenderingContext === 'undefined') {
    standStill()
  } else if (typeof Worker !== 'undefined' && 'transferControlToOffscreen' in front) {
    const made = new Worker(new URL('./groundWorker.ts', import.meta.url), { type: 'module' })
    worker = made
    undo.push(() => {
      made.terminate()
    })
    made.onmessage = (e: MessageEvent<GroundAnswer>) => {
      if (e.data === 'drawn') show()
      else if (e.data === 'none') standStill()
      else {
        // With no canvas behind, the theme change is drawn in front as it is made.
        if (e.data === 'alone') ready = null
        prepared?.()
      }
    }
    made.onerror = standStill
    const post = (message: GroundMessage, handOver: Transferable[] = []) => {
      made.postMessage(message, handOver)
    }
    send = post
    const sheets = canvases.map((canvas) => canvas.transferControlToOffscreen())
    post({ ...first, sheets }, sheets)
  } else {
    back.remove()
    const loop = createGroundLoop(
      front,
      {
        now: () => window.performance.now(),
        frame: (draw) => requestAnimationFrame(draw),
      },
      show,
      standStill
    )
    if (loop) {
      send = loop
      loop(first)
    } else {
      standStill()
    }
  }

  // At most one look a frame at what the page moved, and nothing said when nothing did.
  let frame = 0
  let said = JSON.stringify([first.scroll, first.stage])
  let stage = first.stage
  const look = () => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      const scroll = readScroll()
      // While a picture of the page is held, the stage waits; it eases in after.
      if (!groundHeld()) stage = readStage()
      const now = JSON.stringify([scroll, stage])
      if (now === said) return
      said = now
      send?.({ scroll, stage })
    })
  }
  undo.push(() => {
    if (frame) cancelAnimationFrame(frame)
  })
  // What stands over the line comes, folds or goes: the page's height changes with it, or the
  // line's own width does.
  const sizes =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver((entries) => {
          if (entries.some((entry) => entry.target === canvases[0])) send?.({ size: readSize() })
          look()
        })
  let watched: HTMLElement | null = null
  const watchLine = () => {
    const line = stageLine()?.line ?? null
    if (line === watched) return
    if (watched) sizes?.unobserve(watched)
    if (line) sizes?.observe(line)
    watched = line
  }
  sizes?.observe(canvases[0]!)
  sizes?.observe(document.body)
  watchLine()
  undo.push(() => sizes?.disconnect())

  // A theme change made ready behind (features/settings/openTheme.ts) is swapped in by its own call,
  // and holds the page until then; any other is drawn on the canvas in front.
  const themes = new MutationObserver(() => {
    const theme = themeOnPage()
    if (theme === ready && groundHeld()) return
    ready = null
    send?.({ place: PLACE[theme] })
  })
  themes.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
  undo.push(() => {
    themes.disconnect()
  })

  listen(window, 'scroll', look, { passive: true })
  listen(
    window,
    'pointermove',
    (e) => {
      const { pointerType, clientX, clientY } = e as PointerEvent
      if (pointerType !== 'mouse') return
      send?.({
        pointer: {
          x: (clientX / window.innerWidth) * 2 - 1,
          y: (clientY / window.innerHeight) * 2 - 1,
        },
      })
    },
    { passive: true }
  )
  listen(document, 'visibilitychange', () => {
    send?.({ visible: !document.hidden })
  })
  listen(reduce, 'change', () => {
    send?.({ reduce: reduce.matches })
  })

  undo.push(
    groundIsDrawn({
      prepare: (theme) => {
        // On this thread there is no canvas behind: the change is drawn in front.
        if (!worker || !send) return Promise.resolve()
        ready = theme
        return new Promise((resolve) => {
          prepared = () => {
            prepared = null
            resolve()
          }
          send?.({ prepare: PLACE[theme] })
        })
      },
      swap: () => {
        if (!ready) return
        ready = null
        back.classList.add(styles.front)
        front.classList.remove(styles.front)
        ;[front, back] = [back, front]
        send?.({ swap: true })
      },
      look: () => {
        watchLine()
        look()
      },
      dialog: dialogs.dialog,
    })
  )
  return stop
}
