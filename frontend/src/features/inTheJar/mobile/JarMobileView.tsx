import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { currencySymbol, formatNumber } from '../../../../../shared/i18n/format'
import { DeckGlyph, onRadioGroupKey } from '../../../components/deck/DeckParts'
import InfoTip from '../../../components/InfoTip'
import { LogoMark } from '../../../components/Logo'
import NumberField from '../../../components/NumberField'
import { CURRENCY_OPTIONS } from '../../../core/currencies'
import { IN_THE_JAR } from '../../../core/hashRoute'
import { useSheetViewport } from '../../../core/visualViewport'
import { CardSwitch } from '../../publicCards/CardSwitch'
import { LookSwitch } from '../../publicCards/LookSwitch'
import { ShareSheetBody } from '../../publicCards/ShareSheetBody'
import { BottomSheet } from '../../whereItWent/builder/BottomSheet'
import { DisplaySwitch } from '../../whereItWent/controls/DisplaySwitch'
import wiw from '../../whereItWent/WhereItWent.module.css'
import { JarDataBar } from '../builder/JarDataBar'
import { JarGoodsEditor } from '../builder/JarGoodsEditor'
import { layerScreenY, phoneStageGeometry } from '../column/geometry'
import { JAR } from '../column/plan'
import { useJarExport } from '../export/useJarExport'
import { pourStepsForCurrency } from '../goods'
import styles from '../InTheJar.module.css'
import { MAX_JAR_LAYERS, MAX_LAYER_LABEL_CHARS } from '../model'
import { JAR_PRESETS } from '../presets'
import { GOOD_PHOTOS } from '../scale/goodsImages'
import { initialCharFor } from '../scale/initialDisc'
import { JarStage } from '../stage/JarStage'
import type { Accessor } from 'solid-js'
import type { ThemeId } from '../../../core/themes'
import type { CardRoute, PublicCardShellContext } from '../../publicCards/types'
import type { CardShape } from '../../whereItWent/card/shape'
import type { JarStore } from '../createJar'
import type { JarFrameReadout, JarPourOpacity, JarStageHandle } from '../stage/JarStage'

type ActiveSheet = 'edit' | 'goods' | 'options' | 'share' | null

const DISPLAY_FONT = 'Jost, "IBM Plex Sans", system-ui, sans-serif'
let headlineMeasureCtx: CanvasRenderingContext2D | null | undefined

function fitJarHeadlinePx(text: string, maxWidthPx: number, maxSz = 60, minSz = 36): number {
  if (!text || maxWidthPx <= 0) return maxSz
  if (typeof document !== 'undefined' && headlineMeasureCtx === undefined) {
    headlineMeasureCtx = document.createElement('canvas').getContext('2d')
  }
  const ctx = headlineMeasureCtx
  const measure = (sz: number): number => {
    if (ctx && typeof ctx.measureText === 'function') {
      ctx.font = `600 ${sz}px ${DISPLAY_FONT}`
      const w = ctx.measureText(text).width
      if (w > 0) return w
    }
    return text.length * sz * 0.56
  }
  let sz = maxSz
  while (sz > minSz && measure(sz) > maxWidthPx) {
    sz -= 1
  }
  return sz
}

function centsToUnits(cents: number): number | null {
  return cents > 0 ? Number((cents / 100).toFixed(2)) : null
}

function readLiveTranslateY(el: HTMLElement | undefined, fallback: number): number {
  if (!el || typeof window === 'undefined') return fallback
  const tf = window.getComputedStyle(el).transform
  if (!tf || tf === 'none') return 0
  if (typeof DOMMatrixReadOnly === 'function') {
    try {
      return new DOMMatrixReadOnly(tf).m42
    } catch {
      return fallback
    }
  }
  return fallback
}

