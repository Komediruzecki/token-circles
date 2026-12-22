import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { ensureCardFonts } from '../card/fonts'
import { CARD_H, CARD_W } from '../card/geometry'
import { paintCard } from '../card/paintCard'
import { cardCopy, describeCard, rowRightStrings } from '../copy'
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
import { StageStrip } from './StageStrip'
import type { CardStore } from '../createCard'
import type { TokenPose, TokenSide, TrayFrame, TrayRenderer } from '../tray/types'

export interface StageHandle {
  getRenderer: () => TrayRenderer
  togglePlay: () => void
}

interface LiveFlipSlot {
  startMs: number
  from: TokenSide
  to: TokenSide
  queued: TokenSide | null
  dir: 1 | -1
}

export function Stage(props: {
  store: CardStore
  mobile: boolean
  sheetOpen: boolean
  onCloseSheet?: () => void
  playing: boolean
  setPlaying: (next: boolean) => void
  reducedMotion: boolean
  setReducedMotion: (next: boolean) => void
  onBind: (handle: StageHandle) => void
}) {
  let stageRef: HTMLDivElement | undefined
  let canvasEl: HTMLCanvasElement | undefined

  const [stripVisible, setStripVisible] = createSignal(false)
  const [webglReady, setWebglReady] = createSignal(false)

  const flatRenderer: TrayRenderer = createFlatTrayRenderer(props.store.input().theme)
  let webglRenderer: TrayRenderer | null = null
  let activeRenderer: TrayRenderer = flatRenderer

  let currentPoses: TokenPose[] = restingPoses(
    props.store.primaryLayout(),
    props.store.faceCatalogue().indexOf
  )
  const activeFlips = new Map<number, LiveFlipSlot>()
  let debounceTimer: ReturnType<typeof setTimeout> | undefined
  let rafId = 0
  let playStartMs = 0
  let disposed = false

  const getScale = (): number => {
    if (!canvasEl) return 1
    const rect = canvasEl.getBoundingClientRect()
    const cssW = rect.width > 40 ? rect.width : 640
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    return Math.max(0.5, (cssW * dpr) / CARD_W)
  }

  const renderFrame = (frame: TrayFrame) => {
    if (!canvasEl || disposed) return
    const scale = getScale()
    const pxW = Math.max(1, Math.round(CARD_W * scale))
    const pxH = Math.max(1, Math.round(CARD_H * scale))
    if (canvasEl.width !== pxW || canvasEl.height !== pxH) {
      canvasEl.width = pxW
      canvasEl.height = pxH
    }
    const ctx = canvasEl.getContext('2d')
    if (!ctx) return
    activeRenderer.setTheme(props.store.input().theme)
    activeRenderer.setFaces(props.store.faceCatalogue().faces)
    paintCard(ctx, props.store.input(), frame, activeRenderer, scale)
  }

  const paintRest = () => {
    const layout = props.store.primaryLayout()
    const indexOf = props.store.faceCatalogue().indexOf
    currentPoses = restingPoses(layout, indexOf)
    renderFrame(restingFrame(layout, indexOf))
  }

  const stopRaf = () => {
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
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

  const startLiveWave = () => {
    if (disposed || props.playing) return
    const layout = props.store.primaryLayout()
    const target = restingPoses(layout, props.store.faceCatalogue().indexOf)

    if (props.reducedMotion) {
      activeFlips.clear()
      stopRaf()
      currentPoses = target
      renderFrame(restingFrame(layout, props.store.faceCatalogue().indexOf))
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
        renderFrame(restingFrame(layout, props.store.faceCatalogue().indexOf))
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

    // Sync copper overflow slots directly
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
      renderFrame(timeline.at(elapsed))
      rafId = requestAnimationFrame(step)
    }

    rafId = requestAnimationFrame(step)
  }

  props.onBind({
    getRenderer: () => activeRenderer,
    togglePlay,
  })

  // Trigger wave whenever model or waveTick updates; stop any active playback first.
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

  // Immediate repaint ONLY when theme, display mode, currency, or period changes (never on typed digits).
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

    const io =
      typeof IntersectionObserver !== 'undefined' && stageRef
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0]
              if (entry) setStripVisible(!entry.isIntersecting)
            },
            { threshold: 0.15 }
          )
        : null
    if (io && stageRef) io.observe(stageRef)

    // First paint immediately with 2D fallback, then warm fonts and swap in WebGL chunk after paint!
    paintRest()
    const copy = cardCopy(props.store.input(), props.store.primaryLayout())
    void ensureCardFonts(`${copy.leftHeadline} ${copy.rightHeadline} 0123456789€`).then(() => {
      if (!disposed && !props.playing && activeFlips.size === 0) paintRest()
    })

    // Load Three.js strictly after first paint so entry & first paint never wait on WebGL.
    requestAnimationFrame(() => {
      if (disposed) return
      void import('../tray/webglTray')
        .then(({ createWebglTrayRenderer }) => {
          if (disposed) return
          try {
            const gl = createWebglTrayRenderer(props.store.input().theme, () => {
              // WebGL context lost: seamlessly revert to 2D renderer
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
            // Headless / WebGL disabled: stay cleanly on flatTray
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
      mq?.removeEventListener('change', onMq)
      ro?.disconnect()
      io?.disconnect()
      webglRenderer?.dispose()
      flatRenderer.dispose()
    })
  })

  const jumpTop = () => {
    props.onCloseSheet?.()
    window.scrollTo({ top: 0, behavior: props.reducedMotion ? 'auto' : 'smooth' })
  }

  return (
    <>
      <Show when={props.mobile}>
        <StageStrip
          store={props.store}
          visible={stripVisible() || props.sheetOpen}
          onJumpTop={jumpTop}
        />
      </Show>

      <div
        ref={stageRef}
        class={styles.cardFrame}
        classList={{ [styles.cardFrameWebgl]: webglReady() }}
        data-theme-card={props.store.input().theme}
        data-renderer={webglReady() ? 'webgl' : 'flat'}
      >
        <canvas
          ref={canvasEl}
          class={styles.cardCanvas}
          data-test-id="where-it-went-canvas"
          role="img"
          aria-label={describeCard(props.store.input(), props.store.primaryLayout())}
        />
      </div>

      {/* Structured accessible text equivalent matching the visual tray */}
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
    </>
  )
}
