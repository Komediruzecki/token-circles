import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { ensureCardFonts } from '../../whereItWent/card/fonts'
import { formatMoneyWhole } from '../../whereItWent/copy'
import { paintColumnStage } from '../card/paintColumn'
import { paintJarLandscape } from '../card/paintLandscape'
import { createFlatColumnRenderer } from '../column/flatColumn'
import {
  fitLeaderRows,
  LANDSCAPE_STAGE,
  layerScreenY,
  makeUiTextMeasurer,
  phoneStageGeometry,
  resolveLeaderYs,
} from '../column/geometry'
import { JAR } from '../column/plan'
import { poseAt } from '../column/pour'
import { JAR_LOOP_DURATION_MS } from '../column/timeline'
import { jarCopy } from '../copy'
import styles from '../InTheJar.module.css'
import { getLoadedGoodImage, loadGoodImage } from '../scale/goodsImages'
import type { ThemeId } from '../../../core/themes'
import type { ColumnFrame, ColumnRenderer } from '../column/types'
import type { JarStore } from '../createJar'

/** How long the loaded jar rests before the one-shot presentation pour. */
export const AUTO_POUR_DELAY_MS = 2000

/**
 * A paint slower than this keeps the jar still until Pour again is pressed. Without a graphics card
 * one paint can take seconds and holds up the whole page, for as long as the pour lasts.
 */
export const SLOW_PAINT_MS = 150

/** WebGL paints timed with the picture finished: the first compiles the shaders, the second is what a paint costs. */
const TIMED_WEBGL_PAINTS = 2

/** Returns once the canvas holds its picture. Without this a clock only sees the GPU's commands being queued. */
const waitForPicture = (canvas: HTMLCanvasElement) => {
  const probe = document.createElement('canvas')
  probe.width = 1
  probe.height = 1
  const ctx = probe.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  ctx.drawImage(canvas, 0, 0, 1, 1, 0, 0, 1, 1)
  ctx.getImageData(0, 0, 1, 1)
}

// Track stores that have already played or yielded to user interaction so route switches and
// viewport breakpoint crossings never replay the one-shot presentation pour.
const autoPourConsumed = new WeakSet<JarStore>()

export interface JarFrameReadout {
  /** Stepped headline string (always one of the real running sums, never rolled). */
  headline: string
}

export interface JarPourOpacity {
  headAlpha: number
  subAlpha: number
  goodsAlpha: number
}

export interface JarStageHandle {
  getRenderer: () => ColumnRenderer
  ensureReady: () => Promise<ColumnRenderer>
  /** Returns the 2D glass painter when WebGL paints exceed SLOW_PAINT_MS; WebGL otherwise. */
  getAnimationRenderer: () => ColumnRenderer
  ensureAnimationReady: () => Promise<ColumnRenderer>
  getCanvas: () => HTMLCanvasElement | undefined
  togglePlay: () => void
  pourAgain: () => void
  cancelAutoPour: () => void
  /** Synchronously switch renderer uniforms and paint one frame inside `openTheme`'s callback. */
  redrawLook: (look: ThemeId) => void
}

/**
 * Live In the Jar stage for both desktop (transparent 4:3 card canvas over `tc-card`) and
 * phone (transparent column canvas over page `Ground` + full-width >= 30 px accessible tap bands).
 * Paints synchronously with the 2D glass renderer, then cross-fades to WebGL at rest (120 ms).
 */
