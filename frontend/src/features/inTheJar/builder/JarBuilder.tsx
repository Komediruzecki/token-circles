import { createMemo, For, onCleanup, Show } from 'solid-js'
import { currencySymbol, formatNumber } from '../../../../../shared/i18n/format'
import deck from '../../../components/deck/Deck.module.css'
import { DeckGlyph, onRadioGroupKey } from '../../../components/deck/DeckParts'
import NumberField from '../../../components/NumberField'
import { CURRENCY_OPTIONS } from '../../../core/currencies'
import wiw from '../../whereItWent/WhereItWent.module.css'
import { agedMetalHex } from '../ageing'
import { pourStepsForCurrency } from '../goods'
import styles from '../InTheJar.module.css'
import { MAX_JAR_LAYERS, MAX_LAYER_LABEL_CHARS } from '../model'
import { JAR_PRESETS } from '../presets'
import { JarDataBar } from './JarDataBar'
import { JarGoodsEditor } from './JarGoodsEditor'
import type { JarStore } from '../createJar'

function centsToUnits(cents: number | null): number | null {
  if (cents === null || cents <= 0) return null
  return Number((cents / 100).toFixed(2))
}

export function JarBuilder(props: {
  store: JarStore
  reducedMotion: boolean
  onInteract?: () => void
  onRegisterInput?: (layerId: string, el: HTMLInputElement | null) => void
}) {
  const inp = () => props.store.input()
  const layout = () => props.store.primaryLayout()
  const steps = () => pourStepsForCurrency(inp().currency)

  // Stable ID list ordered top-to-bottom matching the glass column (newest on top)
  const displayOrderIds = createMemo(() =>
    inp()
      .layers.map((l) => l.id)
      .reverse()
  )

  return (
    <div
      class={wiw.builder}
      data-test-id="jar-builder"
      onPointerDown={() => {
        props.onInteract?.()
      }}
      onFocusIn={() => {
        props.onInteract?.()
      }}
    >
      <JarDataBar store={props.store} />

      <div class={wiw.presetRow} role="group" aria-label="Examples">
        <span class={wiw.presetLabel}>Examples</span>
        <div class={deck.chipRow}>
          <For each={JAR_PRESETS}>
            {(p) => (
              <button
                type="button"
                class={deck.chip}
                classList={{ [deck.chipOn]: props.store.activePreset() === p.id }}
                aria-pressed={props.store.activePreset() === p.id}
                data-test-id={`jar-preset-${p.id}`}
                onClick={() => {
                  props.store.applyPreset(p.id)
                }}
              >
                {p.label}
              </button>
            )}
          </For>
        </div>
      </div>

      <section class={wiw.section} aria-label="Layers">
        <div class={styles.layerToolbar}>
          <h2 class={wiw.sectionTitle}>In the glass</h2>
          <div class={styles.fieldRow}>
            <select
              class={wiw.currencySelect}
              aria-label="Currency"
              data-test-id="jar-currency"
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

            <div
              class={deck.chipRow}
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
                aria-checked={!inp().singleMode}
                class={deck.chip}
                classList={{ [deck.chipOn]: !inp().singleMode }}
                data-test-id="jar-mode-layers"
                onClick={() => {
                  props.store.setSingleMode(false)
                }}
              >
                Layers
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={inp().singleMode}
                class={deck.chip}
                classList={{ [deck.chipOn]: inp().singleMode }}
                data-test-id="jar-mode-single"
                onClick={() => {
                  props.store.setSingleMode(true)
                }}
              >
                One total
              </button>
            </div>
          </div>
        </div>

        <Show
          when={!inp().singleMode}
          fallback={
            <div class={styles.layerFields}>
              <div class={styles.fieldRow}>
                <input
                  type="text"
                  class={styles.labelInput}
                  maxLength={MAX_LAYER_LABEL_CHARS}
                  aria-label="Jar label"
                  value={inp().singleLabel}
                  onInput={(e) => {
                    props.store.setLayerLabelById('single', e.currentTarget.value)
                  }}
                />
                <div class={wiw.amountBox}>
                  <span class={wiw.currencyPrefix}>{currencySymbol(inp().currency)}</span>
                  <NumberField<null>
                    ref={(el) => {
                      props.onRegisterInput?.('single', el)
                      onCleanup(() => {
                        props.onRegisterInput?.('single', null)
                      })
                    }}
                    class={wiw.amountInput}
                    ariaLabel="Total amount"
                    testId="jar-single-amount"
                    step="any"
                    min="0"
                    inputMode="decimal"
                    emptyValue={null}
                    value={centsToUnits(inp().singleCents)}
                    placeholder="0"
                    onChange={(units) => {
                      props.store.setLayerAmountById('single', units)
                    }}
                  />
                </div>
              </div>
              <div class={styles.pourRow}>
                <button
                  type="button"
                  class={styles.pourBtn}
                  data-test-id="jar-pour-small"
                  onClick={() => {
                    props.store.pourIntoLayerById('single', steps()[0], false, props.reducedMotion)
                  }}
                >
                  +{formatNumber(steps()[0])}
                </button>
                <button
                  type="button"
                  class={styles.pourBtn}
                  data-test-id="jar-pour-large"
                  onClick={() => {
                    props.store.pourIntoLayerById('single', steps()[1], true, props.reducedMotion)
                  }}
                >
                  +{formatNumber(steps()[1])}
                </button>
              </div>
            </div>
          }
        >
          <div class={styles.layerList}>
            <For each={displayOrderIds()}>
              {(id) => {
                onCleanup(() => {
                  props.onRegisterInput?.(id, null)
                })
                const idx = () => inp().layers.findIndex((l) => l.id === id)
                const layer = () => inp().layers[idx()]
                const layoutLayer = () => layout().layers.find((l) => l.id === id)
                const swatchColor = () => {
                  const ll = layoutLayer()
                  if (!ll) return 'var(--border)'
                  return agedMetalHex(inp().theme, ll.oxidation, ll.isYear, ll.alloyTone)
                }
                return (
                  <Show when={layer()}>
                    {(l) => (
                      <div class={styles.layerCardRow} data-test-id={`jar-builder-row-${idx()}`}>
                        <span
                          class={styles.layerSwatch}
                          style={{ background: swatchColor() }}
                          aria-hidden="true"
                        />
                        <input
                          type="text"
                          class={styles.labelInput}
                          maxLength={MAX_LAYER_LABEL_CHARS}
                          aria-label={`Layer ${idx() + 1} label`}
                          data-test-id={`jar-label-${idx()}`}
                          value={l().label}
                          onFocus={() => {
                            props.store.setActiveLayerId(id)
                          }}
                          onInput={(e) => {
                            props.store.setLayerLabelById(id, e.currentTarget.value)
                          }}
                          onBlur={() => {
                            props.store.sortYearsIfApplicable()
                          }}
                        />
                        <div class={wiw.amountBox}>
                          <span class={wiw.currencyPrefix}>{currencySymbol(inp().currency)}</span>
                          <NumberField<null>
                            ref={(el) => {
                              props.onRegisterInput?.(id, el)
                            }}
                            class={wiw.amountInput}
                            ariaLabel={`${l().label || 'Layer'} amount`}
                            testId={`jar-amount-${idx()}`}
                            step="any"
                            min="0"
                            inputMode="decimal"
                            emptyValue={null}
                            value={centsToUnits(l().cents)}
                            placeholder="0"
                            onFocus={() => {
                              props.store.setActiveLayerId(id)
                            }}
                            onChange={(units) => {
                              props.store.setLayerAmountById(id, units)
                            }}
                          />
                        </div>
                        <button
                          type="button"
                          class={styles.layerRowBtn}
                          aria-label={`Remove ${l().label || 'layer'}`}
                          disabled={inp().layers.length <= 1}
                          onClick={() => {
                            props.store.removeLayerById(id)
                          }}
                        >
                          <DeckGlyph name="close" size={16} />
                        </button>
                      </div>
                    )}
                  </Show>
                )
              }}
            </For>
          </div>

          <div class={styles.pourRow}>
            <button
              type="button"
              class={styles.pourBtn}
              data-test-id="jar-pour-small"
              onClick={() => {
                props.store.pourIntoLayerById(
                  props.store.activeLayerId(),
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
              data-test-id="jar-pour-large"
              onClick={() => {
                props.store.pourIntoLayerById(
                  props.store.activeLayerId(),
                  steps()[1],
                  true,
                  props.reducedMotion
                )
              }}
            >
              +{formatNumber(steps()[1])}
            </button>
            <Show when={inp().layers.length < MAX_JAR_LAYERS}>
              <button
                type="button"
                class={deck.btnSecondary}
                data-test-id="jar-add-layer"
                onClick={() => {
                  props.store.addLayer()
                }}
              >
                Add layer
              </button>
            </Show>
          </div>
        </Show>
      </section>

      <Show when={inp().display === 'amounts'}>
        <section class={wiw.section} aria-label="Compared with">
          <h2 class={wiw.sectionTitle}>Compared with</h2>
          <span class={wiw.presetLabel}>First measure (beside the glass)</span>
          <JarGoodsEditor store={props.store} slot={0} />
          <span class={wiw.presetLabel}>Second measure</span>
          <JarGoodsEditor store={props.store} slot={1} />
        </section>
      </Show>
    </div>
  )
}
