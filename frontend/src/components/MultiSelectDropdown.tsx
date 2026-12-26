/**
 * MultiSelectDropdown — Orbit-themed custom multi-select filter popover rendered via SolidJS Portal.
 *
 * Replaces native <select> filter dropdowns with a styled pill trigger (showing selected swatch
 * dots and counts), a viewport-clamped floating listbox (--surface-floating / --border-floating),
 * custom checkboxes, category/tag color dots, optional icons & account-type badges, automatic
 * search input when options.length >= 8, full keyboard navigation (ArrowUp/Down, Enter/Space,
 * Escape), and outside-click/outside-scroll dismissal without closing when scrolling inside the list.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Match,
  onCleanup,
  Show,
  Switch,
} from 'solid-js'
import { Portal } from 'solid-js/web'
import { DidNotLoad } from '../features/redesignShell/DidNotLoad'
import { MULTI_SELECT } from './multiSelect.messages'
import styles from './MultiSelectDropdown.module.css'
import type { JSX } from 'solid-js'
import type { ReadState } from './Figure'

export interface MultiSelectOption {
  id: number
  label: string
  /** Its icon takes it, or a dot where the list has no icons. */
  color?: string | null
  icon?: string | null
  meta?: string
  group?: string
}

export interface MultiSelectDropdownProps {
  testId: string
  ariaLabel: string
  allLabel: string
  selectedCountLabel?: (count: number) => string
  options: ReadonlyArray<MultiSelectOption>
  selectedIds: readonly number[]
  onChange: (nextIds: number[]) => void
  /** The options' read: with none in, only an answer says there are none. Defaults to one. */
  read?: ReadState
  /** Said when the read failed: "Your tags didn't load." */
  readFailed?: string
  onRetry?: () => void
  /** Shows a filter input inside the popover. Defaults to true when options.length >= 8. */
  searchable?: boolean
  /** Shows the "All ..." reset row at the top when not searching. Defaults to true. */
  clearable?: boolean
  /** Optional custom icon renderer (e.g. getCategorySvg for categories). */
  renderIcon?: (option: MultiSelectOption) => JSX.Element
  class?: string
}

type FlatEntry =
  { kind: 'all'; key: 'all' } | { kind: 'option'; key: string; option: MultiSelectOption }

interface PopoverAnchor {
  top?: number
  bottom?: number
  left: number
  minWidth: number
  maxHeight: number
}

const EDGE = 8
const GAP = 6
const MIN_POPOVER_HEIGHT = 120
const MAX_POPOVER_HEIGHT = 320

