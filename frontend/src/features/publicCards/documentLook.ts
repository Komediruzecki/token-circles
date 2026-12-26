import { createSignal, onCleanup } from 'solid-js'
import { readDocumentLook } from './cardLooks'
import type { Accessor } from 'solid-js'
import type { ThemeId } from '../../core/themes'

/**
 * Reactive accessor tracking `<html data-theme>` via a single MutationObserver.
 * Disposed automatically with the enclosing Solid reactive scope.
 */
export function createDocumentLook(): readonly [Accessor<ThemeId>, (next: ThemeId) => void] {
  const [look, setLook] = createSignal<ThemeId>(readDocumentLook())

  if (typeof document !== 'undefined' && typeof MutationObserver === 'function') {
    const sync = () => {
      const next = readDocumentLook()
      if (look() !== next) setLook(next)
    }
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
    onCleanup(() => {
      observer.disconnect()
    })
  }

  return [look, setLook] as const
}
