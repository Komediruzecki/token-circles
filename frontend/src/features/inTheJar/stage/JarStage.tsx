import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { ensureCardFonts } from '../../whereItWent/card/fonts'
import { formatMoneyWhole } from '../../whereItWent/copy'
import { CARD_PALETTES } from '../../whereItWent/tones'
import { paintColumnStage, resolveStagePlacements } from '../card/paintColumn'
import { paintJarLandscape } from '../card/paintLandscape'
import { createFlatColumnRenderer } from '../column/flatColumn'
import { LANDSCAPE_STAGE, layerScreenY, phoneStageGeometry } from '../column/geometry'
import { getLoadedPileAtlas, loadPileAtlas, onPileAtlasReady } from '../column/pourData'
import { buildColumnScene, poseScene } from '../column/scene'
import { JAR_LOOP_DURATION_MS } from '../column/timeline'
import { jarCopy } from '../copy'
import { resolveGoodPriceCents } from '../goods'
import styles from '../InTheJar.module.css'
import { getLoadedCustomScaleCoin, loadCustomScaleCoin } from '../scale/customCoinLoader'
import { getLoadedScalePlate, loadScalePlate } from '../scale/scaleObjects'
import type { ColumnRenderer } from '../column/types'
import type { JarStore } from '../createJar'

/** How long the loaded jar rests before the one-shot presentation pour. */
export const AUTO_POUR_DELAY_MS = 2000

/**
 * A paint slower than this keeps the jar still until Pour again is pressed. Without a graphics card
 * one paint can take seconds and holds up the whole page, for as long as the pour lasts.
 */
export const SLOW_PAINT_MS = 150

// Track stores that have already played or yielded to user interaction so route switches and
// viewport breakpoint crossings never replay the one-shot presentation pour.
const autoPourConsumed = new WeakSet<JarStore>()

export interface JarFrameReadout {
  headline: string
  layerValues: string[]
  rowRights: string[]
}

export interface JarStageHandle {
  getRenderer: () => ColumnRenderer
  ensureReady: () => Promise<ColumnRenderer>
  getCanvas: () => HTMLCanvasElement | undefined
  togglePlay: () => void
  pourAgain: () => void
  cancelAutoPour: () => void
}

