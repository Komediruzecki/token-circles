import { createSignal, For, Index, onCleanup, onMount, Show } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import { PRESETS } from '../presets'
import styles from '../WhereItWent.module.css'
import { DataBar } from './DataBar'
import { DeckNav } from './DeckNav'
import { EditorSheet } from './EditorSheet'
import { FindField } from './FindField'
import { GroupEditor } from './GroupEditor'
import { GroupGrid } from './GroupGrid'
import { IncomeRow } from './IncomeRow'
import type { CardStore } from '../createCard'

export function Builder(props: {
  store: CardStore
  mobile: boolean
  sheetOpen?: boolean
  setSheetOpen?: (open: boolean) => void
}) {
  const [localSheetOpen, setLocalSheetOpen] = createSignal(false)
  const sheetOpen = () => (props.sheetOpen !== undefined ? props.sheetOpen : localSheetOpen())
  const setSheetOpen = (open: boolean) => {
    if (props.setSheetOpen) props.setSheetOpen(open)
    else setLocalSheetOpen(open)
  }

  const [expandedItems, setExpandedItems] = createSignal<Set<string>>(new Set())
  const fieldRefs: Array<HTMLInputElement | undefined> = []
  let editorCardEl: HTMLDivElement | undefined
  let findEl: HTMLInputElement | undefined

  const focusGroupField = (index: number) => {
    const field = fieldRefs[index]
    if (field) {
      field.focus({ preventScroll: true })
    }
  }

  const openSubItem = (itemKey: string) => {
    setExpandedItems((prev) => {
      if (prev.has(itemKey)) return prev
      const next = new Set(prev)
      next.add(itemKey)
      return next
    })
  }

  const openGroup = (index: number, itemKey?: string) => {
    const groups = props.store.input().groups
    const clamped = Math.max(0, Math.min(groups.length - 1, index))
    props.store.setOpenGroupIndex(clamped)
    if (itemKey) {
      openSubItem(itemKey)
    }
    if (props.mobile) {
      setSheetOpen(true)
    } else if (typeof editorCardEl?.scrollIntoView === 'function') {
      editorCardEl.scrollIntoView({ block: 'nearest' })
    }
    focusGroupField(clamped)
  }

  const stepGroup = (delta: number) => {
    const groups = props.store.input().groups
    const nextIdx = (props.store.openGroupIndex() + delta + groups.length) % groups.length
    props.store.setOpenGroupIndex(nextIdx)
    props.store.bumpWave(true)
    focusGroupField(nextIdx)
  }

  const handleEnterNext = () => {
    const groups = props.store.input().groups
    if (props.mobile && props.store.openGroupIndex() >= groups.length - 1) {
      setSheetOpen(false)
      return
    }
    stepGroup(1)
  }

  const toggleSubItem = (itemKey: string) => {
    setExpandedItems((prev) => {
      const next = new Set(prev)
      if (next.has(itemKey)) next.delete(itemKey)
      else next.add(itemKey)
      return next
    })
  }

  onMount(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      e.preventDefault()
      findEl?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    onCleanup(() => {
      window.removeEventListener('keydown', onKeyDown)
    })
  })

  const customActive = () =>
    props.store.hasCustomDraft() &&
    !props.store.isExample() &&
    !props.store.realState().active &&
    props.store.activePreset() === null

  return (
    <div class={styles.builder}>
      <DataBar store={props.store} />

      <div class={styles.presetRow} role="group" aria-label="Examples">
        <span class={styles.presetLabel}>Examples</span>
        <div class={deck.chipRow}>
          <Show when={props.store.hasCustomDraft()}>
            <button
              type="button"
              class={deck.chip}
              classList={{ [deck.chipOn]: customActive() }}
              data-test-id="wiw-preset-custom"
              onClick={() => {
                props.store.restoreCustomDraft()
              }}
            >
              My numbers
            </button>
          </Show>
          <For each={PRESETS}>
            {(p) => (
              <button
                type="button"
                class={deck.chip}
                classList={{ [deck.chipOn]: props.store.activePreset() === p.id }}
                data-test-id={`wiw-preset-${p.id}`}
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

      <IncomeRow
        store={props.store}
        onEnter={() => {
          openGroup(0)
        }}
      />

      <section class={styles.section} aria-label="Spending groups">
        <FindField
          store={props.store}
          inputRef={(el) => {
            findEl = el
          }}
          onPickGroup={(idx, itemKey) => {
            openGroup(idx, itemKey)
          }}
        />

        <GroupGrid
          store={props.store}
          onOpenGroup={(idx) => {
            openGroup(idx)
          }}
        />
      </section>

      <EditorSheet
        mobile={props.mobile}
        open={sheetOpen()}
        onClose={() => {
          setSheetOpen(false)
        }}
        cardRef={(el) => {
          editorCardEl = el
        }}
        footer={
          <DeckNav
            store={props.store}
            inline={!props.mobile}
            onBack={() => {
              stepGroup(-1)
            }}
            onNext={() => {
              stepGroup(1)
            }}
            onDone={
              props.mobile
                ? () => {
                    setSheetOpen(false)
                  }
                : undefined
            }
          />
        }
      >
        <Index each={props.store.input().groups}>
          {(group, idx) => (
            <GroupEditor
              store={props.store}
              group={group()}
              active={props.store.openGroupIndex() === idx}
              expandedItems={expandedItems()}
              onToggleItem={toggleSubItem}
              onOpenItem={openSubItem}
              onFieldRef={(el) => {
                fieldRefs[idx] = el
              }}
              onEnterNext={handleEnterNext}
            />
          )}
        </Index>
      </EditorSheet>
    </div>
  )
}
