import { createMemo, For, Show } from 'solid-js'
import { currencySymbol } from '../../../../../shared/i18n/format'
import NumberField from '../../../components/NumberField'
import wiw from '../../whereItWent/WhereItWent.module.css'
import {
  BUILTIN_GOODS,
  defaultGoodPriceCents,
  formatGoodPace,
  goodSpecOf,
  resolveGoodPriceCents,
} from '../goods'
import styles from '../InTheJar.module.css'
import type { JarStore } from '../createJar'
import type { BuiltinGoodId, GoodId } from '../model'

export function JarGoodsEditor(props: { store: JarStore; slot: 0 | 1 }) {
  const inp = () => props.store.input()
  const activeGood = () => inp().goods[props.slot]
  const usingSpending = () =>
    props.slot === 1 && inp().showSpendingRow && inp().spendingPerMonthCents !== null

  const currentPriceCents = createMemo(() => {
    if (usingSpending()) return inp().spendingPerMonthCents
    return resolveGoodPriceCents(activeGood(), inp(), props.store.eurRegion)
  })

  const hasOverride = createMemo(() => {
    const id = activeGood()
    if (id === 'custom') return false
    return inp().priceOverrides[id] !== undefined
  })

  const defaultCents = createMemo(() => {
    const id = activeGood()
    if (id === 'custom') return null
    return defaultGoodPriceCents(id, inp().currency, props.store.eurRegion)
  })

  const paceText = createMemo(() => {
    if (usingSpending()) return null
    const id = activeGood()
    const price = currentPriceCents()
    if (!price) return null
    const days = id === 'custom' ? 1 : goodSpecOf(id).daysPerUnit
    return formatGoodPace(props.store.primaryLayout().totalCents, price, days)
  })

  const priceUnits = (): number | null => {
    const c = currentPriceCents()
    if (c === null || c <= 0) return null
    return Number((c / 100).toFixed(2))
  }

  return (
    <div class={styles.goodsEditorWrap} data-test-id={`jar-goods-editor-${props.slot}`}>
      <div class={styles.goodChoicesGrid} role="group" aria-label={`Measure ${props.slot + 1}`}>
        <For each={BUILTIN_GOODS}>
          {(good) => {
            const on = () => !usingSpending() && activeGood() === good.id
            return (
              <button
                type="button"
                class={styles.goodChoiceBtn}
                classList={{ [styles.goodChoiceOn]: on() }}
                aria-pressed={on()}
                data-test-id={`jar-good-${props.slot}-${good.id}`}
                onClick={() => {
                  props.store.setGoodSlot(props.slot, good.id)
                }}
              >
                {good.name}
              </button>
            )
          }}
        </For>

        <button
          type="button"
          class={styles.goodChoiceBtn}
          classList={{ [styles.goodChoiceOn]: !usingSpending() && activeGood() === 'custom' }}
          aria-pressed={!usingSpending() && activeGood() === 'custom'}
          data-test-id={`jar-good-${props.slot}-custom`}
          onClick={() => {
            props.store.setGoodSlot(props.slot, 'custom')
          }}
        >
          Your item
        </button>

        <Show when={props.slot === 1 && inp().spendingPerMonthCents !== null}>
          <button
            type="button"
            class={styles.goodChoiceBtn}
            classList={{ [styles.goodChoiceOn]: usingSpending() }}
            aria-pressed={usingSpending()}
            data-test-id="jar-good-spending"
            onClick={() => {
              props.store.setShowSpendingRow(!inp().showSpendingRow)
            }}
          >
            Your spending
          </button>
        </Show>
      </div>

      <Show when={!usingSpending()}>
        <Show when={activeGood() === 'custom'}>
          <div class={styles.customGoodGrid}>
            <input
              type="text"
              class={styles.textInput}
              maxLength={24}
              placeholder="Item name (e.g. Cinema)"
              aria-label="Custom item name"
              data-test-id="jar-custom-name"
              value={inp().customGood.name}
              onInput={(e) => {
                props.store.setCustomGood({ name: e.currentTarget.value })
              }}
            />
            <input
              type="text"
              class={styles.textInput}
              maxLength={16}
              placeholder="Unit (e.g. ticket)"
              aria-label="Custom item unit"
              data-test-id="jar-custom-unit"
              value={inp().customGood.unit}
              onInput={(e) => {
                props.store.setCustomGood({
                  unit: e.currentTarget.value,
                  unitPlural: e.currentTarget.value.trim()
                    ? `${e.currentTarget.value.trim()}s`
                    : '',
                })
              }}
            />
          </div>
        </Show>

        <div class={styles.fieldRow}>
          <div class={wiw.amountBox}>
            <span class={wiw.currencyPrefix}>{currencySymbol(inp().currency)}</span>
            <NumberField<null>
              class={wiw.amountInput}
              placeholder={defaultCents() === null ? 'Set a price' : 'Price'}
              ariaLabel={`Price for ${activeGood() === 'custom' ? 'your item' : goodSpecOf(activeGood() as BuiltinGoodId).name}`}
              testId={`jar-good-price-${props.slot}`}
              step="any"
              min="0.01"
              inputMode="decimal"
              emptyValue={null}
              value={priceUnits()}
              onChange={(parsed) => {
                const valid = parsed !== null && parsed > 0 ? parsed : null
                const id: GoodId = activeGood()
                if (id === 'custom') {
                  props.store.setCustomGood({
                    priceCents: valid === null ? null : Math.max(1, Math.round(valid * 100)),
                  })
                } else {
                  props.store.setGoodPrice(id, valid)
                }
              }}
            />
          </div>

          <Show when={hasOverride() && defaultCents() !== null}>
            <button
              type="button"
              class={wiw.textLink}
              onClick={() => {
                props.store.resetGoodPrice(activeGood() as BuiltinGoodId)
              }}
            >
              Reset
            </button>
          </Show>
        </div>

        <Show when={paceText()}>
          {(pace) => (
            <p class={styles.paceNote} data-test-id={`jar-good-pace-${props.slot}`}>
              {pace()}
            </p>
          )}
        </Show>
      </Show>
    </div>
  )
}
