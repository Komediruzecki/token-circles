import { createSignal } from 'solid-js'
import type { CardStore } from '../createCard'

/**
 * Shared state and focus helpers for stepping through spending groups and toggling split lines.
 */
export function useGroupEditing(store: CardStore) {
  const [expandedItems, setExpandedItems] = createSignal<Set<string>>(new Set())
  const fieldRefs: Array<HTMLInputElement | undefined> = []

  const setFieldRef = (index: number, el: HTMLInputElement) => {
    fieldRefs[index] = el
  }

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

  const toggleSubItem = (itemKey: string) => {
    setExpandedItems((prev) => {
      const next = new Set(prev)
      if (next.has(itemKey)) next.delete(itemKey)
      else next.add(itemKey)
      return next
    })
  }

  const stepGroup = (delta: number) => {
    const groups = store.input().groups
    if (groups.length === 0) return
    const nextIdx = (store.openGroupIndex() + delta + groups.length) % groups.length
    store.setOpenGroupIndex(nextIdx)
    store.bumpWave(true)
    focusGroupField(nextIdx)
  }

  return {
    expandedItems,
    setFieldRef,
    focusGroupField,
    openSubItem,
    toggleSubItem,
    stepGroup,
  }
}
