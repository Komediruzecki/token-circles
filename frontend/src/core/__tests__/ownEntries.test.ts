/**
 * The person's first entry of their own in local-first (ownEntries.ts): what counts, the ask that
 * follows it, and when the Home Screen notice is wanted on an iPhone or iPad.
 */
import { createRoot, createSignal } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATA_CHANGED_EVENT } from '../dataChangedEvent'
import {
  closeHomeScreenNotice,
  countsAsOwnEntry,
  forgetOwnData,
  HOME_SCREEN_NOTICE_KEY,
  homeScreenNoticeWanted,
  markOwnData,
  OWN_ENTRY_KEY,
  resetHomeScreenNoticeForTest,
  watchOwnEntries,
} from '../ownEntries'

const write = (endpoint: string) =>
  window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { endpoint } }))

interface Setup {
  localFirst?: boolean
  own?: boolean
  page?: string
  ios?: boolean
}

function watch(setup: Setup = {}) {
  const [own, setOwn] = createSignal(setup.own ?? true)
  const [page, setPage] = createSignal(setup.page ?? 'dashboard')
  const ask = vi.fn(async () => true)
  let stop = () => {}
  createRoot((dispose) => {
    const unwatch = watchOwnEntries({
      localFirst: setup.localFirst ?? true,
      ownProfileOpen: own,
      page,
      iosSafariTab: () => setup.ios ?? false,
      askByItself: ask,
    })
    stop = () => {
      unwatch()
      dispose()
    }
  })
  return { ask, setOwn, setPage, stop }
}

let running: { stop: () => void } | null = null
const start = (setup?: Setup) => {
  const watched = watch(setup)
  running = watched
  return watched
}

beforeEach(() => {
  localStorage.clear()
  resetHomeScreenNoticeForTest()
})

afterEach(() => {
  running?.stop()
  running = null
})

describe('what counts as an entry of their own', () => {
  it('a transaction, an account, an import', () => {
    expect(countsAsOwnEntry('/api/transactions')).toBe(true)
    expect(countsAsOwnEntry('/api/accounts/4')).toBe(true)
    expect(countsAsOwnEntry('/api/import/bank/commit')).toBe(true)
  })

  it('not a profile alone: making or renaming one holds nothing yet', () => {
    expect(countsAsOwnEntry('/api/profiles')).toBe(false)
    expect(countsAsOwnEntry('/api/profiles/3')).toBe(false)
  })
})

describe('the first entry of their own', () => {
  it('is remembered and asks the browser to keep the data', () => {
    const { ask } = start()
    write('/api/transactions')
    expect(localStorage.getItem(OWN_ENTRY_KEY)).not.toBeNull()
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('in an example profile does not count', () => {
    const { ask } = start({ own: false })
    write('/api/transactions')
    expect(localStorage.getItem(OWN_ENTRY_KEY)).toBeNull()
    expect(ask).not.toHaveBeenCalled()
  })

  it('making a profile does not count', () => {
    const { ask } = start()
    write('/api/profiles')
    expect(localStorage.getItem(OWN_ENTRY_KEY)).toBeNull()
    expect(ask).not.toHaveBeenCalled()
  })

  it('signed in, with the data on the server: nothing at all', () => {
    const { ask } = start({ localFirst: false, ios: true })
    write('/api/transactions')
    expect(localStorage.getItem(OWN_ENTRY_KEY)).toBeNull()
    expect(ask).not.toHaveBeenCalled()
    expect(homeScreenNoticeWanted()).toBe(false)
  })

  it('a later visit with own data asks again by itself (the ask is once per browser there)', () => {
    markOwnData()
    const { ask } = start()
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('a later visit without own data asks nothing', () => {
    const { ask } = start()
    expect(ask).not.toHaveBeenCalled()
  })

  it('after an erase, the next visit asks nothing', () => {
    markOwnData()
    forgetOwnData()
    const { ask } = start()
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('the Home Screen notice', () => {
  it('is wanted after the first own entry in a Safari tab on iOS', () => {
    start({ ios: true })
    expect(homeScreenNoticeWanted()).toBe(false)
    write('/api/transactions')
    expect(homeScreenNoticeWanted()).toBe(true)
  })

  it('is wanted before the first import, when the import page opens on an own profile', () => {
    const { setPage } = start({ ios: true })
    setPage('import')
    expect(homeScreenNoticeWanted()).toBe(true)
  })

  it('not on the import page of an example profile', () => {
    const { setPage } = start({ ios: true, own: false })
    setPage('import')
    expect(homeScreenNoticeWanted()).toBe(false)
  })

  it('not with the example data alone', () => {
    start({ ios: true, own: false })
    write('/api/transactions')
    expect(homeScreenNoticeWanted()).toBe(false)
  })

  it('not anywhere but a Safari tab on iOS (the Home Screen app, Chrome, a computer)', () => {
    start({ ios: false })
    write('/api/transactions')
    expect(homeScreenNoticeWanted()).toBe(false)
  })

  it('not on a page load alone, even with own data', () => {
    markOwnData()
    start({ ios: true })
    expect(homeScreenNoticeWanted()).toBe(false)
  })

  it('gone for good once closed', () => {
    const { setPage } = start({ ios: true })
    write('/api/transactions')
    closeHomeScreenNotice()
    expect(homeScreenNoticeWanted()).toBe(false)
    expect(localStorage.getItem(HOME_SCREEN_NOTICE_KEY)).not.toBeNull()
    write('/api/transactions')
    setPage('import')
    expect(homeScreenNoticeWanted()).toBe(false)
  })

  it('stays closed on the next visit', () => {
    closeHomeScreenNotice()
    resetHomeScreenNoticeForTest({ keepStorage: true })
    start({ ios: true })
    write('/api/transactions')
    expect(homeScreenNoticeWanted()).toBe(false)
  })

  it('stops listening when the app goes', () => {
    const watched = start({ ios: true })
    watched.stop()
    running = null
    write('/api/transactions')
    expect(homeScreenNoticeWanted()).toBe(false)
    expect(watched.ask).not.toHaveBeenCalled()
  })
})
