/**
 * The import summary's "Not named yet" (ImportAfter.tsx): loan rows the import brought in with no
 * name beside them. Its link opens People with the "Not named yet" row open on those rows, where
 * each can be assigned to a person; the page of their own it used to open is gone.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { takePersonFromAddress } from '../../people/peopleRoute'
import { ImportAfter } from '../ImportAfter'

let dispose: (() => void) | null = null

afterEach(() => {
  dispose?.()
  dispose = null
  document.body.innerHTML = ''
  history.replaceState(null, '', '#')
})

function show(unnamedLoanRows: number): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(
    () => (
      <ImportAfter
        after={{
          text: 'Imported 3 transactions',
          imported: 3,
          scan: false,
          sheet: null,
          importId: 'import-borrowed-rows',
          leftOut: 0,
          unnamedLoanRows,
          unnamedLoanMessage: `${unnamedLoanRows} loan rows have no name yet. Name them in Who owes whom.`,
        }}
        touched={[]}
        onScan={() => {}}
        onDismiss={() => {}}
      />
    ),
    host
  )
  return host
}

describe('the import summary on loan rows without a person', () => {
  it('links to People with "Not named yet" open', () => {
    const host = show(2)
    const link = host.querySelector<HTMLAnchorElement>(
      '[data-test-id="import-after-open-unnamed"]'
    )!
    expect(link.getAttribute('href')).toBe('#people?person=unnamed')
    expect(link.textContent?.trim()).toBe('Open Who owes whom')

    // Following it lands on People, and People reads which row to open.
    history.replaceState(null, '', link.getAttribute('href')!)
    expect(takePersonFromAddress()).toBe('unnamed')
    expect(window.location.hash).toBe('#people')
  })

  it('says nothing about them when every row has a person', () => {
    const host = show(0)
    expect(host.querySelector('[data-test-id="import-after-unnamed-loans"]')).toBeNull()
  })
})
