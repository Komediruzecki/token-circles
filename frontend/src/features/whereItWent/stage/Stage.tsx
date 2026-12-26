import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { ensureCardFonts } from '../card/fonts'
import { CARD_H, CARD_W, trayWindow } from '../card/geometry'
import { paintCard } from '../card/paintCard'
import { cardCopy, describeCard, rowRightStrings } from '../copy'
import { createFlatRunRenderer } from '../run/flatRun'
import { buildRingProjection, pickRingCell, projectWorldPoint } from '../run/pick'
import {
  createLiveRunTransition,
  createLoopTimeline,
  easeStandard,
  LOOP_DURATION_MS,
  restingFrame,
} from '../run/timeline'
import { CARD_PALETTES } from '../tones'
import styles from '../WhereItWent.module.css'
import type { ThemeId } from '../../../core/themes'
import type { Axis } from '../card/geometry'
import type { CardStore } from '../createCard'
import type { CardLayoutModel, TrayCell } from '../model'
import type { LiveRunTransition, SteppedReadout } from '../run/timeline'
import type { TrayFrame, TrayRenderer } from '../tray/types'

export type LitTarget = { kind: 'group'; key: string } | { kind: 'kept' } | { kind: 'short' }

export interface StageLiveReadout {
  standingCount: number
  stepped: SteppedReadout
  rowAlpha: readonly number[]
}

export interface StageHandle {
  getRenderer: () => TrayRenderer
  ensureReady: () => Promise<TrayRenderer>
  togglePlay: () => void
  redrawLook: (next: ThemeId) => void
  getCanvas: () => HTMLCanvasElement | undefined
}

const UI_FONT = '"IBM Plex Sans", system-ui, sans-serif'
const DIM_DURATION_MS = 200

function computeDimTarget(
  layout: CardLayoutModel,
  lit: LitTarget | null | undefined
): Float32Array {
  const out = new Float32Array(110)
  if (!lit) return out

  if (lit.kind === 'kept') {
    let any = false
    for (let i = 0; i < 100; i++) {
      if (layout.cells[i]?.kind === 'kept') any = true
    }
    if (!any) return out
    for (let i = 0; i < 100; i++) {
      out[i] = layout.cells[i]?.kind === 'kept' ? 0 : 1
    }
    for (let k = 0; k < 10; k++) out[100 + k] = 1
    return out
  }

  if (lit.kind === 'short') {
    if (layout.overflow.length === 0) return out
    for (let i = 0; i < 100; i++) out[i] = 1
    for (let k = 0; k < 10; k++) out[100 + k] = k < layout.overflow.length ? 0 : 1
    return out
  }

  const rowIdx = layout.rows.findIndex((r) => r.key === lit.key)
  if (rowIdx < 0 || (layout.rows[rowIdx]?.tokens ?? 0) <= 0) return out

  for (let i = 0; i < 100; i++) {
    const cell = layout.cells[i]
    out[i] = cell && cell.kind === 'spent' && cell.rowIndex === rowIdx ? 0 : 1
  }
  for (let k = 0; k < 10; k++) {
    const over = layout.overflow[k]
    out[100 + k] = over && over.rowIndex === rowIdx ? 0 : 1
  }
  return out
}

