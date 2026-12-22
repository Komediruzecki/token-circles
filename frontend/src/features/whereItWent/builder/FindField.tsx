import { createMemo, createSignal, For, Show } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import { DeckGlyph, foldSearchText } from '../../../components/deck/DeckParts'
import styles from '../WhereItWent.module.css'
import type { CardStore } from '../createCard'

interface FindHit {
  groupIndex: number
  groupKey: string
  groupLabel: string
  itemKey: string | null
  label: string
}

export function FindField(props: {
  store: CardStore
  inputRef?: (el: HTMLInputElement) => void
  onPickGroup: (groupIndex: number, itemKey?: string) => void
}) {
  let wrapRef: HTMLDivElement | undefined
  const [query, setQuery] = createSignal('')
  const [focused, setFocused] = createSignal(false)

  const hits = createMemo<FindHit[]>(() => {
    const q = foldSearchText(query())
    if (!q) return []
    const out: FindHit[] = []
    const groups = props.store.input().groups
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
    return out.slice(0, 6)
  })

  const openGroup = () => {
    const groups = props.store.input().groups
    return groups[props.store.openGroupIndex()] ?? groups[groups.length - 1]!
  }

  const trimmed = () => query().trim()
  const canAddCustom = () => !openGroup().key.startsWith('cat:')
  const showMenu = () => focused() && trimmed().length > 0

  const handleAddCustom = () => {
    const label = trimmed()
    if (!label || !canAddCustom()) return
    const target = openGroup()
    const key = props.store.addCustomSubItem(target.key, label)
    setQuery('')
    setFocused(false)
    if (key) {
      props.onPickGroup(props.store.openGroupIndex(), key)
    }
  }

  return (
    <div
      ref={wrapRef}
      class={styles.findWrap}
      onFocusIn={() => setFocused(true)}
      onFocusOut={(e) => {
        const next = e.relatedTarget as Node | null
        if (!next || !wrapRef?.contains(next)) {
          setFocused(false)
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          setFocused(false)
        }
      }}
    >
      <div class={deck.pickField}>
        <DeckGlyph name="search" size={16} />
        <input
          ref={props.inputRef}
          type="search"
          class={deck.find}
          placeholder="Find a category, e.g. gym or rent"
          aria-label="Find a spending category"
          value={query()}
          onInput={(e) => {
            setQuery(e.currentTarget.value)
            setFocused(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setQuery('')
              setFocused(false)
              e.currentTarget.blur()
            } else if (e.key === 'Enter' && trimmed().length > 0) {
              e.preventDefault()
              const first = hits()[0]
              if (first) {
                setQuery('')
                setFocused(false)
                props.onPickGroup(first.groupIndex, first.itemKey ?? undefined)
              } else if (canAddCustom()) {
                handleAddCustom()
              }
            }
          }}
        />
        <span class={deck.key} aria-hidden="true">
          /
        </span>
      </div>

      <Show when={showMenu()}>
        <div class={styles.findMenu} data-test-id="wiw-find-menu">
          <For each={hits()}>
            {(hit) => (
              <button
                type="button"
                class={styles.findOption}
                onClick={() => {
                  setQuery('')
                  setFocused(false)
                  props.onPickGroup(hit.groupIndex, hit.itemKey ?? undefined)
                }}
              >
                <span class={styles.findOptionLabel}>{hit.label}</span>
                <Show when={hit.itemKey !== null}>
                  <span class={styles.findOptionGroup}>{hit.groupLabel}</span>
                </Show>
              </button>
            )}
          </For>
          <Show when={canAddCustom()}>
            <button type="button" class={styles.findAddOption} onClick={handleAddCustom}>
              <DeckGlyph name="plus" size={14} />
              Add &ldquo;{trimmed()}&rdquo; to {openGroup().label}
            </button>
          </Show>
        </div>
      </Show>
    </div>
  )
}
