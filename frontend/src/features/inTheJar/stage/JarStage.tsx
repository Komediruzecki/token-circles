import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { ensureCardFonts } from '../../whereItWent/card/fonts'
import { CARD_PALETTES } from '../../whereItWent/tones'
import { paintColumnStage, resolveStagePlacements } from '../card/paintColumn'
import { paintJarLandscape } from '../card/paintLandscape'
import { createFlatColumnRenderer } from '../column/flatColumn'
import { LANDSCAPE_STAGE, layerScreenY, phoneStageGeometry } from '../column/geometry'
import { buildColumnScene, poseScene } from '../column/scene'
import { JAR_LOOP_DURATION_MS } from '../column/timeline'
import { jarCopy } from '../copy'
import styles from '../InTheJar.module.css'
import { getLoadedScalePlate, loadScalePlate } from '../scale/scaleObjects'
import type { ColumnRenderer } from '../column/types'
import type { JarStore } from '../createJar'

export interface JarStageHandle {
  getRenderer: () => ColumnRenderer
  getCanvas: () => HTMLCanvasElement | undefined
  togglePlay: () => void
  pourAgain: () => void
}

/**
 * Live Core Sample stage for both desktop (4:3 editorial card) and phone (live column + accessible
 * full-width tap bands for every layer, matching Mockup 4).
 * Paints immediately with the 2D flat renderer and upgrades lazily to Three.js WebGL post-paint.
 */
export function JarStage(props: {
  store: JarStore
  view: 'card' | 'column'
  playing: boolean
  setPlaying: (next: boolean) => void
  reducedMotion: boolean
  litLayerIndex?: number | null
  onPickLayer?: (index: number) => void
  onBind: (handle: JarStageHandle) => void
}) {
  let canvasEl: HTMLCanvasElement | undefined
  let frameEl: HTMLDivElement | undefined

  const [webglReady, setWebglReady] = createSignal(false)
  const [plateTick, setPlateTick] = createSignal(0)
  const [stageWidth, setStageWidth] = createSignal(350)
  const [hoverLayer, setHoverLayer] = createSignal<number | null>(null)
  const [overlayAmountFont, setOverlayAmountFont] = createSignal(17)

  const flatRenderer = createFlatColumnRenderer(props.store.input().theme)
  let webglRenderer: ColumnRenderer | null = null
  const activeRenderer = (): ColumnRenderer => webglRenderer ?? flatRenderer

  let rafId = 0
  let disposed = false
  let loopStartMs = 0
  let oneShotPlay = false
  let openingStartMs: number | null = null
  let openingDone = false

  // Smooth dim interpolation toward active/lit layer (200ms)
  let dimCurrent: number[] = []
  let lastPaintMs = 0

  const stageGeom = createMemo(() =>
    props.view === 'card' ? LANDSCAPE_STAGE : phoneStageGeometry(stageWidth(), 556)
  )

  const currentLayout = createMemo(() => props.store.layout(stageGeom().columnHeight))
  const currentScene = createMemo(() =>
    buildColumnScene(currentLayout(), props.store.input().theme)
  )
  const currentCopy = createMemo(() =>
    jarCopy(props.store.input(), currentLayout(), props.store.isExample(), props.store.eurRegion)
  )

  const paintNow = (nowMs: number) => {
    const canvas = canvasEl
    if (!canvas) return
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

    // Determine timeline time
    let loopMs = 0
    if (props.playing && !props.reducedMotion) {
      const elapsed = nowMs - loopStartMs
      if (oneShotPlay && elapsed >= JAR_LOOP_DURATION_MS) {
        oneShotPlay = false
        props.setPlaying(false)
        loopMs = 0
      } else {
        loopMs = elapsed % JAR_LOOP_DURATION_MS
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

    const plateImage = copy.scaleObject ? getLoadedScalePlate(copy.scaleObject, inp.theme) : null

    if (props.view === 'card') {
      paintJarLandscape(ctx, inp, frame, activeRenderer(), scale, {
        isExample: props.store.isExample(),
        eurRegion: props.store.eurRegion,
        plateImage,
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
        drawAmounts: false,
        customInitial: inp.customGood.name.trim() || 'I',
      })
      ctx.restore()
    }

    const needsNext =
      (props.playing && !props.reducedMotion) ||
      openingMs !== null ||
      activeBursts.length > 0 ||
      dimAnimating
    if (needsNext && !disposed) {
      rafId = requestAnimationFrame(paintNow)
    } else {
      rafId = 0
    }
  }

  const schedulePaint = () => {
    if (disposed || rafId !== 0) return
    rafId = requestAnimationFrame(paintNow)
  }

  const togglePlay = () => {
    if (props.reducedMotion) return
    oneShotPlay = false
    if (props.playing) {
      props.setPlaying(false)
      schedulePaint()
    } else {
      openingDone = true
      loopStartMs = window.performance.now()
      props.setPlaying(true)
      schedulePaint()
    }
  }

  const pourAgain = () => {
    if (props.reducedMotion) return
    openingDone = true
    oneShotPlay = true
    // Start right at the pour sweep (1200ms) so "Pour again" feels immediate!
    loopStartMs = window.performance.now() - 1200
    props.setPlaying(true)
    schedulePaint()
  }

  // Trigger scale plate preloading whenever active scale object or theme changes
  createEffect(() => {
    const obj = currentCopy().scaleObject
    const theme = props.store.input().theme
    if (!obj) return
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
      props.litLayerIndex,
      hoverLayer(),
      webglReady(),
      plateTick(),
      stageWidth()
    )
    schedulePaint()
  })

  onMount(() => {
    props.onBind({
      getRenderer: activeRenderer,
      getCanvas: () => canvasEl,
      togglePlay,
      pourAgain,
    })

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

    void ensureCardFonts('0123456789€$£%In the Jar').then(() => {
      if (!disposed) schedulePaint()
    })

    // Lazy upgrade to Three.js WebGL after first paint (keeps entry and first paint fast)
    const upgradeTimer = window.setTimeout(() => {
      if (disposed) return
      void import('../column/webglColumn')
        .then(({ createWebglColumnRenderer }) => {
          if (disposed) return
          try {
            const gl = createWebglColumnRenderer(props.store.input().theme, () => {
              webglRenderer?.dispose()
              webglRenderer = null
              setWebglReady(false)
              schedulePaint()
            })
            webglRenderer = gl
            setWebglReady(true)
            schedulePaint()
          } catch {
            // Stay cleanly on flat 2D column renderer
          }
        })
        .catch(() => {
          // Stay cleanly on flat 2D column renderer
        })
    }, 16)

    onCleanup(() => {
      disposed = true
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
          if (hit !== null) props.onPickLayer(hit)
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
