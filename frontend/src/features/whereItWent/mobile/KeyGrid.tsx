import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { DeckGlyph } from '../../../components/deck/DeckParts'
import { formatMoneyWhole, shortGroupLabel } from '../copy'
import { KeyCoin } from '../KeyCoin'
import { incomeMoney } from '../model'
import { METAL_KEPT, METAL_SHORT } from '../tones'
import styles from '../WhereItWent.module.css'
import type { CardStore } from '../createCard'
import type { TokenFaceSpec } from '../faces'
import type { CardLayoutModel } from '../model'
import type { StageLiveReadout } from '../stage/Stage'
import type { Metal } from '../tones'

interface KeyRowItem {
  kind: 'group' | 'kept' | 'short'
  key: string
  groupIndex: number
  label: string
  value: string
  metal: Metal | 'empty'
  face?: TokenFaceSpec
  ariaLabel: string
  opacity?: number
}

export function KeyGrid(props: {
  store: CardStore
  layout: CardLayoutModel
  liveReadout?: StageLiveReadout | null
  toggleLit: 'kept' | 'short' | null
  activeGroupKey: string | null
  onEditGroup: (groupIndex: number, key: string) => void
  onEditIncome: () => void
  onOpenAdd: () => void
  onToggleLit: (kind: 'kept' | 'short') => void
  onKeyRowRef?: (key: string, el: HTMLButtonElement | null) => void
}) {
  let gridRef: HTMLDivElement | undefined
  const [gridWidth, setGridWidth] = createSignal(350)

  onMount(() => {
    if (typeof ResizeObserver === 'undefined' || !gridRef) return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width
      if (w && w > 0) setGridWidth(w)
    })
    ro.observe(gridRef)
    onCleanup(() => {
      ro.disconnect()
    })
  })

  const inp = () => props.store.input()
  const isShares = () => inp().display === 'shares'
  const lead = () => props.layout.lead

  const items = createMemo<KeyRowItem[]>(() => {
    const l = props.layout
    const groups = inp().groups
    const c = inp().currency

    if (l.isEmpty) {
      return groups.map((g, idx) => ({
        kind: 'group' as const,
        key: g.key,
        groupIndex: idx,
        label: g.label,
        value: '',
        metal: 'empty' as const,
        ariaLabel: `Add ${g.label}`,
      }))
    }

    const ro = props.liveReadout
    const out: KeyRowItem[] = l.rows
      .map((row, rowIdx) => ({ row, rowIdx }))
      .filter(({ row }) => row.money[lead()] > 0 || row.tokens > 0)
      .map(({ row, rowIdx }) => {
        const gIdx = groups.findIndex((g) => g.key === row.key)
        const val = isShares()
          ? row.tokens === 0 && row.money[lead()] > 0
            ? '<1%'
            : `${row.tokens}%`
          : formatMoneyWhole(row.money[lead()], c)
        const metal: Metal = row.inTray === 0 && row.tokens > 0 ? METAL_SHORT : row.tone
        return {
          kind: 'group',
          key: row.key,
          groupIndex: gIdx,
          label: row.label,
          value: val,
          metal,
          face: row.face,
          ariaLabel: `${row.label}, ${val}, ${row.tokens} of 100 coins`,
          opacity: ro ? (ro.rowAlpha[rowIdx] ?? 1) : undefined,
        }
      })

    if (l.scale === 'income') {
      const showShort = ro ? ro.stepped.isShort : l.kept[lead()] < 0
      if (showShort) {
        const over = l.spentTokens - 100
        const val = isShares()
          ? over > 0
            ? `+${over}%`
            : '<1%'
          : formatMoneyWhole(Math.abs(l.kept[lead()]), c)
        out.push({
          kind: 'short',
          key: 'short',
          groupIndex: -1,
          label: 'Short',
          value: val,
          metal: METAL_SHORT,
          ariaLabel: `Short, ${val}, ${Math.max(0, over)} coins past 100`,
          opacity: ro ? ro.stepped.alpha : undefined,
        })
      } else {
        const keptTokensShown = ro ? ro.stepped.standingCount : l.keptTokens
        const keptMoneyShown = ro ? ro.stepped.remainingMoney[lead()] : l.kept[lead()]
        const val = isShares() ? `${keptTokensShown}%` : formatMoneyWhole(keptMoneyShown, c)
        out.push({
          kind: 'kept',
          key: 'kept',
          groupIndex: -1,
          label: 'Kept',
          value: val,
          metal: METAL_KEPT,
          ariaLabel: `Kept, ${val}, ${keptTokensShown} of 100 coins`,
          opacity: ro ? ro.stepped.alpha : undefined,
        })
      }
    }

    return out
  })

  const itemByKey = createMemo(() => new Map<string, KeyRowItem>(items().map((it) => [it.key, it])))

  // Measure whether labels fit in two columns, shorten at "&", or fall back to one column.
  const fitPlan = createMemo(() => {
    const list = items()
    const colW = (gridWidth() - 24) / 2
    const budget = colW - 30
    const fits = (label: string, value: string) =>
      0.5 * 14 * label.length + 0.58 * 14 * value.length + 8 <= budget

    let useShort = false
    for (const item of list) {
      if (!fits(item.label, item.value)) {
        useShort = true
        break
      }
    }
    if (!useShort) return { useShort: false, singleCol: false }

    let singleCol = false
    for (const item of list) {
      if (!fits(shortGroupLabel(item.label), item.value)) {
        singleCol = true
        break
      }
    }
    return { useShort: !singleCol, singleCol }
  })

  const shownKeys = createMemo(
    () =>
      new Set(
        props.layout.rows.filter((r) => r.money[lead()] > 0 || r.tokens > 0).map((r) => r.key)
      )
  )
  const hasHiddenGroups = createMemo(
    () => !props.layout.isEmpty && inp().groups.some((g) => !shownKeys().has(g.key))
  )

  const incomeDisplay = createMemo(() => {
    const inc = incomeMoney(inp())[lead()]
    if (inc <= 0) return 'Add'
    return isShares() ? '100%' : formatMoneyWhole(inc, inp().currency)
  })

  // Key lists by stable string key so typing never unmounts/recreates existing key buttons.
  const allKeys = createMemo(() => items().map((it) => it.key))
  const splitIndex = () => Math.ceil(allKeys().length / 2)
  const leftKeys = createMemo(() =>
    fitPlan().singleCol ? allKeys() : allKeys().slice(0, splitIndex())
  )
  const rightKeys = createMemo(() => (fitPlan().singleCol ? [] : allKeys().slice(splitIndex())))

  const renderRowByKey = (key: string) => {
    const item = () => itemByKey().get(key)
    const displayLabel = () => {
      const it = item()
      if (!it) return ''
      return fitPlan().useShort ? shortGroupLabel(it.label) : it.label
    }
    const isLit = () => {
      const it = item()
      if (!it) return false
      return (
        (it.kind === 'group' && props.activeGroupKey === it.key) ||
        (it.kind === 'kept' && props.toggleLit === 'kept') ||
        (it.kind === 'short' && props.toggleLit === 'short')
      )
    }

    onCleanup(() => {
      props.onKeyRowRef?.(key, null)
    })

    return (
      <Show when={item()}>
        {(it) => (
          <button
            ref={(el) => {
              props.onKeyRowRef?.(key, el)
            }}
            type="button"
            class={styles.keyRow}
            classList={{ [styles.keyRowActive]: isLit() }}
            style={{ opacity: it().opacity }}
            data-test-id={`wiw-key-${key}`}
            aria-label={it().ariaLabel}
            aria-haspopup={it().kind === 'group' ? 'dialog' : undefined}
            aria-pressed={it().kind !== 'group' ? props.toggleLit === it().kind : undefined}
            onClick={() => {
              const cur = it()
              if (cur.kind === 'group') {
                if (cur.groupIndex >= 0) props.onEditGroup(cur.groupIndex, cur.key)
              } else {
                props.onToggleLit(cur.kind)
              }
            }}
          >
            <span class={styles.keyRowCoin}>
              <KeyCoin metal={it().metal} theme={inp().theme} face={it().face} size={20} />
            </span>
            <span class={styles.keyRowName}>{displayLabel()}</span>
            <Show when={it().value}>
              <span
                class={styles.keyRowAmount}
                classList={{ [styles.keyRowAmountKept]: it().kind === 'kept' }}
              >
                {it().value}
              </span>
            </Show>
          </button>
        )}
      </Show>
    )
  }

  return (
    <div ref={gridRef} class={styles.keyWrap}>
      <div
        class={styles.keyColumns}
        classList={{ [styles.keyColumnsSingle]: fitPlan().singleCol }}
        role="group"
        aria-label="Spending breakdown"
      >
        <div class={styles.keyCol}>
          <For each={leftKeys()}>{(key) => renderRowByKey(key)}</For>
        </div>
        <Show when={!fitPlan().singleCol && rightKeys().length > 0}>
          <div class={styles.keyCol}>
            <For each={rightKeys()}>{(key) => renderRowByKey(key)}</For>
          </div>
        </Show>
      </div>

      <div class={styles.keyActions}>
        <button
          ref={(el) => {
            props.onKeyRowRef?.('income', el)
          }}
          type="button"
          class={styles.keyActionBtn}
          data-test-id="wiw-key-income"
          aria-haspopup="dialog"
          onClick={() => {
            props.onEditIncome()
          }}
        >
          <span class={styles.keyActionLabel}>Income</span>
          <span class={styles.keyActionMeta}>{incomeDisplay()}</span>
        </button>

        <Show when={hasHiddenGroups()}>
          <button
            ref={(el) => {
              props.onKeyRowRef?.('add', el)
            }}
            type="button"
            class={styles.keyActionBtn}
            data-test-id="wiw-key-add"
            aria-haspopup="dialog"
            onClick={() => {
              props.onOpenAdd()
            }}
          >
            <span class={styles.keyActionLabel}>Add group</span>
            <DeckGlyph name="plus" size={16} />
          </button>
        </Show>
      </div>
    </div>
  )
}
