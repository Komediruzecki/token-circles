import { createSignal, For, Show } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import { DeckGlyph, onRadioGroupKey } from '../../../components/deck/DeckParts'
import InfoTip, { InfoTipRow } from '../../../components/InfoTip'
import NumberField from '../../../components/NumberField'
import { CURRENCY_OPTIONS, currencySymbol } from '../../../core/currencies'
import styles from '../WhereItWent.module.css'
import type { CardStore } from '../createCard'
import type { Per, PeriodMode } from '../model'

const PERIOD_OPTIONS: ReadonlyArray<{ id: PeriodMode; label: string }> = [
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
  { id: 'both', label: 'Both' },
]

export function IncomeRow(props: { store: CardStore; onEnter?: () => void }) {
  const [badInput, setBadInput] = createSignal(false)
  const inp = () => props.store.input()
  const isReal = () => inp().realPeriod !== null
  const isOverridden = () =>
    isReal() && inp().income.typed !== null && inp().income.typed!.cents !== null

  const activePer = (): Per =>
    inp().income.typed?.per ?? (inp().period === 'year' ? 'year' : 'month')

  const displayedUnits = (): number | null => {
    if (props.store.isExample()) return null
    const typed = inp().income.typed
    if (typed !== null && typed.cents !== null) return Math.round(typed.cents) / 100
    if (inp().income.real !== null) {
      const per = activePer()
      return Math.round(inp().income.real![per]) / 100
    }
    return null
  }

  const examplePlaceholder = (): string => {
    if (!props.store.isExample()) return '0'
    const typed = inp().income.typed
    if (!typed || typed.cents === null) return '0'
    const per = activePer()
    const cents =
      typed.per === per ? typed.cents : per === 'year' ? typed.cents * 12 : typed.cents / 12
    return String(Math.round(cents / 100))
  }

  return (
    <section class={styles.section} aria-labelledby="wiw-income-heading">
      <div class={styles.sectionHead}>
        <InfoTipRow>
          <h2 id="wiw-income-heading" class={styles.sectionTitle}>
            Income
          </h2>
          <InfoTip text="What you type stays in this tab. Nothing is sent." overhang />
        </InfoTipRow>

        <div
          class={deck.chipRow}
          role="radiogroup"
          aria-label="Period shown on card"
          onKeyDown={onRadioGroupKey(
            ['month', 'year', 'both'] as const,
            () => inp().period,
            (next) => {
              props.store.setPeriod(next)
            }
          )}
        >
          <For each={PERIOD_OPTIONS}>
            {(opt) => (
              <button
                type="button"
                role="radio"
                aria-checked={inp().period === opt.id}
                class={deck.chip}
                classList={{ [deck.chipOn]: inp().period === opt.id }}
                data-test-id={`wiw-period-${opt.id}`}
                onClick={() => {
                  props.store.setPeriod(opt.id)
                }}
              >
                {opt.label}
              </button>
            )}
          </For>
        </div>
      </div>

      <div class={styles.incomeControls}>
        <div class={styles.amountBox}>
          <span class={styles.currencyPrefix} aria-hidden="true">
            {currencySymbol(inp().currency)}
          </span>
          <NumberField
            id="wiw-income-input"
            testId="wiw-income-input"
            class={styles.amountInput}
            value={displayedUnits()}
            emptyValue={null}
            min="0"
            step="any"
            inputMode="decimal"
            enterKeyHint="next"
            placeholder={examplePlaceholder()}
            ariaLabel="Income amount"
            ariaInvalid={badInput() ? 'true' : undefined}
            onBadInput={setBadInput}
            onEnter={props.onEnter}
            onChange={(val) => {
              props.store.setIncomeAmount(val)
            }}
          />
          <div
            class={styles.cadenceSwitch}
            role="radiogroup"
            aria-label="Income cadence"
            onKeyDown={onRadioGroupKey(
              ['month', 'year'] as const,
              () => activePer(),
              (next) => {
                props.store.setIncomePer(next)
              }
            )}
          >
            <button
              type="button"
              role="radio"
              aria-checked={activePer() === 'month'}
              class={styles.cadenceBtn}
              classList={{ [styles.cadenceOn]: activePer() === 'month' }}
              onClick={() => {
                props.store.setIncomePer('month')
              }}
            >
              /mo
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={activePer() === 'year'}
              class={styles.cadenceBtn}
              classList={{ [styles.cadenceOn]: activePer() === 'year' }}
              onClick={() => {
                props.store.setIncomePer('year')
              }}
            >
              /yr
            </button>
          </div>
        </div>

        <select
          class={styles.currencySelect}
          aria-label="Currency"
          value={inp().currency}
          disabled={isReal()}
          onChange={(e) => {
            props.store.setCurrency(e.currentTarget.value)
          }}
        >
          <For each={CURRENCY_OPTIONS}>{(opt) => <option value={opt.code}>{opt.code}</option>}</For>
        </select>
      </div>

      <Show when={badInput()}>
        <p class={styles.fieldError} role="alert">
          Type digits without commas, such as 4600.
        </p>
      </Show>

      <Show when={isOverridden()}>
        <button
          type="button"
          class={styles.undoBtn}
          onClick={() => {
            props.store.undoIncomeOverride()
          }}
        >
          <DeckGlyph name="undo" size={14} />
          Restore from entries
        </button>
      </Show>
    </section>
  )
}
