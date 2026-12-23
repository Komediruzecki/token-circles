import { createEffect, createMemo, createSignal, Index, on, Show } from 'solid-js'
import { currencySymbol } from '../../../../../shared/i18n/format'
import { iconSvgByKey } from '../../../components/CategoryIcon'
import deck from '../../../components/deck/Deck.module.css'
import { DeckGlyph, onRadioGroupKey } from '../../../components/deck/DeckParts'
import NumberField from '../../../components/NumberField'
import { resolveFaceSpec } from '../faces'
import { KeyCoin } from '../KeyCoin'
import { PLACEHOLDER_MONTHLY_BY_GROUP } from '../presets'
import { assignGroupTones, toneForKey } from '../tones'
import styles from '../WhereItWent.module.css'
import type { CardStore } from '../createCard'
import type { GroupEntry, GroupKey, Per } from '../model'

export function GroupEditor(props: {
  store: CardStore
  group: GroupEntry
  active: boolean
  compact?: boolean
  expandedItems: ReadonlySet<string>
  onToggleItem: (itemKey: string) => void
  onOpenItem: (itemKey: string) => void
  onFieldRef: (el: HTMLInputElement) => void
  onEnterNext: () => void
}) {
  const [badInput, setBadInput] = createSignal(false)
  const [splitOpen, setSplitOpen] = createSignal(false)
  const inp = () => props.store.input()
  const months = () => inp().realPeriod?.months ?? 12
  const isReal = () => inp().realPeriod !== null
  const isOverridden = () =>
    isReal() &&
    ((props.group.typed !== null && props.group.typed.cents !== null) ||
      props.group.items.some((i) => i.typed.cents !== null))

  const toneMap = createMemo(() => assignGroupTones(inp().groups, months()))
  const groupTone = () => toneForKey(props.group.key, toneMap())
  const groupFace = () => resolveFaceSpec(props.group.key, props.group.label, props.group.icon)

  const activePer = (): Per =>
    props.group.typed?.per ?? (inp().period === 'year' ? 'year' : 'month')

  const displayedTotalUnits = (): number | null => {
    if (props.store.isExample()) return null
    if (props.group.typed !== null && props.group.typed.cents !== null) {
      return Math.round(props.group.typed.cents) / 100
    }
    if (props.group.real !== null) {
      return Math.round(props.group.real[activePer()]) / 100
    }
    return null
  }

  const placeholderText = (): string => {
    if (!props.store.isExample()) return '0'
    const typed = props.group.typed
    if (typed && typed.cents !== null && typed.cents > 0) {
      const per = activePer()
      const cents =
        typed.per === per ? typed.cents : per === 'year' ? typed.cents * 12 : typed.cents / 12
      return String(Math.round(cents / 100))
    }
    const base = PLACEHOLDER_MONTHLY_BY_GROUP[props.group.key as GroupKey]
    if (!base) return '0'
    return String(activePer() === 'year' ? base * 12 : base)
  }

  const itemIsOpen = (itemKey: string, cents: number | null) =>
    props.expandedItems.has(itemKey) || (cents !== null && cents > 0)

  const openItemCount = () =>
    props.group.items.filter((i) => itemIsOpen(i.key, i.typed.cents)).length

  createEffect(
    on(openItemCount, (count, prev) => {
      if (count > 0 && (prev === undefined || count > prev)) {
        setSplitOpen(true)
      }
    })
  )

  return (
    <div
      class={styles.groupEditor}
      style={{ display: props.active ? 'flex' : 'none' }}
      data-test-id={`wiw-editor-${props.group.key}`}
    >
      <Show when={!props.compact}>
        <div class={styles.editorHead}>
          <KeyCoin metal={groupTone()} theme={inp().theme} face={groupFace()} size={22} />
          <h3 class={styles.editorTitle}>{props.group.label}</h3>
          <Show when={isOverridden()}>
            <button
              type="button"
              class={styles.undoBtn}
              data-test-id={`wiw-undo-${props.group.key}`}
              onClick={() => {
                props.store.undoGroupOverride(props.group.key)
              }}
            >
              <DeckGlyph name="undo" size={14} />
              Undo
            </button>
          </Show>
        </div>
      </Show>

      <Show when={props.compact && isOverridden()}>
        <button
          type="button"
          class={styles.undoBtn}
          data-test-id={`wiw-undo-${props.group.key}`}
          onClick={() => {
            props.store.undoGroupOverride(props.group.key)
          }}
        >
          <DeckGlyph name="undo" size={14} />
          Restore from entries
        </button>
      </Show>

      <div class={styles.amountBox}>
        <span class={styles.currencyPrefix} aria-hidden="true">
          {currencySymbol(inp().currency)}
        </span>
        <NumberField
          ref={props.onFieldRef}
          testId={`wiw-amount-${props.group.key}`}
          class={styles.amountInput}
          value={displayedTotalUnits()}
          emptyValue={null}
          min="0"
          step="any"
          inputMode="decimal"
          enterKeyHint="next"
          placeholder={placeholderText()}
          ariaLabel={`${props.group.label} amount`}
          ariaInvalid={badInput() ? 'true' : undefined}
          onBadInput={setBadInput}
          onEnter={props.onEnterNext}
          onChange={(val) => {
            props.store.setGroupAmount(props.group.key, val)
          }}
        />
        <div
          class={styles.cadenceSwitch}
          role="radiogroup"
          aria-label={`${props.group.label} cadence`}
          onKeyDown={onRadioGroupKey(
            ['month', 'year'] as const,
            () => activePer(),
            (next) => {
              props.store.setGroupPer(props.group.key, next)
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
              props.store.setGroupPer(props.group.key, 'month')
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
              props.store.setGroupPer(props.group.key, 'year')
            }}
          >
            /yr
          </button>
        </div>
      </div>

      <Show when={badInput()}>
        <p class={styles.fieldError} role="alert">
          Type digits without commas, such as 1350.
        </p>
      </Show>

      <Show when={props.group.items.length > 0}>
        <div class={styles.subSection}>
          <button
            type="button"
            class={styles.splitToggle}
            aria-expanded={splitOpen()}
            data-test-id={`wiw-split-toggle-${props.group.key}`}
            onClick={() => setSplitOpen((v) => !v)}
          >
            <span>
              Split by category (optional)
              {openItemCount() > 0 ? ` (${openItemCount()})` : ''}
            </span>
            <DeckGlyph
              name="chevron"
              size={14}
              class={splitOpen() ? styles.splitChevronOpen : styles.splitChevron}
            />
          </button>

          <Show when={splitOpen()}>
            <div class={deck.chipRow}>
              <Index each={props.group.items}>
                {(item) => {
                  const on = () => itemIsOpen(item().key, item().typed.cents)
                  return (
                    <button
                      type="button"
                      aria-pressed={on()}
                      data-test-id={`wiw-chip-${item().key}`}
                      class={deck.chip}
                      classList={{ [deck.chipOn]: on() }}
                      onClick={() => {
                        props.onToggleItem(item().key)
                      }}
                    >
                      {iconSvgByKey(item().icon, 15)}
                      {item().label}
                    </button>
                  )
                }}
              </Index>
            </div>

            <div class={styles.subInputs}>
              <Index each={props.group.items}>
                {(item) => (
                  <Show when={itemIsOpen(item().key, item().typed.cents)}>
                    <div class={styles.subRow}>
                      <span class={styles.subRowLabel}>{item().label}</span>
                      <div class={styles.subAmountBox}>
                        <span class={styles.currencyPrefixSmall} aria-hidden="true">
                          {currencySymbol(inp().currency)}
                        </span>
                        <NumberField
                          testId={`wiw-sub-${item().key}`}
                          class={styles.subAmountInput}
                          value={
                            item().typed.cents === null
                              ? null
                              : Math.round(item().typed.cents!) / 100
                          }
                          emptyValue={null}
                          min="0"
                          step="any"
                          inputMode="decimal"
                          enterKeyHint="next"
                          placeholder="0"
                          ariaLabel={`${item().label} amount`}
                          onFocus={() => {
                            props.onOpenItem(item().key)
                          }}
                          onEnter={props.onEnterNext}
                          onChange={(val) => {
                            props.store.setSubItemAmount(props.group.key, item().key, val)
                          }}
                        />
                        <button
                          type="button"
                          class={styles.subCadence}
                          aria-label={`Toggle ${item().label} monthly or yearly`}
                          onClick={() => {
                            props.store.setSubItemPer(
                              props.group.key,
                              item().key,
                              item().typed.per === 'month' ? 'year' : 'month'
                            )
                          }}
                        >
                          {item().typed.per === 'month' ? '/mo' : '/yr'}
                        </button>
                      </div>
                    </div>
                  </Show>
                )}
              </Index>
            </div>
          </Show>
        </div>
      </Show>
    </div>
  )
}