export function JarMobileView(props: {
  store: JarStore
  look?: Accessor<ThemeId>
  shell?: PublicCardShellContext
  playing: boolean
  setPlaying: (next: boolean) => void
  reducedMotion: boolean
}) {
  const [sheet, setSheet] = createSignal<ActiveSheet>(null)
  const [editLayerId, setEditLayerId] = createSignal<string>(
    props.store.input().layers[0]?.id ?? 'single'
  )
  const [goodsSlot, setGoodsSlot] = createSignal<0 | 1>(0)
  const [shareShape, setShareShape] = createSignal<CardShape>('portrait')
  const [shiftY, setShiftY] = createSignal<number>(0)
  const [liveReadout, setLiveReadout] = createSignal<JarFrameReadout | null>(null)
  const [claimWidth, setClaimWidth] = createSignal<number>(
    typeof window !== 'undefined' ? Math.max(260, window.innerWidth - 40) : 350
  )
  const [fontTick, setFontTick] = createSignal(0)

  let stageHandle: JarStageHandle | undefined
  let columnEl: HTMLDivElement | undefined
  let claimBlockEl: HTMLDivElement | undefined
  let headlineEl: HTMLParagraphElement | undefined
  let sublineWrapEl: HTMLDivElement | undefined
  const goodsTextRefs: (HTMLSpanElement | undefined)[] = []
  let editPanelEl: HTMLDivElement | undefined
  let amountInputEl: HTMLInputElement | undefined
  let optionsBtnEl: HTMLButtonElement | undefined
  let shareBtnEl: HTMLButtonElement | undefined
  let returnFocusEl: HTMLElement | undefined
  let returnLayerId: string | null = null

  const applyPourOpacity = (op: JarPourOpacity) => {
    if (headlineEl) headlineEl.style.opacity = op.headAlpha < 0.999 ? String(op.headAlpha) : ''
    if (sublineWrapEl) sublineWrapEl.style.opacity = op.subAlpha < 0.999 ? String(op.subAlpha) : ''
    for (const el of goodsTextRefs) {
      if (el) el.style.opacity = op.goodsAlpha < 0.999 ? String(op.goodsAlpha) : ''
    }
  }

  const anySheetOpen = createMemo(() => sheet() !== null)
  useSheetViewport(anySheetOpen)

  // Release held scale whenever the edit sheet is not open (including jumping straight to goods/options)
  createEffect(() => {
    if (sheet() !== 'edit') {
      props.store.releaseScale()
    }
  })

  const inp = () => props.store.input()
  const layout = () => props.store.primaryLayout()
  const copy = () => props.store.copy()
  const steps = () => pourStepsForCurrency(inp().currency)

  const exporter = useJarExport({
    store: props.store,
    getRenderer: () => stageHandle!.getRenderer(),
    ensureReady: () => stageHandle!.ensureReady(),
    getAnimationRenderer: () => stageHandle!.getAnimationRenderer(),
    ensureAnimationReady: () => stageHandle!.ensureAnimationReady(),
    shape: shareShape,
  })

  onMount(() => {
    const el = claimBlockEl
    if (el && typeof ResizeObserver !== 'undefined') {
      const sync = () => {
        const w = el.clientWidth
        if (w > 0) setClaimWidth(w)
      }
      sync()
      const ro = new ResizeObserver(sync)
      ro.observe(el)
      onCleanup(() => {
        ro.disconnect()
      })
    }
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      let alive = true
      void document.fonts.ready.then(() => {
        if (alive) setFontTick((t) => t + 1)
      })
      onCleanup(() => {
        alive = false
      })
    }
  })

  const headlinePx = createMemo(() => {
    void fontTick()
    return fitJarHeadlinePx(copy().headline, claimWidth(), 60, 36)
  })

  const openEditLayerById = (layerId: string, returnEl?: HTMLElement) => {
    const resolvedId = inp().singleMode
      ? 'single'
      : (inp().layers.find((l) => l.id === layerId)?.id ?? inp().layers[0]?.id ?? 'single')
    returnFocusEl = returnEl
    returnLayerId = returnEl ? null : resolvedId
    setEditLayerId(resolvedId)
    props.store.setActiveLayerId(resolvedId)
    props.store.holdScale()
    setSheet('edit')
    amountInputEl?.focus({ preventScroll: true })
  }

  const closeEditSheet = () => {
    setSheet(null)
    props.store.releaseScale()
  }

  const resolveEditReturnEl = (): HTMLElement | undefined => {
    if (returnFocusEl?.isConnected) return returnFocusEl
    if (returnLayerId && typeof document !== 'undefined') {
      const band = document.querySelector<HTMLElement>(
        `[data-layer-id="${CSS.escape(returnLayerId)}"]`
      )
      if (band) return band
    }
    return shareBtnEl
  }

  const editPosition = createMemo(() => {
    if (inp().singleMode) return 0
    const idx = inp().layers.findIndex((l) => l.id === editLayerId())
    return idx >= 0 ? idx : 0
  })

  const stepEdit = (delta: number) => {
    if (inp().singleMode) {
      closeEditSheet()
      return
    }
    const layers = inp().layers
    const nextIdx = editPosition() + delta
    if (nextIdx < 0 || nextIdx >= layers.length) {
      closeEditSheet()
      return
    }
    const nextId = layers[nextIdx]!.id
    returnLayerId = nextId
    setEditLayerId(nextId)
    props.store.setActiveLayerId(nextId)
    amountInputEl?.focus({ preventScroll: true })
  }

  const activeLayer = createMemo(() => {
    if (inp().singleMode) {
      return {
        id: 'single',
        label: inp().singleLabel,
        cents: inp().singleCents ?? 0,
      }
    }
    return (
      inp().layers.find((l) => l.id === editLayerId()) ??
      inp().layers[0] ?? { id: 'empty', label: '', cents: 0 }
    )
  })

  const activeShareText = createMemo(() => {
    if (props.store.isExample()) return 'Example jar'
    const l = layout()
    if (l.isEmpty) return 'Empty jar'
    const found = l.layers.find((x) => x.id === activeLayer().id)
    const pct = found ? found.share : 0
    return `${pct}% of the jar`
  })

  const activeDeficitTip = () =>
    inp().display === 'shares' ? inp().deficitNoteHidden : inp().deficitNote

  // Slide mobile column up while Edit sheet is open so edited stratum stays 12px above the sheet
  createEffect(() => {
    const isEdit = sheet() === 'edit'
    const l = layout()
    const layer = l.layers.find((x) => x.id === activeLayer().id)
    if (!isEdit || !layer) {
      setShiftY(0)
      return
    }

    const measure = () => {
      if (sheet() !== 'edit') return
      const canvas = stageHandle?.getCanvas()
      if (!canvas || !editPanelEl) return
      const canvasRect = canvas.getBoundingClientRect()
      const panelRect = editPanelEl.getBoundingClientRect()
      if (canvasRect.height <= 0 || panelRect.height <= 0) return

      const geom = phoneStageGeometry(canvasRect.width, JAR.h)
      const layerBottomLocal = layerScreenY(geom.footY, layer.bottom, geom.pxPerUnit)
      const live = readLiveTranslateY(columnEl, shiftY())
      const unshiftedTop = canvasRect.top - live
      const bottomPx = unshiftedTop + (layerBottomLocal / geom.h) * canvasRect.height
      const ceiling = panelRect.top - 12
      setShiftY(bottomPx > ceiling ? Math.round(ceiling - bottomPx) : 0)
    }

    let raf = 0
    const queue = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(measure)
    }
    queue()
    window.visualViewport?.addEventListener('resize', queue)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(queue) : null
    if (ro && editPanelEl) ro.observe(editPanelEl)

    onCleanup(() => {
      cancelAnimationFrame(raf)
      window.visualViewport?.removeEventListener('resize', queue)
      ro?.disconnect()
    })
  })

  const litLayerIndex = createMemo(() => {
    if (sheet() !== 'edit') return null
    const id = activeLayer().id
    const idx = layout().layers.findIndex((l) => l.id === id)
    return idx >= 0 ? idx : null
  })

  const handleColumnClick = (e: MouseEvent) => {
    if (sheet() === 'edit') {
      const target = e.target as HTMLElement | null
      if (!target?.closest('canvas, button')) {
        closeEditSheet()
      }
    }
  }

  const handleNav = (next: CardRoute) => {
    props.shell?.navigate(next)
  }

  return (
    <div class={wiw.mobileShell} data-test-id="in-the-jar-mobile">
      <div
        ref={columnEl}
        class={wiw.mobileColumn}
        style={{ transform: shiftY() !== 0 ? `translateY(${shiftY()}px)` : undefined }}
        on:click={handleColumnClick}
      >
        <header class={wiw.mobileHeader}>
          <a href="/" class={wiw.mobileMarkLink} aria-label="Open Token Circles app">
            <LogoMark size={24} />
          </a>

          <Show when={props.shell} fallback={<h1 class={wiw.mobileTitle}>In the Jar</h1>}>
            <CardSwitch
              active={IN_THE_JAR}
              compact
              onNavigate={handleNav}
              onPreload={(r) => {
                props.shell?.preload(r)
              }}
            />
          </Show>

          <button
            ref={optionsBtnEl}
            type="button"
            class={wiw.mobileIconBtn}
            data-test-id="jar-options-btn"
            aria-label="Jar options"
            aria-haspopup="dialog"
            onClick={() => {
              returnFocusEl = optionsBtnEl
              returnLayerId = null
              setSheet('options')
            }}
          >
            <DeckGlyph name="sliders" size={24} />
          </button>
        </header>

        <main class={wiw.mobileMain}>
          <div ref={claimBlockEl} class={styles.jarClaimBlock}>
            <p
              ref={headlineEl}
              class={styles.jarPhoneHeadline}
              style={{ 'font-size': `${headlinePx()}px` }}
              data-test-id="jar-headline"
            >
              {liveReadout()?.headline ?? copy().headline}
            </p>
            <div ref={sublineWrapEl} class={styles.sublineWrap}>
              <p class={styles.jarPhoneSubline} data-test-id="jar-subline">
                {copy().subline}
              </p>
              <Show when={activeDeficitTip()}>
                {(note) => <InfoTip text={note()} label="About deficit years" />}
              </Show>
            </div>
          </div>

          <JarStage
            store={props.store}
            view="column"
            playing={props.playing}
            setPlaying={props.setPlaying}
            reducedMotion={props.reducedMotion}
            litLayerIndex={litLayerIndex()}
            userInteracting={anySheetOpen()}
            onFrame={setLiveReadout}
            onPourOpacity={applyPourOpacity}
            onPickLayer={(visibleIdx) => {
              const target = layout().layers[visibleIdx]
              if (!target) return
              openEditLayerById(target.id)
            }}
            onBind={(handle) => {
              stageHandle = handle
            }}
          />

          <Show
            when={
              copy().pageRows.length > 0 ||
              (!inp().singleMode &&
                inp().realSource === null &&
                inp().layers.length < MAX_JAR_LAYERS)
            }
          >
            <div class={styles.goodsList} role="group" aria-label="Purchasing power">
              <For each={copy().pageRows}>
                {(row, rowIdx) => {
                  const editable = () => inp().display === 'amounts'
                  const thumbWidth = () => (rowIdx() === 0 ? 70 : 56)
                  return (
                    <button
                      type="button"
                      class={styles.goodsRow}
                      classList={{ [styles.goodsRowStatic]: !editable() }}
                      data-test-id={`jar-goods-row-${row.slot}`}
                      aria-haspopup={editable() ? 'dialog' : undefined}
                      onClick={(e) => {
                        if (!editable()) return
                        returnFocusEl = e.currentTarget
                        returnLayerId = null
                        setGoodsSlot(row.slot)
                        setSheet('goods')
                      }}
                    >
                      <Show when={row.kind === 'good' && row.goodId}>
                        {(gid) => (
                          <span class={styles.goodsThumbWrap} aria-hidden="true">
                            <Show
                              when={gid() !== 'custom'}
                              fallback={
                                <span class={styles.goodsThumbDisc}>
                                  {initialCharFor(inp().customGood.name)}
                                </span>
                              }
                            >
                              <img
                                src={GOOD_PHOTOS[gid() as keyof typeof GOOD_PHOTOS].url}
                                alt=""
                                class={styles.goodsThumbImg}
                                style={{ 'max-width': `${thumbWidth()}px` }}
                              />
                            </Show>
                          </span>
                        )}
                      </Show>
                      <span
                        ref={(el) => {
                          goodsTextRefs[rowIdx()] = el
                        }}
                        class={styles.goodsCopyCol}
                      >
                        <span class={styles.goodsBig}>
                          {row.needsPrice ? row.right : row.landscapeBig || row.right}
                        </span>
                        <span class={styles.goodsSub}>{row.left}</span>
                      </span>
                    </button>
                  )
                }}
              </For>

              <Show
                when={
                  !inp().singleMode &&
                  inp().realSource === null &&
                  inp().layers.length < MAX_JAR_LAYERS
                }
              >
                <button
                  type="button"
                  class={styles.goodsRowAdd}
                  data-test-id="jar-mobile-add-layer"
                  onClick={(e) => {
                    const newId = props.store.addLayer()
                    openEditLayerById(newId, e.currentTarget)
                  }}
                >
                  <span>Add a year or layer</span>
                  <DeckGlyph name="plus" size={16} />
                </button>
              </Show>
            </div>
          </Show>
        </main>

        <div class={wiw.mobileShareBar}>
          <button
            ref={shareBtnEl}
            type="button"
            class={wiw.mobileShareBtn}
            data-test-id="jar-share-btn"
            aria-haspopup="dialog"
            onClick={() => {
              if (layout().isEmpty) {
                openEditLayerById(inp().layers[0]?.id ?? 'single', shareBtnEl)
              } else {
                returnFocusEl = shareBtnEl
                returnLayerId = null
                setSheet('share')
              }
            }}
          >
            {layout().isEmpty ? 'Add an amount' : 'Share card'}
          </button>
        </div>
      </div>

      {/* 1. Edit layer bottom sheet (always mounted for synchronous iOS keyboard focus) */}
      <BottomSheet
        open={sheet() === 'edit'}
        title={activeLayer().label || 'Layer'}
        testId="jar-edit-sheet"
        scrim={false}
        keepMounted
        compact
        returnTo={resolveEditReturnEl}
        panelRef={(el) => {
          editPanelEl = el
        }}
        onClose={closeEditSheet}
        footer={
          <div class={wiw.editSheetFooter}>
            <button
              type="button"
              class={wiw.wordBtn}
              data-test-id="jar-back"
              disabled={inp().singleMode || editPosition() <= 0}
              onClick={() => {
                stepEdit(-1)
              }}
            >
              Back
            </button>
            <button
              type="button"
              class={wiw.wordBtn}
              data-test-id="jar-next"
              disabled={inp().singleMode || editPosition() >= inp().layers.length - 1}
              onClick={() => {
                stepEdit(1)
              }}
            >
              Next
            </button>
            <span class={wiw.editSheetStatus}>{activeShareText()}</span>
            <button
              type="button"
              class={wiw.primaryBtn}
              data-test-id="jar-done"
              onClick={closeEditSheet}
            >
              Done
            </button>
          </div>
        }
      >
        <div class={styles.layerFields}>
          <div class={styles.fieldRow}>
            <input
              type="text"
              class={styles.labelInput}
              maxLength={MAX_LAYER_LABEL_CHARS}
              aria-label="Layer label"
              data-test-id="jar-sheet-label"
              value={activeLayer().label}
              onInput={(e) => {
                props.store.setLayerLabelById(activeLayer().id, e.currentTarget.value)
              }}
              onBlur={() => {
                props.store.sortYearsIfApplicable()
              }}
            />
            <div class={wiw.amountBox}>
              <span class={wiw.currencyPrefix}>{currencySymbol(inp().currency)}</span>
              <NumberField<null>
                ref={(el) => {
                  amountInputEl = el
                }}
                class={wiw.amountInput}
                ariaLabel="Layer amount"
                testId="jar-sheet-amount"
                step="any"
                min="0"
                inputMode="decimal"
                emptyValue={null}
                value={centsToUnits(activeLayer().cents)}
                placeholder="0"
                onChange={(units) => {
                  props.store.setLayerAmountById(activeLayer().id, units)
                }}
                onEnter={() => {
                  stepEdit(1)
                }}
              />
            </div>
          </div>

          <div class={styles.pourRow}>
            <button
              type="button"
              class={styles.pourBtn}
              data-test-id="jar-sheet-pour-small"
              onClick={() => {
                props.store.pourIntoLayerById(
                  activeLayer().id,
                  steps()[0],
                  false,
                  props.reducedMotion
                )
              }}
            >
              +{formatNumber(steps()[0])}
            </button>
            <button
              type="button"
              class={styles.pourBtn}
              data-test-id="jar-sheet-pour-large"
              onClick={() => {
                props.store.pourIntoLayerById(
                  activeLayer().id,
                  steps()[1],
                  true,
                  props.reducedMotion
                )
              }}
            >
              +{formatNumber(steps()[1])}
            </button>
            <Show when={!inp().singleMode && inp().layers.length > 1}>
              <button
                type="button"
                class={styles.removeBtn}
                data-test-id="jar-sheet-remove"
                onClick={() => {
                  const id = activeLayer().id
                  const prevPos = editPosition()
                  props.store.removeLayerById(id)
                  const remaining = inp().layers
                  const nextLayer =
                    remaining[Math.max(0, Math.min(remaining.length - 1, prevPos))] ?? remaining[0]
                  if (nextLayer) {
                    setEditLayerId(nextLayer.id)
                    returnLayerId = nextLayer.id
                  }
                }}
              >
                Remove
              </button>
            </Show>
          </div>
        </div>
      </BottomSheet>

      {/* 2. Goods & price editor bottom sheet */}
      <BottomSheet
        open={sheet() === 'goods'}
        title={goodsSlot() === 0 ? 'First measure' : 'Second measure'}
        testId="jar-goods-sheet"
        returnTo={() => returnFocusEl}
        onClose={() => {
          setSheet(null)
        }}
      >
        <JarGoodsEditor store={props.store} slot={goodsSlot()} />
      </BottomSheet>

      {/* 3. Options bottom sheet */}
      <BottomSheet
        open={sheet() === 'options'}
        title="Jar options"
        testId="jar-options-sheet"
        returnTo={() => returnFocusEl}
        onClose={() => {
          setSheet(null)
        }}
      >
        <div class={wiw.optionsList}>
          <JarDataBar
            store={props.store}
            onFilled={() => {
              setSheet(null)
            }}
          />

          <div class={wiw.optionGroup}>
            <span class={wiw.optionLabel}>Currency</span>
            <select
              class={wiw.currencySelect}
              aria-label="Currency"
              disabled={inp().realSource !== null}
              value={inp().currency}
              onChange={(e) => {
                props.store.setCurrency(e.currentTarget.value)
              }}
            >
              <For each={CURRENCY_OPTIONS}>
                {(opt) => <option value={opt.code}>{opt.code}</option>}
              </For>
            </select>
          </div>

          <div class={wiw.optionGroup}>
            <span class={wiw.optionLabel}>Stack</span>
            <div class={wiw.trackRow}>
              <div
                class={wiw.track}
                role="radiogroup"
                aria-label="Stack mode"
                onKeyDown={onRadioGroupKey(
                  ['layers', 'single'] as const,
                  () => (inp().singleMode ? 'single' : 'layers'),
                  (next) => {
                    props.store.setSingleMode(next === 'single')
                  }
                )}
              >
                <button
                  type="button"
                  role="radio"
                  class={wiw.segment}
                  aria-checked={!inp().singleMode}
                  onClick={() => {
                    props.store.setSingleMode(false)
                  }}
                >
                  Layers
                </button>
                <button
                  type="button"
                  role="radio"
                  class={wiw.segment}
                  aria-checked={inp().singleMode}
                  onClick={() => {
                    props.store.setSingleMode(true)
                  }}
                >
                  One total
                </button>
              </div>
            </div>
          </div>

          <div class={wiw.optionGroup}>
            <span class={wiw.optionLabel}>Look</span>
            <LookSwitch
              look={props.look}
              testIdPrefix="jar"
              onBeforeReveal={(next) => {
                stageHandle?.redrawLook(next)
              }}
            />
          </div>

          <div class={wiw.optionGroup}>
            <span class={wiw.optionLabel}>Show</span>
            <DisplaySwitch store={props.store} testIdPrefix="jar" sharesLabel="Hide amounts" />
          </div>

          <div class={wiw.optionGroup}>
            <span class={wiw.optionLabel}>Examples</span>
            <div class={wiw.choiceRow}>
              <For each={JAR_PRESETS}>
                {(p) => (
                  <button
                    type="button"
                    class={wiw.choiceChip}
                    aria-pressed={props.store.activePreset() === p.id}
                    onClick={() => {
                      props.store.applyPreset(p.id)
                      setSheet(null)
                    }}
                  >
                    {p.label}
                  </button>
                )}
              </For>
            </div>
          </div>

          <div class={wiw.optionLinks}>
            <Show when={!props.reducedMotion}>
              <button
                type="button"
                class={wiw.optionLinkRow}
                data-test-id="jar-pour-again"
                disabled={layout().isEmpty}
                onClick={() => {
                  setSheet(null)
                  stageHandle?.pourAgain()
                }}
              >
                <span>Pour again</span>
                <DeckGlyph name="play" size={16} />
              </button>
            </Show>

            <a href="/" class={wiw.optionLinkRow}>
              <span>Open Token Circles</span>
              <DeckGlyph name="arrowRight" size={16} />
            </a>
          </div>
        </div>
      </BottomSheet>

      {/* 4. Share bottom sheet */}
      <BottomSheet
        open={sheet() === 'share'}
        title="Share card"
        testId="jar-share-sheet"
        returnTo={() => returnFocusEl}
        onClose={() => {
          setSheet(null)
        }}
      >
        <Show when={stageHandle}>
          <ShareSheetBody
            testIdPrefix="jar"
            previewAlt="Finished In the Jar card preview"
            shape={shareShape()}
            setShape={setShareShape}
            previewKey={() => [
              layout(),
              inp().theme,
              inp().display,
              inp().currency,
              inp().goods,
              inp().priceOverrides,
              inp().customGood,
              inp().showSpendingRow,
            ]}
            exporter={exporter}
          />
        </Show>
      </BottomSheet>
    </div>
  )
}
