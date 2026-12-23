/**
 * Which pages are open, and for whom (core/openPages.ts).
 *
 * Pages stay mounted once visited. Over a switch of profile they kept the last profile's rows under
 * the new name until their own reads were in, and for good when one failed (sweep of 23 Dec 2026:
 * 70 of the Dashboard's 76 lines, all 35 of Portfolio's). Now a page is open for one profile and its
 * household, and goes with them.
 */
import { batch, createEffect, For, onCleanup, onMount, Show } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { pages as allPages } from '../../router'
import { openProfile, profileReadScope, setProfileSelection } from '../apiProfileScope'
import { bumpProfileVersion, setCurrentProfile, setPage, useAppState } from '../appStore'
import { createOpenPages } from '../openPages'
import { isPageReady, isPageVisited, markPageReady, markPageVisited } from '../pageReadiness'
import type { PageName } from '../../types/models'

const NAMES = ['dashboard', 'transactions', 'retirement', 'import', 'settings', 'compound'] as const

/** What happened, in order: a page made, gone, or reading for the profiles named. */
let log: string[] = []
let dispose: (() => void) | undefined
let host: HTMLElement

function Page(props: { name: string }) {
  const state = useAppState()
  onMount(() => log.push(`${props.name} made`))
  onCleanup(() => log.push(`${props.name} gone`))
  createEffect(() => {
    void state.profileVersion.toString()
    log.push(`${props.name} reads ${profileReadScope()}`)
  })
  return <p data-page={props.name}>{props.name}</p>
}

function Host() {
  const openFor = createOpenPages()
  return (
    <For each={NAMES}>
      {(name) => (
        <Show when={openFor(name)} keyed>
          <Page name={name} />
        </Show>
      )}
    </For>
  )
}

const shown = () =>
  Array.from(host.querySelectorAll<HTMLElement>('[data-page]')).map((el) => el.dataset.page)
const visit = (...names: PageName[]) => {
  for (const name of names) setPage(name)
}
const profile = (id: number) => ({ id, name: `Profile ${id}`, created_at: '2026-01-01T00:00:00Z' })
/** What picking `id` in the profile menu does (App.tsx applyProfileSelection). */
const pick = (id: number, household: number[] = [id]) => {
  batch(() => {
    openProfile(id, household)
    setCurrentProfile(profile(id))
    bumpProfileVersion()
  })
}
const scope = (id: number, household: number[] = [id]) =>
  JSON.stringify({ 'X-Profile-Id': String(id), 'X-Profile-Ids': JSON.stringify(household) })

beforeEach(() => {
  setPage('dashboard')
  openProfile(1, [1])
  setCurrentProfile(profile(1))
  host = document.createElement('div')
  document.body.append(host)
  dispose = render(() => <Host />, host)
  log = []
})
afterEach(() => {
  dispose?.()
  host.remove()
  setPage('dashboard')
  setCurrentProfile(null)
})

describe('the pages open', () => {
  it('stay open once visited', () => {
    visit('transactions', 'settings', 'dashboard')
    expect(shown()).toEqual(['dashboard', 'transactions', 'settings'])
    expect(log.filter((line) => line.endsWith('gone'))).toEqual([])
  })

  it('are made anew for another profile: the one on screen at once, the rest when next visited', () => {
    visit('transactions', 'dashboard')
    log = []
    pick(2)

    // Gone before the new one is made, and neither page starts to read for the last profile.
    expect(log).toEqual([
      'dashboard gone',
      'transactions gone',
      'dashboard made',
      `dashboard reads ${scope(2)}`,
    ])
    expect(shown()).toEqual(['dashboard'])

    log = []
    visit('transactions')
    expect(log).toEqual(['transactions made', `transactions reads ${scope(2)}`])
  })

  it('are made anew when another household is ticked around the same profile', () => {
    log = []
    setProfileSelection([1, 2])
    bumpProfileVersion()
    expect(log).toEqual(['dashboard gone', 'dashboard made', `dashboard reads ${scope(1, [1, 2])}`])
  })

  it('stay as they are when a quick entry moves profileVersion', () => {
    visit('transactions')
    log = []
    bumpProfileVersion()
    expect(log).toEqual([`dashboard reads ${scope(1)}`, `transactions reads ${scope(1)}`])
  })

  it('keep a plan being typed and a statement being checked through a tick, not through a switch', () => {
    visit('retirement', 'import')
    log = []
    setProfileSelection([1, 2])
    bumpProfileVersion()
    expect(shown()).toEqual(['retirement', 'import'])
    expect(log.filter((line) => / (made|gone)$/.test(line))).toEqual(['dashboard gone'])

    log = []
    pick(2)
    expect(log.filter((line) => / (made|gone)$/.test(line))).toEqual([
      'retirement gone',
      'import gone',
      'import made',
    ])
  })

  it('leave Settings and Compound growth where they are', () => {
    visit('compound', 'settings')
    log = []
    pick(2)
    expect(log.filter((line) => / (made|gone)$/.test(line))).toEqual(['dashboard gone'])
    expect(shown()).toEqual(['settings', 'compound'])
  })

  it('open as new after a switch: a first visit waits for its data', () => {
    visit('transactions', 'dashboard')
    for (const name of ['transactions', 'settings']) {
      markPageVisited(name)
      markPageReady(name)
    }
    pick(2)
    expect([isPageVisited('transactions'), isPageReady('transactions')]).toEqual([false, false])
    expect([isPageVisited('settings'), isPageReady('settings')]).toEqual([true, true])
  })
})

describe('the pages a switch leaves alone', () => {
  // A page added to the app is made anew over a switch unless it is named here, with a reason in
  // core/openPages.ts: it holds something typed that is kept nowhere else.
  it('are the ones named, and every one of them exists', () => {
    const left = Object.keys(allPages).filter((name) => {
      setPage(name as PageName)
      const openFor = createdFor(name)
      return openFor.before === openFor.after
    })
    expect(left.sort()).toEqual(['compound', 'notFound', 'settings'])
  })
})

/** What `name` is open for before and after a switch, in a host of its own. */
function createdFor(name: string): { before: string | undefined; after: string | undefined } {
  let openFor: ((name: string) => string | undefined) | undefined
  const el = document.createElement('div')
  const stop = render(() => {
    openFor = createOpenPages()
    return null
  }, el)
  const before = openFor?.(name)
  pick(2)
  const after = openFor?.(name)
  pick(1)
  stop()
  return { before, after }
}
