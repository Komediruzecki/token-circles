/**
 * The person's first entry of their own in local-first, and what follows it.
 *
 * Own means made in a profile that is not one of the examples, by the rule the example data strip
 * uses (demoMode.ts, isExampleProfileName on the open profile). An entry is any write the app
 * announces (dataChangedEvent.ts: typed, imported, edited, deleted), except making or renaming a
 * profile, which holds nothing yet. A restore that brings a profile of their own counts too
 * (markOwnData, from Settings).
 *
 * After it:
 * - the browser is asked, once, to keep the data (keptInBrowser.ts). A later visit with own data
 *   asks too, which covers a restore and a visit from before this build: the ask itself is once
 *   per browser.
 * - in a Safari tab on an iPhone or iPad, the Home Screen notice is wanted
 *   (components/HomeScreenNotice.tsx): Safari deletes a site's data after seven days of use without
 *   a visit to it, and the Home Screen app keeps it. The notice is also wanted as the import page
 *   opens on an own profile, before the first import is made. Once closed, it is gone for good.
 *
 * A signed-in account's data is on the server: none of this runs there.
 */
import { needsIosInstallHint } from '@pwa-kit'
import { createEffect, createSignal, on } from 'solid-js'
import { DATA_CHANGED_EVENT } from './dataChangedEvent'
import { askOnceByItself } from './keptInBrowser'

/** Set once the person has made an entry of their own in this browser. */
export const OWN_ENTRY_KEY = 'finance_own_entry'
/** Set once the Home Screen notice is closed: it never shows again in this browser. */
export const HOME_SCREEN_NOTICE_KEY = 'finance_home_screen_notice'

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Storage refused: the flag lasts as long as the page.
  }
}

const [noticeClosed, setNoticeClosed] = createSignal(read(HOME_SCREEN_NOTICE_KEY) !== null)
const [noticeWanted, setNoticeWanted] = createSignal(false)

/** True while the Home Screen notice should be drawn (it still waits for any dialog or tour). */
export const homeScreenNoticeWanted = (): boolean => noticeWanted()

/** Closes the notice for good, in this browser. */
export function closeHomeScreenNotice(): void {
  setNoticeWanted(false)
  setNoticeClosed(true)
  write(HOME_SCREEN_NOTICE_KEY, new Date().toISOString())
}

/** For tests: back to a browser that has never seen the notice. */
export function resetHomeScreenNoticeForTest(opts: { keepStorage?: boolean } = {}): void {
  if (!opts.keepStorage) write(HOME_SCREEN_NOTICE_KEY, null)
  setNoticeWanted(false)
  setNoticeClosed(read(HOME_SCREEN_NOTICE_KEY) !== null)
}

/** Whether a write to `endpoint` is an entry: anything but a profile of its own. */
export function countsAsOwnEntry(endpoint: string): boolean {
  return !/^\/api\/profiles(\/|$|\?)/.test(endpoint)
}

/** Records that this browser holds data of the person's own (a restore brought some). */
export function markOwnData(): void {
  if (read(OWN_ENTRY_KEY) === null) write(OWN_ENTRY_KEY, new Date().toISOString())
}

/** Forgets it, when everything here is erased. */
export function forgetOwnData(): void {
  write(OWN_ENTRY_KEY, null)
}

export interface OwnEntryWatch {
  /** Local-first: the data is only in this browser. Fixed per load. */
  localFirst: boolean
  /** True while the open profile is the person's own, not an example. */
  ownProfileOpen: () => boolean
  /** The page on screen. */
  page: () => string
  /** A Safari tab on iOS or iPadOS, not the Home Screen app. */
  iosSafariTab?: () => boolean
  /** Asks the browser to keep the data, once per browser. */
  askByItself?: () => Promise<unknown>
}

/** Starts watching, inside a reactive owner (App). Returns the stop. */
export function watchOwnEntries(watch: OwnEntryWatch): () => void {
  if (!watch.localFirst) return () => {}
  const iosSafariTab = watch.iosSafariTab ?? needsIosInstallHint
  const ask = watch.askByItself ?? (() => askOnceByItself())
  const askQuietly = () => {
    void ask().catch(() => undefined)
  }
  const offerNotice = () => {
    if (!noticeClosed() && iosSafariTab()) setNoticeWanted(true)
  }

  if (read(OWN_ENTRY_KEY) !== null) askQuietly()

  const onWrite = (event: Event) => {
    const endpoint = (event as CustomEvent<{ endpoint?: unknown }>).detail?.endpoint
    if (typeof endpoint !== 'string' || !countsAsOwnEntry(endpoint)) return
    if (!watch.ownProfileOpen()) return
    const first = read(OWN_ENTRY_KEY) === null
    markOwnData()
    if (first) askQuietly()
    offerNotice()
  }
  window.addEventListener(DATA_CHANGED_EVENT, onWrite)

  createEffect(
    on([watch.page, watch.ownProfileOpen], ([page, own]) => {
      if (page === 'import' && own) offerNotice()
    })
  )

  return () => {
    window.removeEventListener(DATA_CHANGED_EVENT, onWrite)
  }
}
