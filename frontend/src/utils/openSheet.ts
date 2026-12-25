/**
 * Which sheets are open over the page, for the messages that keep clear of them (core/toastStore.ts,
 * components/ToastContainer.tsx). A dialog says it is open with aria-modal="true", which is what
 * Toast.module.css asks as well; one on a page that is not shown is not open.
 */

/** How often `watchSheets` looks by itself: a sheet hidden with its page changes nothing it hears. */
const LOOK_AGAIN_MS = 500

/** What `selector` finds that is on screen: a page that is not shown stays in the document. */
const onScreen = (selector: string): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>(selector)].filter(
    (el) =>
      typeof el.checkVisibility !== 'function' || el.checkVisibility({ visibilityProperty: true })
  )

/** The sheets on screen, in the order they stand in the page. */
export function openSheets(): HTMLElement[] {
  return onScreen('[aria-modal="true"], dialog[open]')
}

/**
 * Whether news waits (core/toastStore.ts): behind a sheet, and behind a panel under the header
 * (Activity, Search: data-holds-news), which has no aria-modal and whose foot a message would cover
 * on a phone.
 */
export function newsWaits(): boolean {
  return openSheets().length > 0 || onScreen('[data-holds-news]').length > 0
}

/** Whether something open over `panel` shuts before it does: a menu of one of its rows, or a sheet. */
export function openOver(panel: HTMLElement): boolean {
  return panel.querySelector('[role="menu"]') !== null || openSheets().length > 0
}

/** Runs `look` each time a sheet may have opened or shut, until what it returns is called. */
export function watchSheets(look: () => void): () => void {
  const changes = new MutationObserver(look)
  changes.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-modal', 'open'],
  })
  const timer = setInterval(look, LOOK_AGAIN_MS)
  return () => {
    changes.disconnect()
    clearInterval(timer)
  }
}

/** An element's edges, on the screen. */
export interface Edges {
  top: number
  right: number
  bottom: number
  left: number
}

/** Where an element stands once nothing moves: a sheet still on its way up counts as up. */
export function restingEdges(el: HTMLElement): Edges {
  let top = 0
  let left = 0
  for (let at: Element | null = el; at instanceof HTMLElement; at = at.offsetParent) {
    top += at.offsetTop + (at === el ? 0 : at.clientTop)
    left += at.offsetLeft + (at === el ? 0 : at.clientLeft)
  }
  for (let at = el.parentElement; at && at !== document.body; at = at.parentElement) {
    top -= at.scrollTop
    left -= at.scrollLeft
  }
  return { top, left, right: left + el.offsetWidth, bottom: top + el.offsetHeight }
}

/** With no title and no cross (the command bar), the first line of the sheet: its field. */
const FIRST_LINE_PX = 64

/** The part of `sheet` that says what it is and shuts it: its title and its cross. */
export function headOf(sheet: HTMLElement): Edges {
  const titleId = sheet.getAttribute('aria-labelledby')?.split(' ')[0]
  const title = titleId ? document.getElementById(titleId) : sheet.querySelector('h1, h2, h3')
  const parts = [title, sheet.querySelector('.tc-close')]
    .filter((part): part is HTMLElement => part instanceof HTMLElement && sheet.contains(part))
    .map(restingEdges)
  if (parts.length === 0) {
    const all = restingEdges(sheet)
    return { ...all, bottom: Math.min(all.bottom, all.top + FIRST_LINE_PX) }
  }
  return {
    top: Math.min(...parts.map((part) => part.top)),
    right: Math.max(...parts.map((part) => part.right)),
    bottom: Math.max(...parts.map((part) => part.bottom)),
    left: Math.min(...parts.map((part) => part.left)),
  }
}
