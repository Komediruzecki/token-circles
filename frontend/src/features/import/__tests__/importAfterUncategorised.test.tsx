/** The card after an import (ImportAfter.tsx) counts the rows that came in without a category. */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { ImportAfter } from '../ImportAfter'

let dispose: (() => void) | null = null

afterEach(() => {
  dispose?.()
  dispose = null
  document.body.innerHTML = ''
})

function show(withoutCategory?: number): HTMLElement | null {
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
          importId: 'import-open-rows',
          leftOut: 0,
          withoutCategory,
        }}
        touched={[]}
        onScan={() => {}}
        onDismiss={() => {}}
      />
    ),
    host
  )
  return host.querySelector('[data-test-id="import-after-uncategorised"]')
}

describe('the import summary on rows without a category', () => {
  it('says how many, and links to them', () => {
    const row = show(2)!
    expect(row.textContent).toContain('2 rows came in without one.')
    expect(row.querySelector('a')!.getAttribute('href')).toBe('#transactions?uncategorised=1')
  })

  it('says one row as one, and nothing at none', () => {
    expect(show(1)!.textContent).toContain('1 row came in without one.')
    expect(show(0)).toBeNull()
    expect(show()).toBeNull()
  })
})
