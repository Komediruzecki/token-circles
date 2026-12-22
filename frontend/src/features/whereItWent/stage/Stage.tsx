import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { ensureCardFonts } from '../card/fonts'
import { CARD_H, CARD_W, CELL, trayPoint, trayWindow } from '../card/geometry'
import { paintCard } from '../card/paintCard'
import { cardCopy, describeCard, rowRightStrings } from '../copy'
import { CARD_PALETTES } from '../tones'
import { createFlatTrayRenderer } from '../tray/flatTray'
import {
  createLoopTimeline,
  easeStandard,
  LOOP_DURATION_MS,
  restingFrame,
  restingPoses,
  sidesEqual,
} from '../tray/timeline'
import styles from '../WhereItWent.module.css'
import type { Axis } from '../card/geometry'
import type { CardStore } from '../createCard'
import type { CardLayoutModel, TrayCell } from '../model'
import type { TokenPose, TokenSide, TrayFrame, TrayRenderer } from '../tray/types'

export type LitTarget = { kind: 'group'; key: string } | { kind: 'kept' } | { kind: 'short' }

export interface StageHandle {
  getRenderer: () => TrayRenderer
  togglePlay: () => void
  getCanvas: () => HTMLCanvasElement | undefined
}

interface LiveFlipSlot {
  startMs: number
  from: TokenSide
  to: TokenSide
  queued: TokenSide | null
  dir: 1 | -1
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
  playing: boolean
  setPlaying: (next: boolean) => void
  reducedMotion: boolean
  setReducedMotion: (next: boolean) => void
  onBind: (handle: StageHandle) => void
}) {
  let canvasEl: HTMLCanvasElement | undefined

  const [webglReady, setWebglReady] = createSignal(false)
  const viewMode = () => props.view ?? 'card'

  const flatRenderer: TrayRenderer = createFlatTrayRenderer(props.store.input().theme)
  let webglRenderer: TrayRenderer | null = null
  let activeRenderer: TrayRenderer = flatRenderer

  let currentPoses: TokenPose[] = restingPoses(
    props.store.primaryLayout(),
    props.store.faceCatalogue().indexOf
  )
  let currentDim: Float32Array = computeDimTarget(props.store.primaryLayout(), props.lit)
  let dimStart: Float32Array = new Float32Array(currentDim)
  let dimTarget: Float32Array = new Float32Array(currentDim)
  let dimStartMs = 0
  let dimAnimating = false

  const activeFlips = new Map<number, LiveFlipSlot>()
  let debounceTimer: ReturnType<typeof setTimeout> | undefined
  let rafId = 0
  let dimRafId = 0
  let playStartMs = 0
  let disposed = false
  let lastTrayAxis: Axis = 'none'

  const hasRowRail = createMemo(() => {
    const p = props.store.primaryLayout()
    const s = props.store.secondaryLayout()
    return (
      p.overflow.length > 0 ||
      p.overflowMore > 0 ||
      (s !== null && (s.overflow.length > 0 || s.overflowMore > 0))
    )
  })

  const trayAxis = (): Axis => (hasRowRail() ? 'row' : 'none')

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

  const renderFrame = (frame: TrayFrame) => {
    if (!canvasEl || disposed) return
    const inp = props.store.input()
    activeRenderer.setTheme(inp.theme)
    activeRenderer.setFaces(props.store.faceCatalogue().faces)

    if (viewMode() === 'tray') {
      const axis = trayAxis()
      lastTrayAxis = axis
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
      ctx.fillStyle = pal.ground
      ctx.fillRect(0, 0, pxW, pxH)
      ctx.drawImage(traySource, 0, 0)

      // "+N" plain text in the tenth overflow slot when spentTokens > 110 (cap +99+)
      const layout = frame.activeModel
      if (layout.overflowMore > 0 && frame.claimAlpha > 0.02) {
        const pt = trayPoint(10, 0, axis)
        const label = layout.overflowMore > 99 ? '99+' : `+${layout.overflowMore}`
        ctx.save()
        ctx.setTransform(pxPerUnit, 0, 0, pxPerUnit, 0, 0)
        ctx.globalAlpha = frame.claimAlpha
        ctx.fillStyle = pal.shortHeadline
        ctx.font = `600 18px ${UI_FONT}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(label, pt.x, pt.y + 1)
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
    paintCard(ctx, inp, frame, activeRenderer, scale)
  }

  const paintRest = () => {
    const layout = props.store.primaryLayout()
    const indexOf = props.store.faceCatalogue().indexOf
    currentPoses = restingPoses(layout, indexOf)
    props.onShownLayout?.(layout)
    renderFrame(restingFrame(layout, indexOf, currentDimArray(), hasRowRail()))
  }

  const stopRaf = () => {
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
  }

  const stopDimRaf = () => {
    if (dimRafId) {
      cancelAnimationFrame(dimRafId)
      dimRafId = 0
    }
    dimAnimating = false
  }

  const tickDim = (now: number) => {
    if (disposed || !dimAnimating) {
      dimRafId = 0
      return
    }
    const raw = (now - dimStartMs) / DIM_DURATION_MS
    const t = raw >= 1 ? 1 : easeStandard(raw)
    for (let i = 0; i < 110; i++) {
      const a = dimStart[i] ?? 0
      const b = dimTarget[i] ?? 0
      currentDim[i] = a + (b - a) * t
    }
    if (!props.playing && activeFlips.size === 0) {
      const layout = props.store.primaryLayout()
      renderFrame({
        tokens: currentPoses,
        rowAlpha: layout.rows.map(() => 1),
        claimAlpha: 1,
        textAlpha: 1,
        dim: currentDimArray(),
        rail: hasRowRail(),
        activeModel: layout,
        modelBlend: 0,
        secondaryModel: null,
      })
    }
    if (raw < 1) {
      dimRafId = requestAnimationFrame(tickDim)
    } else {
      dimAnimating = false
      dimRafId = 0
    }
  }

  const tickLiveFlips = (now: number) => {
    if (disposed || props.playing) {
      rafId = 0
      return
    }
    const layout = props.store.primaryLayout()
    const dur = 420
    let anyMoving = false

    const poses: TokenPose[] = currentPoses.map((pose, idx) => {
      const slot = activeFlips.get(idx)
      if (!slot) return pose
      if (now < slot.startMs) {
        anyMoving = true
        return { ...pose, front: slot.from, back: slot.to, turn: 0, dir: slot.dir }
      }
      const raw = (now - slot.startMs) / dur
      if (raw >= 1) {
        if (slot.queued) {
          slot.from = slot.to
          slot.to = slot.queued
          slot.queued = null
          slot.startMs = now
          anyMoving = true
          return { ...pose, front: slot.from, back: slot.to, turn: 0, dir: slot.dir }
        }
        activeFlips.delete(idx)
        return { ...pose, front: slot.to, back: slot.to, turn: 0, dir: slot.dir }
      }
      anyMoving = true
      return {
        ...pose,
        front: slot.from,
        back: slot.to,
        turn: easeStandard(raw),
        dir: slot.dir,
      }
    })

    currentPoses = poses
    renderFrame({
      tokens: poses,
      rowAlpha: layout.rows.map(() => 1),
      claimAlpha: 1,
      textAlpha: 1,
      dim: currentDimArray(),
      rail: hasRowRail(),
      activeModel: layout,
      modelBlend: 0,
      secondaryModel: null,
    })

    if (anyMoving) {
      rafId = requestAnimationFrame(tickLiveFlips)
    } else {
      rafId = 0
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
      if (!props.playing && activeFlips.size === 0) paintRest()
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
    const layout = props.store.primaryLayout()
    const target = restingPoses(layout, props.store.faceCatalogue().indexOf)
    props.onShownLayout?.(layout)
    syncDimTo(computeDimTarget(layout, props.lit))

    if (props.reducedMotion) {
      activeFlips.clear()
      stopRaf()
      currentPoses = target
      renderFrame(
        restingFrame(layout, props.store.faceCatalogue().indexOf, currentDimArray(), hasRowRail())
      )
      return
    }

    const now = window.performance.now()
    const changed: number[] = []
    for (let i = 0; i < 100; i++) {
      const existing = activeFlips.get(i)
      const prevSide = existing ? (existing.queued ?? existing.to) : currentPoses[i]?.front
      const next = target[i]!
      if (!prevSide || !sidesEqual(prevSide, next.front)) {
        changed.push(i)
      }
    }

    if (changed.length === 0) {
      if (activeFlips.size === 0) {
        currentPoses = target
        renderFrame(
          restingFrame(layout, props.store.faceCatalogue().indexOf, currentDimArray(), hasRowRail())
        )
      }
      return
    }

    const stagger = changed.length > 1 ? Math.min(14, 500 / (changed.length - 1)) : 0
    changed.forEach((idx, rank) => {
      const next = target[idx]!
      const existing = activeFlips.get(idx)
      if (existing) {
        const progress = (now - existing.startMs) / 420
        if (progress < 0.5) {
          existing.to = next.front
        } else {
          existing.queued = next.front
        }
      } else {
        const prev = currentPoses[idx] ?? next
        activeFlips.set(idx, {
          startMs: now + rank * stagger,
          from: prev.front,
          to: next.front,
          queued: null,
          dir: next.dir,
        })
      }
    })

    for (let k = 100; k < 110; k++) {
      currentPoses[k] = target[k]!
    }

    if (!rafId) {
      rafId = requestAnimationFrame(tickLiveFlips)
    }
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
    activeFlips.clear()
    stopRaf()
    props.setPlaying(true)
    const timeline = createLoopTimeline(
      props.store.primaryLayout(),
      props.store.secondaryLayout(),
      props.store.faceCatalogue().indexOf
    )
    playStartMs = window.performance.now()

    const step = (now: number) => {
      if (disposed || !props.playing) {
        rafId = 0
        return
      }
      const elapsed = now - playStartMs
      if (elapsed >= LOOP_DURATION_MS) {
        props.setPlaying(false)
        rafId = 0
        paintRest()
        return
      }
      const frame = timeline.at(elapsed)
      props.onShownLayout?.(frame.activeModel)
      renderFrame(frame)
      rafId = requestAnimationFrame(step)
    }

    rafId = requestAnimationFrame(step)
  }

  props.onBind({
    getRenderer: () => activeRenderer,
    togglePlay,
    getCanvas: () => canvasEl,
  })

  // Apply lit-target changes immediately; layout-driven dim updates run inside startLiveWave().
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
        if (!props.playing && activeFlips.size === 0) {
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
    const axis = lastTrayAxis
    const win = trayWindow(axis)
    const ux = ((event.clientX - rect.left) / rect.width) * win.w
    const uy = ((event.clientY - rect.top) / rect.height) * win.h
    const layout = props.store.primaryLayout()
    const maxDist2 = (CELL * 0.5) ** 2

    let best: TrayCell | null = null
    let bestD2 = maxDist2

    for (const cell of layout.cells) {
      const pt = trayPoint(cell.col, cell.row, axis)
      const dx = ux - pt.x
      const dy = uy - pt.y
      const d2 = dx * dx + dy * dy
      if (d2 <= bestD2) {
        bestD2 = d2
        best = cell
      }
    }
    for (const cell of layout.overflow) {
      const pt = trayPoint(cell.col, cell.row, axis)
      const dx = ux - pt.x
      const dy = uy - pt.y
      const d2 = dx * dx + dy * dy
      if (d2 <= bestD2) {
        bestD2 = d2
        best = cell
      }
    }
    if (best) {
      props.onPickCell(best)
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
            if (!props.playing && activeFlips.size === 0) paintRest()
          })
        : null
    if (ro && canvasEl) ro.observe(canvasEl)

    paintRest()
    const copy = cardCopy(props.store.input(), props.store.primaryLayout())
    void ensureCardFonts(`${copy.leftHeadline} ${copy.rightHeadline} 0123456789€`).then(() => {
      if (!disposed && !props.playing && activeFlips.size === 0) paintRest()
    })

    requestAnimationFrame(() => {
      if (disposed) return
      void import('../tray/webglTray')
        .then(({ createWebglTrayRenderer }) => {
          if (disposed) return
          try {
            const gl = createWebglTrayRenderer(props.store.input().theme, () => {
              activeRenderer = flatRenderer
              setWebglReady(false)
              if (!disposed) paintRest()
            })
            gl.setFaces(props.store.faceCatalogue().faces)
            webglRenderer = gl
            activeRenderer = gl
            setWebglReady(true)
            if (!props.playing && activeFlips.size === 0) paintRest()
          } catch {
            // Stay cleanly on flatTray when WebGL is unavailable
          }
        })
        .catch(() => {
          // Stay cleanly on flatTray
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
          [styles.trayFrameTall]: viewMode() === 'tray' && hasRowRail(),
        }}
        data-theme-card={props.store.input().theme}
        data-renderer={webglReady() ? 'webgl' : 'flat'}
      >
        <canvas
          ref={canvasEl}
          class={styles.cardCanvas}
          data-test-id="where-it-went-canvas"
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
