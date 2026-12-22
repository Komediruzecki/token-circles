/**
 * Shared deck UI primitives extracted from the v6.0.1 category-review design: crisp 2px glyphs,
 * keyboard hint badges (auto-hidden on touch), and Escape-key sheet helpers.
 */

const DECK_ICONS = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  chevron: 'M6 9l6 6 6-6',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  plus: 'M12 5v14M5 12h14',
  play: 'M7 4.5l12 7.5-12 7.5z',
  stop: 'M6 6h12v12H6z',
  download: 'M12 4v12m0 0l-4.5-4.5M12 16l4.5-4.5M4 20h16',
  copy: 'M9 9h10v10H9zM5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1',
  undo: 'M3 10h11a5 5 0 010 10H9M3 10l4-4M3 10l4 4',
  arrowLeft: 'M19 12H5M12 19l-7-7 7-7',
  arrowRight: 'M5 12h14M12 5l7 7-7 7',
  sun: 'M12 17a5 5 0 100-10 5 5 0 000 10zM12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41',
  moon: 'M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z',
  sliders: 'M4 6h16M4 12h16M4 18h16M9 4v4M15 10v4M11 16v4',
  share: 'M12 3v12M8 7l4-4 4 4M5 13v6a2 2 0 002 2h10a2 2 0 002-2v-6',
} as const

export type DeckGlyphName = keyof typeof DECK_ICONS

export function DeckGlyph(props: { name: DeckGlyphName; size?: number; class?: string }) {
  return (
    <svg
      class={props.class}
      width={props.size ?? 16}
      height={props.size ?? 16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={DECK_ICONS[props.name]} />
    </svg>
  )
}

export function foldSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

export function onEscape(close: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
}

/** WAI-ARIA arrow-key handler for custom button radiogroups (matches LoanCompare). */
export function onRadioGroupKey<T extends string>(
  order: readonly T[],
  current: () => T,
  select: (next: T) => void
) {
  return (event: KeyboardEvent) => {
    const steps: Record<string, number> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
    }
    const step = steps[event.key]
    if (!step) return
    event.preventDefault()
    const idx = Math.max(0, order.indexOf(current()))
    const next = order[(idx + step + order.length) % order.length]!
    select(next)
    const group = event.currentTarget as HTMLElement
    queueMicrotask(() => {
      const radios = group.querySelectorAll<HTMLElement>('[role="radio"]')
      const nextIdx = order.indexOf(next)
      radios[nextIdx]?.focus()
    })
  }
}
