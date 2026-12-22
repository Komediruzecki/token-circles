/** The card after a Sync (ImportAfter.tsx) names the rows that look like a transaction already here. */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { ImportAfter } from '../ImportAfter'

let dispose: (() => void) | null = null

afterEach(() => {
  dispose?.()
  dispose = null
  document.body.innerHTML = ''
})

function show(lookAlike?: string): HTMLElement | null {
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
          importId: 'import-look-alikes',
          leftOut: 0,
          lookAlike,
        }}
        touched={[]}
        onScan={() => {}}
        onDismiss={() => {}}
      />
    ),
    host
  )
  return host.querySelector('[data-test-id="import-after-look-alike"]')
}

describe('the card after a Sync, on rows that look like a transaction already here', () => {
  it('says what the import said about them', () => {
    const row = show('1 row looks like a transaction you already had (Bread).')!
    expect(row.querySelector('h3')!.textContent).toBe('Possible duplicates')
    expect(row.textContent).toContain('1 row looks like a transaction you already had (Bread).')
  })

  it('has no row without any', () => {
    expect(show('')).toBeNull()
    expect(show()).toBeNull()
  })
})