/**
 * Live Core Sample stage for both desktop (4:3 editorial card) and phone (live column + accessible
 * full-width tap bands for every layer).
 * Paints immediately with the 2D flat renderer, lazy-loads the 25-height-class Rapier3D binary
 * `piles.bin`, and upgrades lazily to Three.js WebGL PBR post-paint.
 * Emits `onFrame(readout)` whenever formatted headline/layer/goods figures change during playback.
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
  onBind: (handle: JarStageHandle) => void
}) {
  let canvasEl: HTMLCanvasElement | undefined
  let frameEl: HTMLDivElement | undefined

  const [webglReady, setWebglReady] = createSignal(false)
  const [plateTick, setPlateTick] = createSignal(0)
  const [atlasTick, setAtlasTick] = createSignal(getLoadedPileAtlas() ? 1 : 0)
  const [stageWidth, setStageWidth] = createSignal(350)
  const [hoverLayer, setHoverLayer] = createSignal<number | null>(null)
  const [overlayAmountFont, setOverlayAmountFont] = createSignal(17)
  const [liveLayerValues, setLiveLayerValues] = createSignal<string[] | null>(null)

  const flatRenderer = createFlatColumnRenderer(props.store.input().theme)
  let webglRenderer: ColumnRenderer | null = null
  let webglAvailable = false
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
  let lastReadoutKey: string | null = null

  // Smooth dim interpolation toward active/lit layer (200ms)
  let dimCurrent: number[] = []
  let lastPaintMs = 0

  // The quickest paint with the renderer in use, but for its first, which also builds the shaders.
  let paintedWith: ColumnRenderer | null = null
  let quickestPaintMs: number | null = null

  const stageGeom = createMemo(() =>
    props.view === 'card' ? LANDSCAPE_STAGE : phoneStageGeometry(stageWidth(), 556)
  )

  const currentLayout = createMemo(() => props.store.layout(stageGeom().columnHeight))
  const currentScene = createMemo(() => {
    // Subscribe to atlas readiness so scene rebuilds immediately once `piles.bin` decodes
    void atlasTick()
    const inp = props.store.input()
    const goodPricesCents = inp.goods.map((g) =>
      resolveGoodPriceCents(g, inp, props.store.eurRegion)
    )
    return buildColumnScene(currentLayout(), inp.theme, { goodPricesCents })
  })
  const currentCopy = createMemo(() =>
    jarCopy(props.store.input(), currentLayout(), props.store.isExample(), props.store.eurRegion)
  )

  const emitReadout = (next: JarFrameReadout | null, key: string | null) => {
    if (key === lastReadoutKey) return
    lastReadoutKey = key
    if (props.view === 'column') {
      setLiveLayerValues(next ? next.layerValues : null)
    }
    props.onFrame?.(next)
  }

  const paintNow = (nowMs: number) => {
    rafId = 0
    const canvas = canvasEl
    if (!canvas) return
    const paintStart = window.performance.now()
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const inp = props.store.input()
    const geom = stageGeom()
    const scene = currentScene()
    const copy = currentCopy()
    const n = scene.layers.length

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

    // Update smooth 200ms dim vector
    const litIdx =
      props.litLayerIndex !== undefined && props.litLayerIndex !== null
        ? props.litLayerIndex
        : hoverLayer()
    if (dimCurrent.length !== n) {
      dimCurrent = Array.from({ length: n }, (_, i) => (litIdx !== null && litIdx !== i ? 1 : 0))
    }
    const dt = lastPaintMs > 0 ? Math.min(100, Math.max(0, nowMs - lastPaintMs)) : 16
    lastPaintMs = nowMs
    const step = props.reducedMotion ? 1 : dt / 200
    let dimAnimating = false
    for (let i = 0; i < n; i++) {
      const want = litIdx !== null && litIdx !== i ? 1 : 0
      const cur = dimCurrent[i]!
      if (Math.abs(want - cur) > 0.005) {
        dimCurrent[i] = cur + Math.sign(want - cur) * Math.min(Math.abs(want - cur), step)
        dimAnimating = true
      } else {
        dimCurrent[i] = want
      }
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
      // Reduced motion only holds a pour: it is still the one that ends by itself.
      if (!props.playing) {
        autoPourActive = false
        oneShotPlay = false
      }
    }

    let openingMs: number | null = null
    if (!openingDone && !props.reducedMotion && !props.playing && !scene.layout.isEmpty) {
      if (openingStartMs === null) openingStartMs = nowMs
      const el = nowMs - openingStartMs
      if (el < 870) {
        openingMs = el
      } else {
        openingDone = true
      }
    }

    const activeBursts = props.store.bursts().filter((b) => nowMs - b.startMs < 1100)
    const frame = poseScene(scene, loopMs, dimCurrent, {
      openingMs,
      bursts: activeBursts,
      nowMs,
    })

    // Emit live synced headline, layer amounts, and goods counts during rewind/pour; null at rest
    const isMovingLoop = props.playing && !props.reducedMotion && loopMs > 1200 && loopMs < 6800
    if (isMovingLoop && !frame.layout.isEmpty) {
      if (inp.display === 'shares') {
        // Hide amounts invariant: emit shares-only copy with zero currency symbols or amounts
        const layerValues = copy.layers.map((l) => l.value)
        const rowRights = copy.pageRows.map((r) => r.right)
        const readout: JarFrameReadout = { headline: copy.headline, layerValues, rowRights }
        emitReadout(
          readout,
          `shares:${copy.headline}|${layerValues.join(',')}|${rowRights.join(',')}`
        )
      } else {
        const headline = formatMoneyWhole(frame.displayTotalCents, inp.currency)
        const layerValues = frame.layerCents.map((c) => formatMoneyWhole(c, inp.currency))
        const liveCopy =
          frame.displayTotalCents === frame.layout.totalCents
            ? copy
            : jarCopy(
                inp,
                { ...frame.layout, totalCents: frame.displayTotalCents },
                props.store.isExample(),
                props.store.eurRegion
              )
        const rowRights = liveCopy.pageRows.map((r) => r.right)
        const readout: JarFrameReadout = { headline, layerValues, rowRights }
        emitReadout(readout, `${headline}|${layerValues.join(',')}|${rowRights.join(',')}`)
      }
    } else {
      emitReadout(null, null)
    }

    const plateImage = copy.scaleObject ? getLoadedScalePlate(copy.scaleObject, inp.theme) : null
    const customCoinBitmap =
      copy.scaleObject === 'custom'
        ? getLoadedCustomScaleCoin(inp.customGood.name.trim() || 'I', inp.theme)
        : null

    if (props.view === 'card') {
      paintJarLandscape(ctx, inp, frame, activeRenderer(), scale, {
        isExample: props.store.isExample(),
        eurRegion: props.store.eurRegion,
        plateImage,
        customCoinBitmap,
        highlightLayerIndex: litIdx,
      })
    } else {
      const pal = CARD_PALETTES[inp.theme]
      ctx.save()
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      ctx.fillStyle = pal.ground
      ctx.fillRect(0, 0, geom.w, geom.h)
      const placement = resolveStagePlacements(ctx, geom, copy, copy.scaleObject)
      if (placement.amountFontSize !== overlayAmountFont()) {
        setOverlayAmountFont(placement.amountFontSize)
      }
      paintColumnStage(ctx, inp, frame, copy, geom, activeRenderer(), scale, {
        plateImage,
        customCoinBitmap,
        drawAmounts: false,
        customInitial: inp.customGood.name.trim() || 'I',
      })
      ctx.restore()
    }

    const paintMs = window.performance.now() - paintStart
    const renderer = activeRenderer()
    if (renderer !== paintedWith) quickestPaintMs = null
    else quickestPaintMs = Math.min(quickestPaintMs ?? paintMs, paintMs)
    paintedWith = renderer

    const needsNext =
      (props.playing && !props.reducedMotion) ||
      openingMs !== null ||
      activeBursts.length > 0 ||
      dimAnimating
    if (needsNext && !disposed) {
      rafId = requestAnimationFrame(paintNow)
    }
  }

  const schedulePaint = () => {
    if (disposed || rafId !== 0) return
    rafId = requestAnimationFrame(paintNow)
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
      emitReadout(null, null)
      props.setPlaying(false)
      schedulePaint()
    }
  }

  const startPour = (isAuto: boolean) => {
    if (props.reducedMotion || currentLayout().isEmpty) return
    openingDone = true
    oneShotPlay = true
    autoPourActive = isAuto
    // Start just past the 1200 ms rest hold so the very first rAF frame enters the rewind
    loopStartMs = null
    loopInitialOffsetMs = 1240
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
      emitReadout(null, null)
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

  // Trigger photographic scale plate OR lazy 3D custom copper coin preloading on change
  createEffect(() => {
    const obj = currentCopy().scaleObject
    const theme = props.store.input().theme
    if (!obj) return
    if (obj === 'custom') {
      const initial = props.store.input().customGood.name.trim() || 'I'
      if (getLoadedCustomScaleCoin(initial, theme)) return
      void loadCustomScaleCoin(initial, theme).then(() => {
        if (!disposed) setPlateTick((t) => t + 1)
      })
      return
    }
    if (getLoadedScalePlate(obj, theme)) return
    void loadScalePlate(obj, theme, 5000).then((img) => {
      if (img && !disposed) {
        setPlateTick((t) => t + 1)
      }
    })
  })

  const trackDeps = (..._deps: unknown[]): void => {
    // Registers reactive Solid reads for createEffect tracking.
  }

  // Repaint on any reactive state change
  createEffect(() => {
    trackDeps(
      currentScene(),
      currentCopy(),
      props.store.input(),
      props.store.isExample(),
      props.store.burstSeq(),
      props.playing,
      props.reducedMotion,
      props.litLayerIndex,
      hoverLayer(),
      webglReady(),
      plateTick(),
      atlasTick(),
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
      getCanvas: () => canvasEl,
      togglePlay,
      pourAgain,
      cancelAutoPour,
    })

    // Lazy-fetch the 25-height-class Rapier3D binary pile atlas
    const unsubAtlas = onPileAtlasReady(() => {
      if (!disposed) setAtlasTick((t) => t + 1)
    })
    const atlasReady = loadPileAtlas()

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
      if (!disposed) schedulePaint()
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

      // Only a second paint tells how quickly this device draws.
      if (quickestPaintMs === null) schedulePaint()
      autoPourTimer = window.setTimeout(() => {
        autoPourTimer = null
        if (!canAutoPour()) return
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          schedulePresentationPour()
          return
        }
        if (quickestPaintMs === null && paintedWith !== null) {
          // WebGL took over in a hidden tab and has painted once since: rest again, for its second.
          schedulePresentationPour()
          return
        }
        autoPourConsumed.add(props.store)
        if (quickestPaintMs !== null && quickestPaintMs > SLOW_PAINT_MS) return
        startPour(true)
      }, AUTO_POUR_DELAY_MS)
    }

    if (canAutoPour()) {
      void Promise.allSettled([ensureReady(), atlasReady, fontsReady]).then(() => {
        schedulePresentationPour()
      })
    }

    // Lazy upgrade to Three.js PBR WebGL after first paint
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
                setWebglReady(false)
                schedulePaint()
              },
              () => {
                if (!disposed) schedulePaint()
              },
              () => {
                if (disposed || !webglRenderer) return
                webglAvailable = true
                setWebglReady(true)
                schedulePaint()
              }
            )
            webglRenderer = gl
            webglAvailable = true
            setWebglReady(true)
            resolveUpgrade?.(gl)
            schedulePaint()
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
      unsubAtlas()
      window.clearTimeout(upgradeTimer)
      if (rafId) cancelAnimationFrame(rafId)
      webglRenderer?.dispose()
      webglRenderer = null
      flatRenderer.dispose()
    })
  })

  // Desktop hit-testing on 4:3 card canvas (column or right-aligned layer amount)
  const hitTestDesktop = (clientX: number, clientY: number): number | null => {
    if (props.view !== 'card' || !canvasEl) return null
    const rect = canvasEl.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const x = ((clientX - rect.left) / rect.width) * LANDSCAPE_STAGE.w
    const y = ((clientY - rect.top) / rect.height) * LANDSCAPE_STAGE.h
    if (x < LANDSCAPE_STAGE.colLeft - 12 || x > LANDSCAPE_STAGE.amountRight + 16) return null
    const layout = currentLayout()
    for (let i = 0; i < layout.layers.length; i++) {
      const l = layout.layers[i]!
      const topY = layerScreenY(LANDSCAPE_STAGE.footY, l.contentTop, LANDSCAPE_STAGE.pxPerUnit)
      const botY = layerScreenY(LANDSCAPE_STAGE.footY, l.discBottom, LANDSCAPE_STAGE.pxPerUnit)
      if (y >= topY - 4 && y <= botY + 4) return i
    }
    return null
  }

  // Phone full-width accessible tap bands aligned to each layer's exact screen Y
  const phoneLayerBands = createMemo(() => {
    if (props.view !== 'column') return []
    const geom = stageGeom()
    const layout = currentLayout()
    const copy = currentCopy()
    return layout.layers.map((layer, idx) => {
      const topY = layerScreenY(geom.footY, layer.contentTop, geom.pxPerUnit)
      const botY = layerScreenY(geom.footY, layer.discBottom, geom.pxPerUnit)
      const midY = layerScreenY(geom.footY, layer.midY, geom.pxPerUnit)
      const height = Math.max(31, botY - topY)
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

      <Show when={props.view === 'column' && phoneLayerBands().length > 0}>
        <div class={styles.layerOverlay} role="group" aria-label="Jar layers">
          <For each={phoneLayerBands()}>
            {(band) => {
              const isLit = () =>
                props.litLayerIndex !== undefined &&
                props.litLayerIndex !== null &&
                props.litLayerIndex === band.idx
              const isDim = () =>
                props.litLayerIndex !== undefined &&
                props.litLayerIndex !== null &&
                props.litLayerIndex !== band.idx
              const displayValue = () => liveLayerValues()?.[band.idx] ?? band.value
              return (
                <button
                  type="button"
                  class={styles.layerBandBtn}
                  classList={{
                    [styles.layerBandLit]: isLit(),
                    [styles.layerBandDim]: isDim(),
                  }}
                  style={{
                    top: `${band.top}px`,
                    height: `${band.height}px`,
                    'font-size': `${overlayAmountFont()}px`,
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
                  <span class={styles.layerBandAmount}>{displayValue()}</span>
                </button>
              )
            }}
          </For>
        </div>
      </Show>
    </div>
  )
}