export default function MultiSelectDropdown(props: MultiSelectDropdownProps) {
  const uid = createUniqueId()
  const listboxId = `multiselect-list-${uid}`

  const [open, setOpen] = createSignal(false)
  const [query, setQuery] = createSignal('')
  const [activeIndex, setActiveIndex] = createSignal(0)
  const [anchor, setAnchor] = createSignal<PopoverAnchor>({
    top: 0,
    left: EDGE,
    minWidth: 224,
    maxHeight: MAX_POPOVER_HEIGHT,
  })

  let triggerEl: HTMLButtonElement | undefined
  let popoverEl: HTMLDivElement | undefined
  let searchEl: HTMLInputElement | undefined
  let searchClearEl: HTMLButtonElement | undefined
  let listEl: HTMLDivElement | undefined
  let openedAt = { top: 0, left: 0 }

  const showSearch = createMemo(() => props.searchable ?? props.options.length >= 8)
  const showClearable = createMemo(() => props.clearable !== false)

  const selectedSet = createMemo(() => new Set(props.selectedIds))

  const selectedOptions = createMemo(() => {
    const set = selectedSet()
    return props.options.filter((opt) => set.has(opt.id))
  })

  const swatchColors = createMemo(() =>
    selectedOptions()
      .map((opt) => opt.color)
      .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      .slice(0, 3)
  )

  const triggerText = createMemo(() => {
    const count = props.selectedIds.length
    if (count === 0) return props.allLabel
    if (count === 1) {
      const only = props.options.find((opt) => opt.id === props.selectedIds[0])
      if (only) return only.label
    }
    return props.selectedCountLabel ? props.selectedCountLabel(count) : MULTI_SELECT.selected(count)
  })

  const filteredOptions = createMemo(() => {
    const q = query().trim().toLowerCase()
    if (!q) return props.options
    return props.options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.meta ? opt.meta.toLowerCase().includes(q) : false) ||
        (opt.group ? opt.group.toLowerCase().includes(q) : false)
    )
  })

  const hasMultipleGroups = createMemo(() => {
    const groups = new Set<string>()
    for (const opt of filteredOptions()) {
      if (opt.group) groups.add(opt.group)
    }
    return groups.size > 1
  })

  const flatEntries = createMemo<FlatEntry[]>(() => {
    const entries: FlatEntry[] = []
    if (showClearable() && query().trim().length === 0) {
      entries.push({ kind: 'all', key: 'all' })
    }
    for (const opt of filteredOptions()) {
      entries.push({ kind: 'option', key: `opt-${opt.id}`, option: opt })
    }
    return entries
  })

  const entryIndexByKey = createMemo(() => {
    const map = new Map<string, number>()
    flatEntries().forEach((entry, idx) => {
      map.set(entry.key, idx)
    })
    return map
  })

  const positionPopover = () => {
    if (!triggerEl) return
    const rect = triggerEl.getBoundingClientRect()
    openedAt = { top: rect.top, left: rect.left }
    const viewportW = window.visualViewport?.width ?? window.innerWidth
    const viewportH = window.visualViewport?.height ?? window.innerHeight
    const minWidth = Math.min(
      Math.max(224, Math.round(rect.width)),
      Math.max(160, viewportW - EDGE * 2)
    )
    const width = popoverEl?.offsetWidth || minWidth
    const height = Math.min(
      MAX_POPOVER_HEIGHT,
      popoverEl?.scrollHeight || popoverEl?.offsetHeight || 260
    )
    const left = Math.max(EDGE, Math.min(rect.left, viewportW - width - EDGE))

    const roomBelow = viewportH - rect.bottom - GAP - EDGE
    const roomAbove = rect.top - GAP - EDGE
    if (height > roomBelow && roomAbove > roomBelow) {
      const maxHeight = Math.max(
        MIN_POPOVER_HEIGHT,
        Math.min(MAX_POPOVER_HEIGHT, Math.floor(roomAbove))
      )
      setAnchor({
        bottom: Math.max(EDGE, window.innerHeight - rect.top + GAP),
        left,
        minWidth,
        maxHeight,
      })
    } else {
      const maxHeight = Math.max(
        MIN_POPOVER_HEIGHT,
        Math.min(MAX_POPOVER_HEIGHT, Math.floor(roomBelow))
      )
      setAnchor({
        top: Math.max(EDGE, rect.bottom + GAP),
        left,
        minWidth,
        maxHeight,
      })
    }
  }

  const close = (refocus = false) => {
    setOpen(false)
    setQuery('')
    if (refocus) triggerEl?.focus({ preventScroll: true })
  }

  const openPopover = (focusEnd = false) => {
    setQuery('')
    positionPopover()
    setOpen(true)
    const entries = flatEntries()
    setActiveIndex(focusEnd && entries.length > 0 ? entries.length - 1 : 0)
    queueMicrotask(() => {
      positionPopover()
      const isCoarse =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches
      if (showSearch() && searchEl && !isCoarse) {
        searchEl.focus({ preventScroll: true })
      } else {
        listEl?.focus({ preventScroll: true })
      }
    })
  }

  const toggle = () => {
    if (open()) close(false)
    else openPopover(false)
  }

  const toggleOption = (id: number) => {
    const current = props.selectedIds
    if (current.includes(id)) {
      props.onChange(current.filter((x) => x !== id))
    } else {
      props.onChange([...current, id])
    }
  }

  const activateEntry = (entry: FlatEntry | undefined) => {
    if (!entry) return
    if (entry.kind === 'all') {
      props.onChange([])
    } else {
      toggleOption(entry.option.id)
    }
  }

  const scrollEntryIntoView = (index: number) => {
    if (!listEl) return
    const target = listEl.querySelector<HTMLElement>(`[data-flat-index="${index}"]`)
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'nearest' })
    }
  }

  const moveActive = (delta: number) => {
    const count = flatEntries().length
    if (count === 0) return
    const next = (activeIndex() + delta + count) % count
    setActiveIndex(next)
    scrollEntryIntoView(next)
  }

  const onTriggerKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open()) {
        openPopover(e.key === 'ArrowUp')
      } else {
        moveActive(e.key === 'ArrowDown' ? 1 : -1)
      }
    }
  }

  const onPopoverKeyDown = (e: KeyboardEvent) => {
    const inSearch = e.target === searchEl
    const inSearchClear =
      e.target === searchClearEl ||
      (e.target instanceof Node && Boolean(searchClearEl?.contains(e.target)))
    switch (e.key) {
      case 'Escape':
        e.preventDefault()
        e.stopPropagation()
        close(true)
        break
      case 'ArrowDown':
        e.preventDefault()
        moveActive(1)
        break
      case 'ArrowUp':
        e.preventDefault()
        moveActive(-1)
        break
      case 'Home':
        if (!inSearch) {
          e.preventDefault()
          setActiveIndex(0)
          scrollEntryIntoView(0)
        }
        break
      case 'End':
        if (!inSearch) {
          e.preventDefault()
          const last = Math.max(0, flatEntries().length - 1)
          setActiveIndex(last)
          scrollEntryIntoView(last)
        }
        break
      case 'Enter':
        if (!inSearchClear) {
          e.preventDefault()
          activateEntry(flatEntries()[activeIndex()])
        }
        break
      case ' ':
        if (!inSearch && !inSearchClear) {
          e.preventDefault()
          activateEntry(flatEntries()[activeIndex()])
        }
        break
      case 'Tab':
        close(true)
        break
    }
  }

  createEffect(() => {
    const len = flatEntries().length
    if (len === 0) {
      setActiveIndex(0)
    } else if (activeIndex() >= len) {
      setActiveIndex(len - 1)
    }
  })

  createEffect(() => {
    if (!open()) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close(true)
      }
    }

    const onPointerDown = (e: Event) => {
      const target = e.target as Node | null
      if (!target) return
      if (popoverEl?.contains(target) || triggerEl?.contains(target)) return
      close(false)
    }

    const onScroll = (e: Event) => {
      const target = e.target as Node | null
      // Never close when scrolling inside the popover's own option list.
      if (target && popoverEl?.contains(target)) return
      const rect = triggerEl?.getBoundingClientRect()
      if (
        !rect ||
        Math.abs(rect.top - openedAt.top) > 1 ||
        Math.abs(rect.left - openedAt.left) > 1
      ) {
        close(false)
      }
    }

    const onResize = () => {
      positionPopover()
    }

    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    window.addEventListener('resize', onResize)
    const vv = window.visualViewport
    vv?.addEventListener('resize', onResize)

    onCleanup(() => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('scroll', onScroll, { capture: true })
      window.removeEventListener('resize', onResize)
      vv?.removeEventListener('resize', onResize)
    })
  })

  const activeDescendantId = () => {
    const entry = flatEntries()[activeIndex()]
    return entry ? `${listboxId}-${entry.key}` : undefined
  }

  return (
    <>
      <button
        ref={triggerEl}
        type="button"
        class={`${styles.trigger}${props.class ? ` ${props.class}` : ''}`}
        classList={{
          [styles.triggerActive]: props.selectedIds.length > 0,
          [styles.triggerOpen]: open(),
        }}
        data-test-id={props.testId}
        data-selected-count={String(props.selectedIds.length)}
        aria-label={props.ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open() ? 'true' : 'false'}
        aria-controls={open() ? listboxId : undefined}
        onClick={toggle}
        onKeyDown={onTriggerKeyDown}
      >
        <Show when={swatchColors().length > 0}>
          <span class={styles.swatchStack} aria-hidden="true">
            <For each={swatchColors()}>
              {(color) => <span class={styles.swatchDot} style={{ background: color }} />}
            </For>
          </span>
        </Show>
        <span class={styles.triggerLabel}>{triggerText()}</span>
        <svg
          class={styles.chevron}
          classList={{ [styles.chevronOpen]: open() }}
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      <Show when={open()}>
        <Portal>
          <div
            ref={popoverEl}
            class={styles.popover}
            data-test-id={`${props.testId}-popover`}
            style={{
              top: anchor().top === undefined ? undefined : `${anchor().top}px`,
              bottom: anchor().bottom === undefined ? undefined : `${anchor().bottom}px`,
              left: `${anchor().left}px`,
              'min-width': `${anchor().minWidth}px`,
              'max-height': `${anchor().maxHeight}px`,
            }}
            onKeyDown={onPopoverKeyDown}
          >
            <Show when={showSearch()}>
              <div class={styles.searchWrap}>
                <svg
                  class={styles.searchIcon}
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m21 21-4.35-4.35" />
                </svg>
                <input
                  ref={searchEl}
                  type="text"
                  role="combobox"
                  aria-expanded="true"
                  aria-autocomplete="list"
                  class={styles.searchInput}
                  placeholder={MULTI_SELECT.filter}
                  aria-label={MULTI_SELECT.search({ what: props.ariaLabel.toLowerCase() })}
                  aria-controls={listboxId}
                  aria-activedescendant={activeDescendantId()}
                  data-test-id={`${props.testId}-search`}
                  value={query()}
                  onInput={(e) => {
                    setQuery(e.currentTarget.value)
                    setActiveIndex(0)
                  }}
                />
                <Show when={query().length > 0}>
                  <button
                    ref={searchClearEl}
                    type="button"
                    class={styles.searchClear}
                    aria-label={MULTI_SELECT.clearSearch}
                    onClick={() => {
                      setQuery('')
                      setActiveIndex(0)
                      searchEl?.focus({ preventScroll: true })
                    }}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      aria-hidden="true"
                    >
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                </Show>
              </div>
            </Show>

            <div
              ref={listEl}
              id={listboxId}
              class={styles.list}
              role="listbox"
              aria-multiselectable="true"
              aria-label={props.ariaLabel}
              aria-activedescendant={activeDescendantId()}
              tabIndex={0}
              data-test-id={`${props.testId}-listbox`}
            >
              <Show when={showClearable() && query().trim().length === 0}>
                <button
                  id={`${listboxId}-all`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={props.selectedIds.length === 0 ? 'true' : 'false'}
                  data-flat-index="0"
                  data-option-label={props.allLabel}
                  data-test-id={`${props.testId}-option-all`}
                  class={styles.option}
                  classList={{
                    [styles.optionSelected]: props.selectedIds.length === 0,
                    [styles.optionHighlighted]: activeIndex() === 0,
                  }}
                  onMouseDown={(e) => {
                    e.preventDefault()
                  }}
                  onMouseEnter={() => setActiveIndex(0)}
                  onClick={() => {
                    props.onChange([])
                  }}
                >
                  <span
                    class={styles.checkBox}
                    classList={{ [styles.checkBoxChecked]: props.selectedIds.length === 0 }}
                    aria-hidden="true"
                  >
                    <Show when={props.selectedIds.length === 0}>
                      <svg
                        width="10"
                        height="10"
                        viewBox="0 0 12 12"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="M2.2 6.2 4.8 8.8 9.8 3.2" />
                      </svg>
                    </Show>
                  </span>
                  <span class={styles.optionLabel}>{props.allLabel}</span>
                  <Show when={props.selectedIds.length > 0}>
                    <span class={styles.clearHint}>{MULTI_SELECT.clear}</span>
                  </Show>
                </button>
                <Show when={filteredOptions().length > 0}>
                  <div class={styles.divider} aria-hidden="true" />
                </Show>
              </Show>

              <Show
                when={filteredOptions().length > 0}
                fallback={
                  <Switch
                    fallback={
                      <div class={styles.emptyState}>
                        {query().trim().length > 0
                          ? MULTI_SELECT.noMatches
                          : MULTI_SELECT.noOptions}
                      </div>
                    }
                  >
                    <Match when={props.read === 'waiting'}>
                      <div class={styles.emptyState}>{MULTI_SELECT.loading}</div>
                    </Match>
                    <Match when={props.read === 'failed'}>
                      <div class={styles.failedState}>
                        <DidNotLoad
                          testId={props.testId}
                          onRetry={() => props.onRetry?.()}
                          focusTarget={() => triggerEl}
                        >
                          {props.readFailed}
                        </DidNotLoad>
                      </div>
                    </Match>
                  </Switch>
                }
              >
                <For each={filteredOptions()}>
                  {(opt, idx) => {
                    const showGroupHeader = () => {
                      if (!hasMultipleGroups() || !opt.group) return false
                      const prev = filteredOptions()[idx() - 1]
                      return !prev || prev.group !== opt.group
                    }
                    const flatIdx = () => entryIndexByKey().get(`opt-${opt.id}`) ?? -1
                    const selected = () => selectedSet().has(opt.id)
                    const highlighted = () => activeIndex() === flatIdx()
                    return (
                      <>
                        <Show when={showGroupHeader()}>
                          <div class={styles.groupLabel} role="presentation">
                            {opt.group}
                          </div>
                        </Show>
                        <button
                          id={`${listboxId}-opt-${opt.id}`}
                          type="button"
                          role="option"
                          tabIndex={-1}
                          aria-selected={selected() ? 'true' : 'false'}
                          data-flat-index={flatIdx()}
                          data-option-id={String(opt.id)}
                          data-option-label={opt.label}
                          data-test-id={`${props.testId}-option-${opt.id}`}
                          class={styles.option}
                          classList={{
                            [styles.optionSelected]: selected(),
                            [styles.optionHighlighted]: highlighted(),
                          }}
                          onMouseDown={(e) => {
                            e.preventDefault()
                          }}
                          onMouseEnter={() => {
                            const i = flatIdx()
                            if (i >= 0) setActiveIndex(i)
                          }}
                          onClick={() => {
                            toggleOption(opt.id)
                          }}
                        >
                          <span
                            class={styles.checkBox}
                            classList={{ [styles.checkBoxChecked]: selected() }}
                            aria-hidden="true"
                          >
                            <Show when={selected()}>
                              <svg
                                width="10"
                                height="10"
                                viewBox="0 0 12 12"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2.2"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              >
                                <path d="M2.2 6.2 4.8 8.8 9.8 3.2" />
                              </svg>
                            </Show>
                          </span>
                          <Show when={!props.renderIcon && opt.color}>
                            {(color) => (
                              <span
                                class={styles.optionDot}
                                style={{ background: color() }}
                                aria-hidden="true"
                              />
                            )}
                          </Show>
                          <Show when={props.renderIcon}>
                            {(renderIcon) => (
                              <span
                                class={styles.optionIcon}
                                style={{ '--own': opt.color ?? undefined }}
                                aria-hidden="true"
                              >
                                {renderIcon()(opt)}
                              </span>
                            )}
                          </Show>
                          <span class={styles.optionLabel}>{opt.label}</span>
                          <Show when={opt.meta}>
                            {(meta) => <span class={styles.optionMeta}>{meta()}</span>}
                          </Show>
                        </button>
                      </>
                    )
                  }}
                </For>
              </Show>
            </div>
          </div>
        </Portal>
      </Show>
    </>
  )
}
