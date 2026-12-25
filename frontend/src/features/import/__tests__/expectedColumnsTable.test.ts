/**
 * The "Expected columns" table is the import's contract. It once listed Date and Description as
 * required when only Amount hard-fails a row: a blank description imports outright, a contract
 * the worker pins in `import-blank-description.test.ts` because a stricter local rule once
 * silently dropped 291 rows, and a blank date imports as today, with a warning.
 *
 * Date is marked required again, by decision (4 Nov 2026), because Map columns stars it: a sheet
 * without dates would put every row on today. Its row still says what a blank date cell does.
 * Description is optional in both places: Map columns starred it although a blank one imports.
 *
 * This reads the table as it is drawn and holds it to that, and keeps its column list in step with
 * the downloadable template so the two cannot drift apart.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- fixed repo paths only */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render } from 'solid-js/web'
import { describe, expect, it } from 'vitest'
import { ExpectedColumns } from '../ExpectedColumns'

const SRC = resolve(__dirname, '..')

/** [column, required, sample] of each row, as the table shows them. */
function tableClaims(): Array<[string, string, string]> {
  const host = document.createElement('div')
  const dispose = render(ExpectedColumns, host)
  const rows = [...host.querySelectorAll('tbody tr')].map(
    (row) => [...row.children].map((cell) => cell.textContent) as [string, string, string]
  )
  dispose()
  return rows
}
const sampleOf = (column: string) => tableClaims().find(([name]) => name === column)?.[2]

describe('the Expected columns table', () => {
  it('marks Date and Amount as required, and nothing else', () => {
    const required = tableClaims()
      .filter(([, req]) => req === 'Yes')
      .map(([col]) => col)
    // Amount is the one field whose absence skips the row. Date is the column Map columns stars
    // with it; a blank Description imports, and everything else has a default or is optional.
    expect(required).toEqual(['Date', 'Amount'])
  })

  it('requires exactly the columns Map columns stars', async () => {
    const { FIELD_NAMES } = await import('../../../../../shared/importMapping')
    const { IMPORT_FIELDS } = await import('../../../../../shared/importMapping.messages')
    const starred = FIELD_NAMES.filter((f) => f.required).map((f) => IMPORT_FIELDS[f.key])
    const required = tableClaims()
      .filter(([, req]) => req === 'Yes')
      .map(([col]) => col)
    // Both ways: a starred Description told people to map a column whose blanks import.
    expect(starred).toEqual(required)
  })

  it("says what a blank date cell does, in Date's row", () => {
    expect(sampleOf('Date')).toContain('a blank cell imports as today, and the row is flagged')
  })

  it('lists exactly the columns the downloadable template has', () => {
    const template = readFileSync(resolve(SRC, 'sampleTemplate.ts'), 'utf8')
    const headerBlock = template.slice(
      template.indexOf('TEMPLATE_HEADER'),
      template.indexOf(']', template.indexOf('TEMPLATE_HEADER'))
    )
    const templateCols = [...headerBlock.matchAll(/'([^']+)'/g)].map((m) => m[1]!)
    const tableCols = tableClaims().map(([col]) => col)
    expect(new Set(tableCols)).toEqual(new Set(templateCols))
  })

  it('names a default or consequence for every optional column with one', () => {
    const claims = new Map(tableClaims().map(([col, req]) => [col, req] as const))
    // The columns whose behaviour-when-missing is non-obvious must say it in parentheses.
    for (const col of ['Currency', 'Type', 'Amount Local']) {
      expect(claims.get(col), `${col} should be listed`).toBe('No')
      expect(sampleOf(col), `${col} row should explain its default in parentheses`).toMatch(
        /\([^)]+\)/
      )
    }
  })
})
