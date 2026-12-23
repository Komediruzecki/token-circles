/** The card after an import (ImportAfter.tsx) names the transactions a changed sheet row left alone. */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { ImportAfter } from '../ImportAfter'
import { keptEditsAfterImport } from '../importFlow'

let dispose: (() => void) | null = null

afterEach(() => {
  dispose?.()
  dispose = null
  document.body.innerHTML = ''
})

function show(keptEdits?: string[]): HTMLElement | null {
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
          importId: 'import-kept-edits',
          leftOut: 0,
          keptEdits,
        }}
        touched={[]}
        onScan={() => {}}
        onDismiss={() => {}}
      />
    ),
    host
  )
  return host.querySelector('[data-test-id="import-after-kept-edits"]')
}

describe('the card after an import, on rows changed in the sheet and not here', () => {
  const issue = (kind: string, message: string) => ({ kind, group: 'notes', rows: [1], message })
  const checked = '1 row changed in your sheet (Cinema) on days a balance check covers.'
  const kept = '1 row changed in your sheet (Bakery), and its transaction here changed too.'

  it('says each, and not the ones that were taken', () => {
    const messages = keptEditsAfterImport([
      issue('row_edited', '1 row changed in your sheet since it was imported (Rent).'),
      issue('edit_checked', checked),
      issue('edit_kept', kept),
    ])
    const row = show(messages)!
    expect(row.querySelector('h3')!.textContent).toBe('Changed in your sheet, not here')
    expect([...row.querySelectorAll('p')].map((line) => line.textContent)).toEqual([checked, kept])
  })

  it('has no row without any', () => {
    expect(show(keptEditsAfterImport(undefined))).toBeNull()
    expect(show()).toBeNull()
  })
})