export function Stage(props: {
  store: CardStore
  view?: 'card' | 'tray'
  lit?: LitTarget | null
  onPickCell?: (cell: TrayCell) => void
  onShownLayout?: (layout: CardLayoutModel) => void
  onFrameReadout?: (readout: StageLiveReadout | null) => void
  playing: boolean
  setPlaying: (next: boolean) => void
  reducedMotion: boolean
  setReducedMotion: (next: boolean) => void
  onBind: (handle: StageHandle) => void
}) {
  let canvasEl: HTMLCanvasElement | undefined

  const [webglReady, setWebglReady] = createSignal(false)
  const [standingCount, setStandingCount] = createSignal<number>(
    props.store.primaryLayout().isEmpty ? 100 : props.store.primaryLayout().keptTokens
  )
  const viewMode = () => props.view ?? 'card'

  const flatRenderer: TrayRenderer = createFlatRunRenderer(props.store.input().theme)
  let webglRenderer: TrayRenderer | null = null
  let activeRenderer: TrayRenderer = flatRenderer
  let resolveUpgrade: ((r: TrayRenderer) => void) | null = null
  const upgradePromise = new Promise<TrayRenderer>((resolve) => {
    resolveUpgrade = resolve
  })
  const ensureReady = async (): Promise<TrayRenderer> => {
    const r = await upgradePromise
    await r.waitReady?.()
    return activeRenderer
  }

  let lastCommittedLayout: CardLayoutModel = props.store.primaryLayout()
  let activeTransition: LiveRunTransition | null = null
  let transitionStartMs = 0

  let currentDim: Float32Array = computeDimTarget(props.store.primaryLayout(), props.lit)
  let dimStart: Float32Array = new Float32Array(currentDim)
  let dimTarget: Float32Array = new Float32Array(currentDim)
  let dimStartMs = 0
  let dimAnimating = false

  let debounceTimer: ReturnType<typeof setTimeout> | undefined
  let rafId = 0
  let dimRafId = 0
  let playStartMs = -1
  let disposed = false

  const hasRowRail = createMemo(() => {
    const p = props.store.primaryLayout()
    const s = props.store.secondaryLayout()
    return (
      p.overflow.length > 0 ||
      p.overflowMore > 0 ||
      (s !== null && (s.overflow.length > 0 || s.overflowMore > 0))
    )
  })

  const trayAxis = (): Axis => (viewMode() === 'card' ? 'column' : 'none')

  const currentDimArray = (): number[] => {
    const arr: number[] = new Array(110)
    for (let i = 0; i < 110; i++) arr[i] = currentDim[i] ?? 0
    return arr
  }

  const getCardScale = (): number => {
    if (!canvasEl) return 1
    const rect = canvasEl.getBoundingClientRect()
    const cssW = rect.width > 40 ? rect.width : 640
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    return Math.max(0.5, (cssW * dpr) / CARD_W)
  }

  const getTrayScale = (winW: number): number => {
    if (!canvasEl) return 1
    const rect = canvasEl.getBoundingClientRect()
    const cssW = rect.width > 40 ? rect.width : 356
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    return Math.max(0.5, (cssW * dpr) / winW)
  }

  let lastPaintedFrame: TrayFrame | null = null

  const renderFrame = (frame: TrayFrame, themeOverride?: ThemeId) => {
    if (!canvasEl || disposed) return
    lastPaintedFrame = frame
    const rawInp = props.store.input()
    const inp = themeOverride ? { ...rawInp, theme: themeOverride } : rawInp
    activeRenderer.setTheme(inp.theme)
    activeRenderer.setFaces(props.store.faceCatalogue().faces)

    if (frame.run) {
      if (standingCount() !== frame.run.standingCount) {
        setStandingCount(frame.run.standingCount)
      }
    }

    if (viewMode() === 'tray') {
      const axis = trayAxis()
      const win = trayWindow(axis)
      const pxPerUnit = getTrayScale(win.w)
      const pxW = Math.max(1, Math.round(win.w * pxPerUnit))
      const pxH = Math.max(1, Math.round(win.h * pxPerUnit))
      if (canvasEl.width !== pxW || canvasEl.height !== pxH) {
        canvasEl.width = pxW
        canvasEl.height = pxH
      }
      const ctx = canvasEl.getContext('2d')
      if (!ctx) return

      const pal = CARD_PALETTES[inp.theme]
      const framed: TrayFrame = props.playing ? frame : { ...frame, dim: currentDimArray() }
      const traySource = activeRenderer.draw(framed, pxPerUnit, axis)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, pxW, pxH)
      ctx.drawImage(traySource, 0, 0)

      // "+N" plain text at end of outer cuprite overflow arc
      const layout = frame.activeModel
      if (layout.overflowMore > 0 && frame.run?.moreAnchor && frame.claimAlpha > 0.02) {
        const cam = buildRingProjection(win.w / win.h, axis, true)
        const pt = projectWorldPoint(cam, frame.run.moreAnchor)
        const label = layout.overflowMore > 99 ? '99+' : `+${layout.overflowMore}`
        ctx.save()
        ctx.setTransform(pxPerUnit, 0, 0, pxPerUnit, 0, 0)
        ctx.globalAlpha = frame.claimAlpha
        ctx.fillStyle = pal.shortHeadline
        ctx.font = `600 18px ${UI_FONT}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(label, pt.u * win.w, pt.v * win.h)
        ctx.restore()
      }
      return
    }

    const scale = getCardScale()
    const pxW = Math.max(1, Math.round(CARD_W * scale))
    const pxH = Math.max(1, Math.round(CARD_H * scale))
    if (canvasEl.width !== pxW || canvasEl.height !== pxH) {
      canvasEl.width = pxW
      canvasEl.height = pxH
    }
    const ctx = canvasEl.getContext('2d')
    if (!ctx) return
    paintCard(ctx, inp, frame, activeRenderer, scale, { paintSurface: false })
  }

  const redrawLook = (next: ThemeId) => {
    if (disposed) return
    flatRenderer.setTheme(next)
    webglRenderer?.setTheme(next)
    if (lastPaintedFrame) {
      renderFrame(lastPaintedFrame, next)
    } else {
      const layout = props.store.primaryLayout()
      renderFrame(
        restingFrame(
          layout,
          props.store.faceCatalogue().indexOf,
          currentDimArray(),
          hasRowRail(),
          dualOrbitSecondary()
        ),
        next
      )
    }
  }

  const dualOrbitSecondary = (): CardLayoutModel | null =>
    viewMode() === 'card' ? props.store.secondaryLayout() : null

  const paintRest = () => {
    const layout = props.store.primaryLayout()
    const indexOf = props.store.faceCatalogue().indexOf
    lastCommittedLayout = layout
    props.onShownLayout?.(layout)
    props.onFrameReadout?.(null)
    renderFrame(
      restingFrame(layout, indexOf, currentDimArray(), hasRowRail(), dualOrbitSecondary())
    )
  }

  const stopRaf = () => {
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
    activeTransition = null
  }

  const stopDimRaf = () => {
    if (dimRafId) {
      cancelAnimationFrame(dimRafId)
      dimRafId = 0
    }
    dimAnimating = false
  }

  const tickDim = (now: number) => {
    dimRafId = 0
    if (disposed || !dimAnimating) return
    const raw = (now - dimStartMs) / DIM_DURATION_MS
    const t = raw >= 1 ? 1 : easeStandard(raw)
    for (let i = 0; i < 110; i++) {
      const a = dimStart[i] ?? 0
      const b = dimTarget[i] ?? 0
      currentDim[i] = a + (b - a) * t
    }
    if (!props.playing && !activeTransition) {
      const layout = props.store.primaryLayout()
      renderFrame(
        restingFrame(
          layout,
          props.store.faceCatalogue().indexOf,
          currentDimArray(),
          hasRowRail(),
          dualOrbitSecondary()
        )
      )
    }
    if (raw < 1) {
      dimRafId = requestAnimationFrame(tickDim)
    } else {
      dimAnimating = false
    }
  }

  const tickTransition = (now: number) => {
    rafId = 0
    if (disposed || props.playing || !activeTransition) return
    if (transitionStartMs < 0) transitionStartMs = now
    const elapsed = now - transitionStartMs
    const frame = activeTransition.at(elapsed, currentDimArray())
    renderFrame(frame)
    if (elapsed < activeTransition.durationMs) {
      rafId = requestAnimationFrame(tickTransition)
    } else {
      activeTransition = null
      paintRest()
    }
  }

  const syncDimTo = (next: Float32Array) => {
    let changed = false
    for (let i = 0; i < 110; i++) {
      if (Math.abs((currentDim[i] ?? 0) - (next[i] ?? 0)) > 0.005) {
        changed = true
        break
      }
    }
    if (!changed) return
    if (props.reducedMotion) {
      stopDimRaf()
      currentDim = next
      dimTarget = next
      if (!props.playing && !activeTransition) paintRest()
      return
    }
    dimStart = new Float32Array(currentDim)
    dimTarget = next
    dimStartMs = window.performance.now()
    dimAnimating = true
    if (!dimRafId) {
      dimRafId = requestAnimationFrame(tickDim)
    }
  }

  const startLiveWave = () => {
    if (disposed || props.playing) return
    const nextLayout = props.store.primaryLayout()
    const indexOf = props.store.faceCatalogue().indexOf
    props.onShownLayout?.(nextLayout)
    syncDimTo(computeDimTarget(nextLayout, props.lit))

    if (props.reducedMotion) {
      stopRaf()
      lastCommittedLayout = nextLayout
      paintRest()
      return
    }

    const tr = createLiveRunTransition(
      lastCommittedLayout,
      nextLayout,
      indexOf,
      hasRowRail(),
      dualOrbitSecondary()
    )
    lastCommittedLayout = nextLayout

    if (tr.durationMs <= 0) {
      paintRest()
      return
    }

    stopRaf()
    activeTransition = tr
    transitionStartMs = -1
    rafId = requestAnimationFrame(tickTransition)
  }

  const stopPlay = () => {
    props.setPlaying(false)
    stopRaf()
    paintRest()
  }

  const togglePlay = () => {
    if (props.playing) {
      stopPlay()
      return
    }
    if (props.reducedMotion) return
    stopRaf()
    props.setPlaying(true)
    const timeline = createLoopTimeline(
      props.store.primaryLayout(),
      props.store.secondaryLayout(),
      props.store.faceCatalogue().indexOf,
      viewMode() === 'card'
    )
    playStartMs = -1

    const step = (now: number) => {
      rafId = 0
      if (disposed || !props.playing) return
      if (playStartMs < 0) playStartMs = now
      const elapsed = now - playStartMs
      if (elapsed >= LOOP_DURATION_MS) {
        props.setPlaying(false)
        paintRest()
        return
      }
      const frame = timeline.at(elapsed)
      props.onShownLayout?.(frame.activeModel)
      if (frame.run) {
        props.onFrameReadout?.({
          standingCount: frame.run.standingCount,
          stepped: frame.run.stepped,
          rowAlpha: frame.rowAlpha,
        })
      }
      renderFrame(frame)
      rafId = requestAnimationFrame(step)
    }

    rafId = requestAnimationFrame(step)
  }

  props.onBind({
    getRenderer: () => activeRenderer,
    ensureReady,
    togglePlay,
    redrawLook,
    getCanvas: () => canvasEl,
  })

  createEffect(
    on(
      () => props.lit,
      (lit) => {
        syncDimTo(computeDimTarget(props.store.primaryLayout(), lit))
      },
      { defer: true }
    )
  )

  createEffect(
    on(
      () => [props.store.primaryLayout(), props.store.waveTick()] as const,
      ([, tick], prev) => {
        if (prev === undefined) return
        if (props.playing) {
          props.setPlaying(false)
          stopRaf()
        }
        if (debounceTimer !== undefined) clearTimeout(debounceTimer)
        if (tick.immediate) {
          startLiveWave()
        } else {
          debounceTimer = setTimeout(startLiveWave, 400)
        }
      }
    )
  )

  const styleSig = createMemo(() => {
    const inp = props.store.input()
    return `${inp.theme}|${inp.display}|${inp.currency}|${inp.period}`
  })

  createEffect(
    on(
      styleSig,
      () => {
        if (!props.playing && !activeTransition) {
          paintRest()
        }
      },
      { defer: true }
    )
  )

  const handleCanvasClick = (event: MouseEvent) => {
    if (viewMode() !== 'tray' || !props.onPickCell || !canvasEl) return
    const rect = canvasEl.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const u = (event.clientX - rect.left) / rect.width
    const v = (event.clientY - rect.top) / rect.height
    const picked = pickRingCell(
      props.store.primaryLayout(),
      u,
      v,
      rect.width / rect.height,
      trayAxis()
    )
    if (picked) {
      props.onPickCell(picked)
    }
  }

  onMount(() => {
    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null
    const onMq = () => {
      props.setReducedMotion(Boolean(mq?.matches))
    }
    mq?.addEventListener('change', onMq)

    const ro =
      typeof ResizeObserver !== 'undefined' && canvasEl
        ? new ResizeObserver(() => {
            if (!props.playing && !activeTransition) paintRest()
          })
        : null
    if (ro && canvasEl) ro.observe(canvasEl)

    paintRest()
    const copy = cardCopy(props.store.input(), props.store.primaryLayout())
    void ensureCardFonts(`${copy.leftHeadline} ${copy.rightHeadline} 0123456789€`).then(() => {
      if (!disposed && !props.playing && !activeTransition) paintRest()
    })

    requestAnimationFrame(() => {
      if (disposed) {
        resolveUpgrade?.(flatRenderer)
        return
      }
      void import('../run/webglRun')
        .then(({ createWebglRunRenderer }) => {
          if (disposed) {
            resolveUpgrade?.(flatRenderer)
            return
          }
          try {
            const gl = createWebglRunRenderer(
              props.store.input().theme,
              () => {
                activeRenderer = flatRenderer
                setWebglReady(false)
                if (!disposed) paintRest()
              },
              () => {
                if (!disposed && !props.playing && !activeTransition) paintRest()
              },
              () => {
                if (disposed || !webglRenderer) return
                activeRenderer = webglRenderer
                setWebglReady(true)
                if (!props.playing && !activeTransition) paintRest()
              }
            )
            gl.setFaces(props.store.faceCatalogue().faces)
            webglRenderer = gl
            activeRenderer = gl
            setWebglReady(true)
            resolveUpgrade?.(gl)
            if (!props.playing && !activeTransition) paintRest()
          } catch {
            resolveUpgrade?.(flatRenderer)
          }
        })
        .catch(() => {
          resolveUpgrade?.(flatRenderer)
        })
    })

    onCleanup(() => {
      disposed = true
      if (debounceTimer !== undefined) clearTimeout(debounceTimer)
      stopRaf()
      stopDimRaf()
      mq?.removeEventListener('change', onMq)
      ro?.disconnect()
      webglRenderer?.dispose()
      flatRenderer.dispose()
    })
  })

  return (
    <>
      <div
        class={viewMode() === 'tray' ? styles.trayFrame : styles.cardFrame}
        classList={{
          [styles.cardFrameWebgl]: webglReady(),
        }}
        data-theme-card={props.store.input().theme}
        data-renderer={webglReady() ? 'webgl' : 'flat'}
        data-standing={String(standingCount())}
        data-playing={props.playing ? '1' : '0'}
      >
        <canvas
          ref={canvasEl}
          class={styles.cardCanvas}
          data-test-id="where-it-went-canvas"
          data-standing={String(standingCount())}
          role="img"
          aria-label={describeCard(props.store.input(), props.store.primaryLayout())}
          on:click={handleCanvasClick}
        />
      </div>

      <Show when={viewMode() === 'card'}>
        <ul class={styles.srOnly} aria-label="Card breakdown">
          <For each={props.store.primaryLayout().rows}>
            {(row) => {
              const right = () =>
                rowRightStrings(row, props.store.input(), props.store.primaryLayout())
              return (
                <li>
                  {row.label}: {right().primary}
                  {right().secondary ? `, ${right().secondary}` : ''} ({row.tokens} tokens)
                </li>
              )
            }}
          </For>
        </ul>
      </Show>
    </>
  )
}
