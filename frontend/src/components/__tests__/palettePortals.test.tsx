/**
 * What a page opens at the end of the document wears the page's palette: a tip and a menu the one
 * their button sits in, the app's own dialogs and the phone's strip the one of the page on screen.
 * Out there they have left the page's root, so without it they were drawn in the theme's colours.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import { setCurrentProfile, setPage } from '../../core/appStore'
import { showConfirm } from '../../core/confirmStore'
import { registerPageAdds } from '../../core/pageAddsRegistry'
import { usePagePalette } from '../../core/palette'
import ConfirmDialog from '../ConfirmDialog'
import { GuidedOrbit } from '../GuidedOrbit'
import InfoTip from '../InfoTip'
import MultiSelectDropdown from '../MultiSelectDropdown'
import { OrbitAdd } from '../OrbitAdd/OrbitAdd'
import { RailStrip } from '../OrbitRail/RailDrawer'
import OverflowMenu from '../OverflowMenu'
import ToastContainer from '../ToastContainer'
import { ViewOnlyBanner } from '../WriteGate'
import type { JSX } from 'solid-js'
import type { QuickEntryList } from '../../core/quickEntryLists'
import type { Profile } from '../../types/models'

let host: HTMLElement
let dispose: () => void = () => {}

const openers: [string, () => JSX.Element, string][] = [
  ['an (i)', () => <InfoTip text="What counts" testId="opener" />, 'opener-panel'],
  [
    'a menu',
    () => (
      <OverflowMenu
        label="More"
        testId="opener"
        menuTestId="menu"
        items={[{ label: 'First', testId: 'first', onSelect: () => {} }]}
      />
    ),
    'menu',
  ],
  [
    'a list to pick from',
    () => (
      <MultiSelectDropdown
        testId="opener"
        ariaLabel="Accounts"
        allLabel="All accounts"
        options={[{ id: 1, label: 'Current' }]}
        selectedIds={[]}
        onChange={() => {}}
      />
    ),
    'opener-popover',
  ],
]

const list = <T,>(): QuickEntryList<T> => ({
  items: () => [],
  status: () => 'ready',
  profileId: () => 1,
  isCurrent: () => true,
  reload: () => {},
})

const byId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

describe('what opens over a page that wears a palette', () => {
  beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'))
  })
  afterEach(() => {
    dispose()
    host.remove()
    setCurrentProfile(null)
    setPage('dashboard')
  })

  it.each(openers)('%s wears the palette its button sits in', (_, opener, opened) => {
    dispose = render(() => <div data-palette="patina">{opener()}</div>, host)
    byId('opener')!.click()
    expect(host.contains(byId(opened))).toBe(false)
    expect(byId(opened)!.closest('[data-palette="patina"]')).not.toBeNull()
  })

  it.each(openers)('%s on any other page wears none', (_, opener, opened) => {
    dispose = render(opener, host)
    byId('opener')!.click()
    expect(byId(opened)!.closest('[data-palette]')).toBeNull()
  })

  it('what the app draws round a page wears the palette of the page on screen', () => {
    const Page = () => <div data-palette={usePagePalette('progress')} />
    onTestFinished(registerPageAdds('accounts', { account: () => {} }))
    setCurrentProfile({
      id: 2,
      name: 'Shared',
      created_at: '2026-01-01T00:00:00.000Z',
      is_owner: false,
      visibility: 'household_view',
    } satisfies Profile)
    dispose = render(
      () => (
        <>
          <RailStrip name={() => 'Progress'} page={() => 'progress'} />
          <ViewOnlyBanner />
          <Page />
          <OrbitAdd page={() => 'accounts'} onAddTransaction={() => {}} />
          <GuidedOrbit
            isOpen={() => true}
            onClose={() => {}}
            categories={list()}
            accounts={list()}
            onSave={() => {}}
          />
          <ConfirmDialog />
          <ToastContainer />
        </>
      ),
      host
    )
    void showConfirm('It goes for good.')
    const around = {
      'the confirm dialog': '[role="alertdialog"]',
      "the phone's strip": '[data-rail-strip]',
      'the view-only notice': '[data-test-id="view-only-banner"]',
      'the add button': '[data-test-id="orbit-add-btn"]',
      'its fan': '[data-test-id="orbit-add-fan"]',
      'the add form': '[role="dialog"][aria-label="Add transaction"]',
      'the toasts': '[data-toast-container]',
    }
    const worn = () =>
      Object.entries(around).map(([what, selector]) => {
        const element = host.querySelector(selector)
        expect(element, what).not.toBeNull()
        return [what, element!.closest('[data-palette]')?.getAttribute('data-palette')]
      })
    expect(worn()).toEqual(Object.keys(around).map((what) => [what, undefined]))
    setPage('progress')
    expect(worn()).toEqual(Object.keys(around).map((what) => [what, 'patina']))
  })
})
