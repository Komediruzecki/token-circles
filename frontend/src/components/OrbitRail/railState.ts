/**
 * Which layout the Orbit rail takes (brand redesign, phase one), from the window's width and the
 * pin. Wide windows (1440 px and up) open it pinned, labels beside the tokens; desktop widths
 * (1024 to 1439 px) show the 76 px rail; tablet widths (769 to 1023 px) the 88 px rail with
 * captions; phone widths keep the drawer. The pin, stored as `sidebarPinned` ('1' or '0'),
 * overrides the width's default on desktop and wide windows only; with no key stored, the default
 * follows the width.
 *
 * One state for the whole app: App keys main's offset on it and the rail draws itself from it.
 * It starts on first read, so importing it touches neither the window nor storage.
 */
import { createSignal } from 'solid-js'

export type RailMode = 'open' | 'rail' | 'captioned' | 'drawer'
export type WidthBand = 'phone' | 'tablet' | 'desktop' | 'wide'

export const PIN_KEY = 'sidebarPinned'

/** The same edges the stylesheets use: Layout.module.css switches to the drawer at 768 px. */
export const BAND_QUERIES = {
  phone: '(max-width: 768px)',
  tablet: '(max-width: 1023px)',
  wide: '(min-width: 1440px)',
} as const

export function bandFor(matches: (query: string) => boolean): WidthBand {
  if (matches(BAND_QUERIES.phone)) return 'phone'
  if (matches(BAND_QUERIES.tablet)) return 'tablet'
  if (matches(BAND_QUERIES.wide)) return 'wide'
  return 'desktop'
}

export function modeFor(band: WidthBand, pin: string | null): RailMode {
  if (band === 'phone') return 'drawer'
  if (band === 'tablet') return 'captioned'
  if (pin === '1') return 'open'
  if (pin === '0') return 'rail'
  return band === 'wide' ? 'open' : 'rail'
}

const [band, setBand] = createSignal<WidthBand>('desktop')
const [pin, setPin] = createSignal<string | null>(null)
let stop: (() => void) | undefined

function readPin(): string | null {
  try {
    return localStorage.getItem(PIN_KEY)
  } catch {
    return null
  }
}

function start(): void {
  if (stop || typeof window === 'undefined') return
  setPin(readPin())
  // Each list is kept under the query it was made from: a browser may write a query back in a
  // form of its own (MediaQueryList.media), so nothing is looked up by that.
  const lists = new Map<string, MediaQueryList>(
    typeof window.matchMedia === 'function'
      ? Object.values(BAND_QUERIES).map((query) => [query, window.matchMedia(query)])
      : []
  )
  const update = () => setBand(bandFor((query) => lists.get(query)?.matches ?? false))
  for (const list of lists.values()) list.addEventListener('change', update)
  // Another tab pinned or unpinned it: follow, as a reload would.
  const onStorage = (e: StorageEvent) => {
    if (e.key === PIN_KEY) setPin(e.newValue)
  }
  window.addEventListener('storage', onStorage)
  stop = () => {
    for (const list of lists.values()) list.removeEventListener('change', update)
    window.removeEventListener('storage', onStorage)
  }
  update()
}

/** The rail's layout now: 'drawer' means the phone drawer, which the old sidebar still draws. */
export function railMode(): RailMode {
  start()
  return modeFor(band(), pin())
}

/** Pin the rail open (true) or back to the rail (false), and keep the choice. */
export function setRailPinned(open: boolean): void {
  start()
  const value = open ? '1' : '0'
  try {
    localStorage.setItem(PIN_KEY, value)
  } catch {
    /* storage off or full: the choice lasts until the page reloads */
  }
  setPin(value)
}

/** Forget the state and its listeners, so the next read starts over (tests). */
export function resetRailStateForTests(): void {
  stop?.()
  stop = undefined
  setBand('desktop')
  setPin(null)
}
