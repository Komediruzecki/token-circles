import { Index, onCleanup, onMount } from 'solid-js'
import { PresetChips } from '../controls/PresetChips'
import styles from '../WhereItWent.module.css'
import { DataBar } from './DataBar'
import { DeckNav } from './DeckNav'
import { FindField } from './FindField'
import { GroupEditor } from './GroupEditor'
import { GroupGrid } from './GroupGrid'
import { IncomeRow } from './IncomeRow'
import { useGroupEditing } from './useGroupEditing'
import type { CardStore } from '../createCard'

export function Builder(props: { store: CardStore }) {
  const editing = useGroupEditing(props.store)
  let editorCardEl: HTMLDivElement | undefined
  let findEl: HTMLInputElement | undefined

  const openGroup = (index: number, itemKey?: string) => {
    const groups = props.store.input().groups
    const clamped = Math.max(0, Math.min(groups.length - 1, index))
    props.store.setOpenGroupIndex(clamped)
    if (itemKey) {
      editing.openSubItem(itemKey)
    }
    if (typeof editorCardEl?.scrollIntoView === 'function') {
      editorCardEl.scrollIntoView({ block: 'nearest' })
    }
    editing.focusGroupField(clamped)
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

  return (
    <div class={styles.builder}>
      <DataBar store={props.store} />

      <div class={styles.presetRow} role="group" aria-label="Examples">
        <span class={styles.presetLabel}>Examples</span>
        <PresetChips store={props.store} />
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

      <div ref={editorCardEl} class={styles.inlineEditorCard}>
        <div class={styles.editorBody}>
          <Index each={props.store.input().groups}>
            {(group, idx) => (
              <GroupEditor
                store={props.store}
                group={group()}
                active={props.store.openGroupIndex() === idx}
                expandedItems={editing.expandedItems()}
                onToggleItem={editing.toggleSubItem}
                onOpenItem={editing.openSubItem}
                onFieldRef={(el) => {
                  editing.setFieldRef(idx, el)
                }}
                onEnterNext={() => {
                  editing.stepGroup(1)
                }}
              />
            )}
          </Index>
        </div>

        <DeckNav
          store={props.store}
          inline
          onBack={() => {
            editing.stepGroup(-1)
          }}
          onNext={() => {
            editing.stepGroup(1)
          }}
        />
      </div>
    </div>
  )
}
