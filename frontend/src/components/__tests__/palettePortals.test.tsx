/**
 * What a page opens at the end of the document wears the page's palette: a tip and a menu the one
 * their button sits in, the app's own dialogs and the phone's strip the one of the page on screen.
 * Out there they have left the page's root, so without it they were drawn in the theme's colours.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setPage } from '../../core/appStore'
import { showConfirm } from '../../core/confirmStore'
import { usePagePalette } from '../../core/palette'
import ConfirmDialog from '../ConfirmDialog'
import InfoTip from '../InfoTip'
import MultiSelectDropdown from '../MultiSelectDropdown'
import { RailStrip } from '../OrbitRail/RailDrawer'
import OverflowMenu from '../OverflowMenu'
import type { JSX } from 'solid-js'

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

const byId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

describe('what opens over a page that wears a palette', () => {
  beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'))
  })
  afterEach(() => {
    dispose()
    host.remove()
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

  it("a dialog of the app's and the phone's strip wear the palette of the page on screen", () => {
    const Page = () => <div data-palette={usePagePalette('progress')} />
    dispose = render(
      () => (
        <>
          <RailStrip name={() => 'Progress'} page={() => 'progress'} />
          <Page />
          <ConfirmDialog />
        </>
      ),
      host
    )
    void showConfirm('It goes for good.')
    const dialog = host.querySelector('[role="alertdialog"], [role="dialog"]')!
    const strip = host.querySelector('[data-rail-strip]')!
    expect(dialog.closest('[data-palette]')).toBeNull()
    expect(strip.closest('[data-palette]')).toBeNull()
    setPage('progress')
    expect(dialog.closest('[data-palette="patina"]')).not.toBeNull()
    expect(strip.closest('[data-palette="patina"]')).not.toBeNull()
  })
})
