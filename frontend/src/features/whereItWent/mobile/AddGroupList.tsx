import { createMemo, createSignal, For, Show } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import { DeckGlyph, foldSearchText } from '../../../components/deck/DeckParts'
import { formatMoneyWhole } from '../copy'
import { resolveFaceSpec } from '../faces'
import { KeyCoin } from '../KeyCoin'
import { groupMoney, leadOf } from '../model'
import { assignGroupTones, toneForKey } from '../tones'
import styles from '../WhereItWent.module.css'
import type { CardStore } from '../createCard'
import type { CardLayoutModel } from '../model'

interface SearchHit {
  groupIndex: number
  groupKey: string
  groupLabel: string
  itemKey: string | null
  label: string
}

/**
 * Lists every group not currently shown as its own key row (including groups under 1% folded into
 * Other, with their amounts) and replaces the list inline when the visitor searches.
 */
export function AddGroupList(props: {
  store: CardStore
  layout: CardLayoutModel
  onPickGroup: (groupIndex: number, itemKey?: string) => void
}) {
  const [query, setQuery] = createSignal('')
  const inp = () => props.store.input()
  const months = () => inp().realPeriod?.months ?? 12
  const lead = () => leadOf(inp().period)
  const toneMap = createMemo(() => assignGroupTones(inp().groups, months()))

  const shownKeys = createMemo(() => new Set(props.layout.rows.map((r) => r.key)))

  const unshownGroups = createMemo(() => {
    const groups = inp().groups
    const shown = shownKeys()
    return groups
      .map((group, index) => ({
        group,
        index,
        cents: groupMoney(group, months())[lead()],
        tone: toneForKey(group.key, toneMap()),
        face: resolveFaceSpec(group.key, group.label, group.icon),
      }))
      .filter((entry) => !shown.has(entry.group.key))
  })

  const trimmed = () => query().trim()

  const searchHits = createMemo<SearchHit[]>(() => {
    const q = foldSearchText(query())
    if (!q) return []
    const out: SearchHit[] = []
    const groups = inp().groups
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]!
      if (foldSearchText(g.label).includes(q)) {
        out.push({
          groupIndex: i,
          groupKey: g.key,
          groupLabel: g.label,
          itemKey: null,
          label: g.label,
        })
      }
      for (const item of g.items) {
        if (foldSearchText(item.label).includes(q)) {
          out.push({
            groupIndex: i,
            groupKey: g.key,
            groupLabel: g.label,
            itemKey: item.key,
            label: item.label,
          })
        }
      }
    }
    return out.slice(0, 10)
  })

  const fallbackGroup = () => {
    const groups = inp().groups
    return groups[groups.length - 1]
  }

  const canAddCustom = () => {
    const target = fallbackGroup()
    return target !== undefined && !target.key.startsWith('cat:')
  }

  const handleAddCustom = () => {
    const label = trimmed()
    const target = fallbackGroup()
    if (!label || !target || !canAddCustom()) return
    const key = props.store.addCustomSubItem(target.key, label)
    if (key) {
      props.onPickGroup(inp().groups.length - 1, key)
    }
  }

  return (
    <div class={styles.addListWrap}>
      <div class={deck.pickField}>
        <DeckGlyph name="search" size={16} />
        <input
          type="search"
          class={deck.find}
          placeholder="Find a category, e.g. gym or rent"
          aria-label="Find a spending category"
          data-test-id="wiw-add-search"
          value={query()}
          onInput={(e) => {
            setQuery(e.currentTarget.value)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || trimmed().length === 0) return
            e.preventDefault()
            const first = searchHits()[0]
            if (first) {
              props.onPickGroup(first.groupIndex, first.itemKey ?? undefined)
            } else if (canAddCustom()) {
              handleAddCustom()
            }
          }}
        />
      </div>

      <Show
        when={trimmed().length === 0}
        fallback={
          <div class={styles.addRows} role="group" aria-label="Matching categories">
            <For each={searchHits()}>
              {(hit) => {
                const tone = toneForKey(hit.groupKey, toneMap())
                const g = inp().groups[hit.groupIndex]
                const face = g ? resolveFaceSpec(g.key, g.label, g.icon) : undefined
                return (
                  <button
                    type="button"
                    class={styles.addRow}
                    data-test-id={`wiw-add-hit-${hit.itemKey ?? hit.groupKey}`}
                    onClick={() => {
                      props.onPickGroup(hit.groupIndex, hit.itemKey ?? undefined)
                    }}
                  >
                    <span class={styles.keyRowCoin}>
                      <KeyCoin metal={tone} theme={inp().theme} face={face} size={20} />
                    </span>
                    <span class={styles.keyRowName}>{hit.label}</span>
                    <Show when={hit.itemKey !== null}>
                      <span class={styles.addRowMeta}>{hit.groupLabel}</span>
                    </Show>
                  </button>
                )
              }}
            </For>
            <Show when={canAddCustom()}>
              <button
                type="button"
                class={styles.addRow}
                data-test-id="wiw-add-custom"
                onClick={handleAddCustom}
              >
                <DeckGlyph name="plus" size={16} />
                <span class={styles.keyRowName}>
                  Add &ldquo;{trimmed()}&rdquo; to {fallbackGroup()?.label}
                </span>
              </button>
            </Show>
          </div>
        }
      >
        <div class={styles.addRows} role="group" aria-label="Groups to add">
          <For each={unshownGroups()}>
            {(entry) => (
              <button
                type="button"
                class={styles.addRow}
                data-test-id={`wiw-add-${entry.group.key}`}
                onClick={() => {
                  props.onPickGroup(entry.index)
                }}
              >
                <span class={styles.keyRowCoin}>
                  <KeyCoin metal={entry.tone} theme={inp().theme} face={entry.face} size={20} />
                </span>
                <span class={styles.keyRowName}>{entry.group.label}</span>
                <Show when={entry.cents > 0}>
                  <span class={styles.keyRowAmount}>
                    {formatMoneyWhole(entry.cents, inp().currency)}
                  </span>
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}