export function JarStage(props: {
  store: JarStore
  view: 'card' | 'column'
  playing: boolean
  setPlaying: (next: boolean) => void
  reducedMotion: boolean
  litLayerIndex?: number | null
  userInteracting?: boolean
  onPickLayer?: (index: number) => void
  onFrame?: (readout: JarFrameReadout | null) => void
  onPourOpacity?: (opacity: JarPourOpacity) => void
  onBind: (handle: JarStageHandle) => void
}) {
  let canvasEl: HTMLCanvasElement | undefined
  let handoffCanvasEl: HTMLCanvasElement | undefined
  let frameEl: HTMLDivElement | undefined
  const bandRefs: (HTMLButtonElement | undefined)[] = []

  const [webglReady, setWebglReady] = createSignal(false)
  const [goodTick, setGoodTick] = createSignal(0)
  const [fontTick, setFontTick] = createSignal(0)
  const [stageWidth, setStageWidth] = createSignal(390)
  const [hoverLayer, setHoverLayer] = createSignal<number | null>(null)

  const flatRenderer = createFlatColumnRenderer(props.store.input().theme)
  let webglRenderer: ColumnRenderer | null = null
  let webglAvailable = false
  let pendingWebglSwap = false
  const activeRenderer = (): ColumnRenderer =>
    webglAvailable && webglRenderer ? webglRenderer : flatRenderer
  let resolveUpgrade: ((r: ColumnRenderer) => void) | null = null
  const upgradePromise = new Promise<ColumnRenderer>((resolve) => {
    resolveUpgrade = resolve
  })
  const ensureReady = async (): Promise<ColumnRenderer> => {
    const r = await upgradePromise
    await r.waitReady?.()
    return activeRenderer()
  }

  let rafId = 0
  let handoffRaf = 0
  let disposed = false
  let loopStartMs: number | null = null
  let loopInitialOffsetMs = 0
  let oneShotPlay = false
  let autoPourActive = false
  let autoPourCancelled = false
  let autoPourTimer: number | null = null
  let autoPourWaitCleanup: (() => void) | null = null
  let openingStartMs: number | null = null
  let openingDone = false
  let lastHeadlineKey: string | null = null

  // Smooth 200 ms highlight blend toward active/hovered year (Section 5.3)
  let hiBlendCurrent = 0
  let hiLayerTarget: number | null = null
  let lastPaintMs = 0

  // Paint-speed tracking: quickest non-first paint (for SLOW_PAINT_MS) + rolling 10-frame median (for 2x cap)
  let paintedWith: ColumnRenderer | null = null
  let quickestPaintMs: number | null = null
  let timedWebglPaints = 0
  let webglFrameMs: number | null = null
  const recentPaints: number[] = []
  let wasCappedMoving = false
  const uiMeasurer = makeUiTextMeasurer()

  const isSlowWebgl = (): boolean =>
    webglAvailable &&
    webglRenderer !== null &&
    webglFrameMs !== null &&
    webglFrameMs > SLOW_PAINT_MS

  const getAnimationRenderer = (): ColumnRenderer =>
    isSlowWebgl() ? flatRenderer : activeRenderer()

  const ensureAnimationReady = async (): Promise<ColumnRenderer> => {
    await ensureReady()
    // At rest there may have been one paint only, and the first says nothing about speed
    for (let i = 0; i < TIMED_WEBGL_PAINTS; i++) {
      if (disposed || !webglAvailable || timedWebglPaints >= TIMED_WEBGL_PAINTS) break
      paintFrame(window.performance.now())
    }
    return getAnimationRenderer()
  }

  const stageGeom = createMemo(() =>
    props.view === 'card' ? LANDSCAPE_STAGE : phoneStageGeometry(stageWidth(), JAR.h)
  )

  const currentLayout = createMemo(() => props.store.layout(stageGeom().columnHeight))
  const currentCopy = createMemo(() =>
    jarCopy(props.store.input(), currentLayout(), props.store.isExample(), props.store.eurRegion)
  )
  const leaderFit = createMemo(() => {
    void fontTick()
    return fitLeaderRows(currentCopy().layers, stageGeom(), uiMeasurer)
  })

  const emitSteppedHeadline = (headline: string | null) => {
    if (headline === lastHeadlineKey) return
    lastHeadlineKey = headline
    props.onFrame?.(headline !== null ? { headline } : null)
  }

  const medianRecentPaintMs = (): number => {
    if (recentPaints.length === 0) return 0
    const sorted = [...recentPaints].sort((a, b) => a - b)
    return sorted[sorted.length >> 1] ?? 0
  }

  const completePendingWebglHandoff = () => {
    if (!pendingWebglSwap || !webglRenderer || props.playing || disposed) return
    pendingWebglSwap = false

    // Snapshot the current 2D canvas into the hand-off layer for a 120 ms cross-fade at rest
    if (
      !props.reducedMotion &&
      canvasEl &&
      handoffCanvasEl &&
      canvasEl.width > 0 &&
      canvasEl.height > 0
    ) {
      const overlay = handoffCanvasEl
      overlay.width = canvasEl.width
      overlay.height = canvasEl.height
      const hctx = overlay.getContext('2d')
      if (hctx) {
        hctx.clearRect(0, 0, overlay.width, overlay.height)
        hctx.drawImage(canvasEl, 0, 0)
        overlay.style.transition = 'none'
        overlay.style.opacity = '1'
        if (handoffRaf) cancelAnimationFrame(handoffRaf)
        handoffRaf = requestAnimationFrame(() => {
          handoffRaf = 0
          if (disposed) return
          overlay.style.transition = ''
          overlay.style.opacity = '0'
        })
      }
    }

    webglAvailable = true
    setWebglReady(true)
    schedulePaint()
  }

  const paintFrame = (nowMs: number, lookOverride?: ThemeId) => {
    const canvas = canvasEl
    if (!canvas) return
    const paintStart = window.performance.now()
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const inp = props.store.input()
    const activeLook: ThemeId = lookOverride ?? inp.theme
    const geom = stageGeom()
    const layout = currentLayout()
    const copy = currentCopy()
    const renderer = props.playing && isSlowWebgl() ? flatRenderer : activeRenderer()
    renderer.setLook(activeLook)

    // Sync canvas backing resolution to exact devicePixelRatio
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1))
    const cssW = props.view === 'card' ? frameEl?.clientWidth || geom.w : geom.w
    const scale = (cssW / geom.w) * dpr
    const targetW = Math.max(1, Math.round(geom.w * scale))
    const targetH = Math.max(1, Math.round(geom.h * scale))
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW
      canvas.height = targetH
    }

    // Update smooth 200 ms year highlight blend
    const litIdx =
      props.litLayerIndex !== undefined && props.litLayerIndex !== null
        ? props.litLayerIndex
        : hoverLayer()
    const dt = lastPaintMs > 0 ? Math.min(100, Math.max(0, nowMs - lastPaintMs)) : 16
    lastPaintMs = nowMs
    const blendStep = props.reducedMotion ? 1 : dt / 200
    let hiAnimating = false
    if (litIdx !== null) {
      hiLayerTarget = litIdx
      if (hiBlendCurrent < 0.995) {
        hiBlendCurrent = Math.min(1, hiBlendCurrent + blendStep)
        hiAnimating = true
      } else {
        hiBlendCurrent = 1
      }
    } else if (hiBlendCurrent > 0.005) {
      hiBlendCurrent = Math.max(0, hiBlendCurrent - blendStep)
      hiAnimating = true
      if (hiBlendCurrent <= 0.005) {
        hiBlendCurrent = 0
        hiLayerTarget = null
      }
    } else {
      hiLayerTarget = null
    }

    // Determine timeline time (anchor on first rAF tick so Safari/iOS timestamps never skew)
    let loopMs = 0
    if (props.playing && !props.reducedMotion) {
      if (loopStartMs === null) {
        loopStartMs = nowMs - loopInitialOffsetMs
      }
      const elapsed = Math.max(0, nowMs - loopStartMs)
      if (oneShotPlay && elapsed >= JAR_LOOP_DURATION_MS) {
        oneShotPlay = false
        autoPourActive = false
        loopStartMs = null
        props.setPlaying(false)
        loopMs = 0
      } else {
        loopMs = elapsed % JAR_LOOP_DURATION_MS
      }
    } else {
      loopStartMs = null
      if (!props.playing) {
        autoPourActive = false
        oneShotPlay = false
      }
    }

    // Opening light rise (590 ms once on first paint, Section 5.3)
    let openingMs: number | null = null
    if (!openingDone && !props.reducedMotion && !props.playing && !layout.isEmpty) {
      if (openingStartMs === null) openingStartMs = nowMs
      const el = nowMs - openingStartMs
      if (el < 590) {
        openingMs = el
      } else {
        openingDone = true
      }
    }

    // Live tactile pour burst overlay when pressing +100 / +1,000 at rest (Section 5.4)
    const activeBursts = props.store.bursts().filter((b) => nowMs - b.startMs < 1100)
    const latestBurst = activeBursts.length > 0 ? activeBursts[activeBursts.length - 1]! : null
    const liveBurst = latestBurst
      ? {
          layerIndex: latestBurst.layerIndex,
          elapsedMs: Math.max(0, nowMs - latestBurst.startMs),
          count: latestBurst.isLarge ? 3 : 1,
        }
      : null

    const pose = poseAt(layout.plan, loopMs, {
      phone: props.view === 'column',
      openingMs,
      highlightLayer: hiLayerTarget,
      highlightBlend: hiBlendCurrent,
      liveBurst,
    })

    const frame: ColumnFrame = {
      look: activeLook,
      plan: layout.plan,
      pose,
      layout,
    }

    // Emit stepped running sum ONLY when a closed year changes, and push opacities via refs (zero 60fps re-renders)
    const isMoving =
      (props.playing && !props.reducedMotion) ||
      openingMs !== null ||
      activeBursts.length > 0 ||
      hiAnimating

    if (props.view === 'column') {
      for (let i = 0; i < layout.layers.length; i++) {
        const el = bandRefs[i]
        if (el) {
          const bandAlpha = pose.years[i] ?? 1
          el.style.opacity = bandAlpha < 0.999 ? String(bandAlpha) : ''
        }
      }
      const headAlpha =
        pose.kept < 0 ? pose.head : pose.step[0] > 0.01 ? pose.step[0] : pose.step[1]
      const subAlpha = pose.kept < 0 ? pose.head : pose.kept === 0 ? pose.step[1] : 1
      props.onPourOpacity?.({ headAlpha, subAlpha, goodsAlpha: pose.goods })

      const isMovingPour = props.playing && !props.reducedMotion && loopMs >= 1200 && loopMs < 6900
      if (isMovingPour && !layout.isEmpty && inp.display === 'amounts' && !layout.plan.goal) {
        const steppedCents =
          pose.kept < 0
            ? layout.totalCents
            : pose.step[0] > 0.01 && pose.prevRunningCents !== null
              ? pose.prevRunningCents
              : pose.runningCents
        emitSteppedHeadline(formatMoneyWhole(steppedCents, inp.currency))
      } else {
        emitSteppedHeadline(null)
      }
    }

    // Dynamic min(dpr, 2) cap while moving if median of last 10 paints > 10 ms (Section 3.9)
    const shouldCap = isMoving && dpr > 2 && medianRecentPaintMs() > 10
    const rendererScale = shouldCap ? (cssW / geom.w) * 2 : scale
    wasCappedMoving = shouldCap

    const goodImage =
      copy.scaleObject && copy.scaleObject !== 'custom'
        ? getLoadedGoodImage(copy.scaleObject, activeLook)
        : null

    if (props.view === 'card') {
      paintJarLandscape(ctx, { ...inp, theme: activeLook }, frame, renderer, scale, {
        isExample: props.store.isExample(),
        eurRegion: props.store.eurRegion,
        goodImage,
        paintSurface: false,
        rendererScale,
      })
    } else {
      ctx.save()
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      ctx.clearRect(0, 0, geom.w, geom.h)
      paintColumnStage(ctx, frame, copy, geom, renderer, scale, {
        drawAmounts: false,
        rendererScale,
        leaderFit: leaderFit(),
      })
      ctx.restore()
    }

    const timed = renderer === webglRenderer && timedWebglPaints < TIMED_WEBGL_PAINTS
    if (timed) waitForPicture(canvas)
    const paintMs = window.performance.now() - paintStart
    if (timed && ++timedWebglPaints === TIMED_WEBGL_PAINTS) webglFrameMs = paintMs
    if (renderer !== paintedWith) {
      if (!(props.playing && renderer === flatRenderer && webglAvailable)) {
        quickestPaintMs = null
        recentPaints.length = 0
        paintedWith = renderer
      }
    } else {
      quickestPaintMs = Math.min(quickestPaintMs ?? paintMs, paintMs)
      recentPaints.push(paintMs)
      if (recentPaints.length > 10) recentPaints.shift()
    }

    if (!props.playing && pendingWebglSwap) {
      completePendingWebglHandoff()
    }

    // Pause frame loop while tab is hidden (Section 5.3)
    const tabHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
    const needsNext = !tabHidden && (isMoving || wasCappedMoving)
    if (needsNext && !disposed) {
      if (!isMoving && wasCappedMoving) {
        // Trigger one final full-resolution paint at rest
        wasCappedMoving = false
      }
      rafId = requestAnimationFrame(paintNow)
    }
  }

  const paintNow = (nowMs: number) => {
    rafId = 0
    paintFrame(nowMs)
  }

  const schedulePaint = () => {
    if (disposed || rafId !== 0) return
    rafId = requestAnimationFrame(paintNow)
  }

  const redrawLook = (nextLook: ThemeId) => {
    if (disposed) return
    flatRenderer.setLook(nextLook)
    webglRenderer?.setLook(nextLook)
    paintFrame(window.performance.now(), nextLook)
  }

  const clearAutoPourSchedule = () => {
    if (autoPourTimer !== null) {
      window.clearTimeout(autoPourTimer)
      autoPourTimer = null
    }
    if (autoPourWaitCleanup) {
      autoPourWaitCleanup()
      autoPourWaitCleanup = null
    }
  }

  const cancelAutoPour = () => {
    autoPourCancelled = true
    autoPourConsumed.add(props.store)
    clearAutoPourSchedule()
    if (autoPourActive) {
      autoPourActive = false
      oneShotPlay = false
      loopStartMs = null
      emitSteppedHeadline(null)
      props.setPlaying(false)
      schedulePaint()
    }
  }

  const startPour = (isAuto: boolean) => {
    if (props.reducedMotion || currentLayout().isEmpty) return
    openingDone = true
    oneShotPlay = true
    autoPourActive = isAuto
    // Section 5.3: "Pour again" starts at 1200 ms (beginning of leave -> empty -> pour)
    loopStartMs = null
    loopInitialOffsetMs = 1200
    props.setPlaying(true)
    schedulePaint()
  }

  const togglePlay = () => {
    if (props.reducedMotion) return
    autoPourCancelled = true
    autoPourConsumed.add(props.store)
    clearAutoPourSchedule()
    autoPourActive = false
    oneShotPlay = false
    if (props.playing) {
      loopStartMs = null
      emitSteppedHeadline(null)
      props.setPlaying(false)
      schedulePaint()
    } else {
      openingDone = true
      loopStartMs = null
      loopInitialOffsetMs = 0
      props.setPlaying(true)
      schedulePaint()
    }
  }

  const pourAgain = () => {
    if (props.reducedMotion) return
    autoPourCancelled = true
    autoPourConsumed.add(props.store)
    clearAutoPourSchedule()
    startPour(false)
  }

  // Load studio good cut-out on demand whenever the chosen first good or look changes
  createEffect(() => {
    const obj = currentCopy().scaleObject
    const theme = props.store.input().theme
    if (!obj || obj === 'custom') return
    if (getLoadedGoodImage(obj, theme)) return
    void loadGoodImage(obj, theme, 5000).then((img) => {
      if (img && !disposed) {
        setGoodTick((t) => t + 1)
      }
    })
  })

  const trackDeps = (..._deps: unknown[]): void => {
    // Registers reactive Solid reads for createEffect tracking.
  }

  createEffect(() => {
    trackDeps(
      currentLayout(),
      currentCopy(),
      props.store.input(),
      props.store.isExample(),
      props.store.burstSeq(),
      props.playing,
      props.reducedMotion,
      props.litLayerIndex,
      hoverLayer(),
      webglReady(),
      goodTick(),
      stageWidth()
    )
    schedulePaint()
  })

  // Cancel any pending or active presentation auto-pour on deliberate edits, pours, sheets, or reduced motion
  createEffect(
    on(
      () => [props.store.input(), props.store.burstSeq()] as const,
      () => {
        cancelAutoPour()
      },
      { defer: true }
    )
  )

  createEffect(() => {
    if (
      props.reducedMotion ||
      props.userInteracting ||
      (props.litLayerIndex !== undefined && props.litLayerIndex !== null)
    ) {
      cancelAutoPour()
    }
  })

  onMount(() => {
    props.onBind({
      getRenderer: activeRenderer,
      ensureReady,
      getAnimationRenderer,
      ensureAnimationReady,
      getCanvas: () => canvasEl,
      togglePlay,
      pourAgain,
      cancelAutoPour,
      redrawLook,
    })

    // Resume frame loop cleanly if tab becomes visible again
    const onVisibilityResume = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        schedulePaint()
      }
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityResume)
    }

    const observedEl = frameEl
    if (observedEl && typeof ResizeObserver !== 'undefined') {
      const updateWidth = () => {
        const w = observedEl.clientWidth
        if (w > 0) setStageWidth(w)
      }
      updateWidth()
      const ro = new ResizeObserver(updateWidth)
      ro.observe(observedEl)
      onCleanup(() => {
        ro.disconnect()
      })
    }

    const fontsReady = ensureCardFonts('0123456789€$£%In the Jar').then(() => {
      if (!disposed) {
        setFontTick((n) => n + 1)
        schedulePaint()
      }
    })

    const canAutoPour = () =>
      !disposed &&
      !autoPourCancelled &&
      !autoPourConsumed.has(props.store) &&
      !props.reducedMotion &&
      !props.playing &&
      !props.userInteracting &&
      (props.litLayerIndex === undefined || props.litLayerIndex === null) &&
      !currentLayout().isEmpty

    const schedulePresentationPour = () => {
      if (!canAutoPour()) return
      clearAutoPourSchedule()

      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        const onVisible = () => {
          if (document.visibilityState !== 'hidden') {
            document.removeEventListener('visibilitychange', onVisible)
            autoPourWaitCleanup = null
            schedulePresentationPour()
          }
        }
        document.addEventListener('visibilitychange', onVisible)
        autoPourWaitCleanup = () => {
          document.removeEventListener('visibilitychange', onVisible)
        }
        return
      }

      if (quickestPaintMs === null) schedulePaint()
      autoPourTimer = window.setTimeout(() => {
        autoPourTimer = null
        if (!canAutoPour()) return
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          schedulePresentationPour()
          return
        }
        if (quickestPaintMs === null && paintedWith !== null) {
          schedulePresentationPour()
          return
        }
        autoPourConsumed.add(props.store)
        const slow =
          paintedWith === webglRenderer
            ? isSlowWebgl()
            : quickestPaintMs !== null && quickestPaintMs > SLOW_PAINT_MS
        if (slow) return
        startPour(true)
      }, AUTO_POUR_DELAY_MS)
    }

    if (canAutoPour()) {
      void Promise.allSettled([ensureReady(), fontsReady]).then(() => {
        schedulePresentationPour()
      })
    }

    // Lazy upgrade to WebGL ray-traced glass after first paint (never swaps mid-pour)
    const upgradeTimer = window.setTimeout(() => {
      if (disposed) {
        resolveUpgrade?.(flatRenderer)
        return
      }
      void import('../column/webglColumn')
        .then(({ createWebglColumnRenderer }) => {
          if (disposed) {
            resolveUpgrade?.(flatRenderer)
            return
          }
          try {
            const gl = createWebglColumnRenderer(
              props.store.input().theme,
              () => {
                webglAvailable = false
                pendingWebglSwap = false
                setWebglReady(false)
                schedulePaint()
              },
              () => {
                if (!disposed) schedulePaint()
              },
              () => {
                if (disposed || !webglRenderer) return
                if (props.playing) {
                  pendingWebglSwap = true
                } else {
                  webglAvailable = true
                  setWebglReady(true)
                  schedulePaint()
                }
              }
            )
            webglRenderer = gl
            resolveUpgrade?.(gl)
            if (props.playing) {
              pendingWebglSwap = true
            } else {
              pendingWebglSwap = true
              completePendingWebglHandoff()
            }
          } catch {
            resolveUpgrade?.(flatRenderer)
          }
        })
        .catch(() => {
          resolveUpgrade?.(flatRenderer)
        })
    }, 16)

    onCleanup(() => {
      disposed = true
      clearAutoPourSchedule()
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityResume)
      }
      if (handoffRaf) cancelAnimationFrame(handoffRaf)
      window.clearTimeout(upgradeTimer)
      if (rafId) cancelAnimationFrame(rafId)
      webglRenderer?.dispose()
      webglRenderer = null
      flatRenderer.dispose()
    })
  })

  // Desktop hit-testing on 4:3 card canvas (glass tokens OR bent leader label/amount)
  const hitTestDesktop = (clientX: number, clientY: number): number | null => {
    if (props.view !== 'card' || !canvasEl) return null
    const rect = canvasEl.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const x = ((clientX - rect.left) / rect.width) * LANDSCAPE_STAGE.w
    const y = ((clientY - rect.top) / rect.height) * LANDSCAPE_STAGE.h
    if (x < LANDSCAPE_STAGE.colLeft - 12 || x > leaderFit().amountRight + 16) return null
    const layout = currentLayout()
    const rawYs = layout.layers.map((l) =>
      layerScreenY(LANDSCAPE_STAGE.footY, l.midY, LANDSCAPE_STAGE.pxPerUnit)
    )
    const topBound =
      layerScreenY(LANDSCAPE_STAGE.footY, layout.columnHeight, LANDSCAPE_STAGE.pxPerUnit) + 8
    const resolvedYs = resolveLeaderYs(rawYs, LANDSCAPE_STAGE.minLabelGap, topBound)

    for (let i = 0; i < layout.layers.length; i++) {
      const l = layout.layers[i]!
      if (x <= LANDSCAPE_STAGE.colLeft + LANDSCAPE_STAGE.colWidth + 8) {
        const topY = layerScreenY(LANDSCAPE_STAGE.footY, l.top, LANDSCAPE_STAGE.pxPerUnit)
        const botY = layerScreenY(LANDSCAPE_STAGE.footY, l.bottom, LANDSCAPE_STAGE.pxPerUnit)
        if (y >= topY - 4 && y <= botY + 4) return i
      } else {
        const ly = resolvedYs[i]
        if (ly !== undefined && Math.abs(y - ly) <= LANDSCAPE_STAGE.minLabelGap * 0.5) return i
      }
    }
    return null
  }

  // Phone full-width accessible tap bands (>= 30 px) aligned strictly to resolved leader Y centers
  const phoneLayerBands = createMemo(() => {
    if (props.view !== 'column') return []
    const geom = stageGeom()
    const layout = currentLayout()
    const copy = currentCopy()
    if (layout.layers.length === 0) return []

    const isGoal = Boolean(layout.plan.goal)
    const rawYs = layout.layers.map((l) => layerScreenY(geom.footY, l.midY, geom.pxPerUnit))
    if (isGoal && layout.plan.goal) {
      rawYs.push(layerScreenY(geom.footY, layout.plan.goal.y, geom.pxPerUnit))
    }
    const topBound = layerScreenY(geom.footY, layout.columnHeight, geom.pxPerUnit) + 8
    const resolvedYs = resolveLeaderYs(rawYs, geom.minLabelGap, topBound, isGoal)

    return layout.layers.map((layer, idx) => {
      const topY = layerScreenY(geom.footY, layer.top, geom.pxPerUnit)
      const botY = layerScreenY(geom.footY, layer.bottom, geom.pxPerUnit)
      const midY = resolvedYs[idx] ?? layerScreenY(geom.footY, layer.midY, geom.pxPerUnit)
      const height = Math.max(30, Math.min(Math.max(30, botY - topY), geom.minLabelGap + 6))
      const top = Math.max(0, midY - height * 0.5)
      return {
        id: layer.id,
        idx,
        top,
        height,
        label: copy.layers[idx]?.label ?? layer.label,
        value: copy.layers[idx]?.value ?? '',
        ariaLabel: copy.layers[idx]?.ariaLabel ?? `${layer.label}. Edit`,
      }
    })
  })

  return (
    <div
      ref={frameEl}
      class={props.view === 'card' ? styles.cardFrame : styles.columnFrame}
      classList={{ [styles.cardFrameWebgl]: webglReady() }}
      style={props.view === 'column' ? { height: `${stageGeom().h}px` } : undefined}
      data-test-id="in-the-jar-stage"
      data-renderer={webglReady() ? 'webgl' : 'flat'}
      data-playing={props.playing ? '1' : '0'}
    >
      <canvas
        ref={canvasEl}
        class={styles.stageCanvas}
        classList={{ [styles.stageCanvasPointer]: props.view === 'card' && hoverLayer() !== null }}
        data-test-id="in-the-jar-canvas"
        aria-label={currentCopy().altText}
        role="img"
        onMouseMove={(e) => {
          if (props.view !== 'card') return
          setHoverLayer(hitTestDesktop(e.clientX, e.clientY))
        }}
        onMouseLeave={() => {
          if (hoverLayer() !== null) setHoverLayer(null)
        }}
        on:click={(e: MouseEvent) => {
          if (props.view !== 'card' || !props.onPickLayer) return
          const hit = hitTestDesktop(e.clientX, e.clientY)
          if (hit !== null) {
            cancelAutoPour()
            props.onPickLayer(hit)
          }
        }}
      />

      <canvas ref={handoffCanvasEl} class={styles.handoffCanvas} aria-hidden="true" />

      <Show when={props.view === 'column' && phoneLayerBands().length > 0}>
        <div class={styles.layerOverlay} role="group" aria-label="Jar layers">
          <For each={phoneLayerBands()}>
            {(band) => {
              const isLit = () =>
                props.litLayerIndex !== undefined &&
                props.litLayerIndex !== null &&
                props.litLayerIndex === band.idx
              return (
                <button
                  ref={(el) => {
                    bandRefs[band.idx] = el
                  }}
                  type="button"
                  class={styles.layerBandBtn}
                  classList={{
                    [styles.layerBandLit]: isLit(),
                  }}
                  style={{
                    top: `${band.top}px`,
                    height: `${band.height}px`,
                    'font-size': `${leaderFit().amountFontSize}px`,
                  }}
                  data-test-id={`jar-layer-band-${band.idx}`}
                  data-layer-id={band.id}
                  aria-label={band.ariaLabel}
                  aria-haspopup="dialog"
                  on:click={() => {
                    cancelAutoPour()
                    props.onPickLayer?.(band.idx)
                  }}
                >
                  <span class={styles.layerBandAmount}>{band.value}</span>
                </button>
              )
            }}
          </For>
        </div>
      </Show>
    </div>
  )
}
