/**
 * Category and tag colours are stored WITH their `#`, and four places once added a second one.
 *
 * Every write path keeps the hash: the column defaults are `'#6b7280'`
 * (`worker/migrations/0001_init.sql`), the seeded categories are `'#22C55E'`, `'#F97316'` and so
 * on (`worker/src/profileData.ts`), the local handler writes `'#6e9bff'`, and the pickers are
 * `<input type="color">`, which can only produce `#rrggbb`. Nothing anywhere strips it.
 *
 * So `` `#${tag.color}` `` built `##6e9bff`. The CSS parser rejects it and the assignment is
 * dropped silently, leaving the element with no background at all. That is invisible in a diff and
 * nearly invisible on screen too: a tag on a transaction row lost its colour.
 *
 * A stored colour is drawn as its hue (core/categoryColour.ts), and one that is no colour as the plain
 * tone, so a second `#` would now show as a tag that has lost its own.
 *
 * This assertion reads the colour back off the DOM of the page that ships (TransactionsRedesign,
 * whose rows show each tag with a coloured dot), because that is the layer the bug lives in: the
 * markup is right, the value is right, and only the browser's rejection of `##` shows it. The other
 * sites are covered by the source scan in src/__tests__/storedColourHash.test.ts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { PLAIN_COLOUR, tagColour } from '../../core/categoryColour'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { asOldServer } from '../../features/__tests__/transactionPages'
import TransactionsRedesign from '../../features/transactionsRedesign/TransactionsRedesign'
import type { Transaction } from '../../types/models'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  setProfiles([{ id: 1, name: 'Sample Personal', created_at: '2026-01-01' }] as never)
  setCurrentProfile({ id: 1, name: 'Sample Personal', created_at: '2026-01-01' } as never)
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
  setPage('transactions')
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  vi.spyOn(api, 'getCategories').mockResolvedValue([])
  asOldServer()
  vi.spyOn(api, 'getAccounts').mockResolvedValue([])
  vi.spyOn(api, 'getTags').mockResolvedValue([])
  vi.spyOn(api, 'getRecurring').mockResolvedValue([])
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  setCurrentProfile(null)
  setProfiles([])
})

function taggedRow(color: string): Transaction {
  return {
    id: 1,
    profile_id: 1,
    description: 'Sample row',
    type: 'expense',
    amount: 10,
    amount_local: 10,
    currency: 'EUR',
    exchange_rate: 1,
    date: '2026-01-01',
    account_id: null,
    transfer_account_id: null,
    category_id: null,
    category_name: null,
    category_color: null,
    reconciled: false,
    tags: [{ id: 7, name: 'Company', color }],
  } as unknown as Transaction
}

async function mountList(color: string) {
  vi.spyOn(api, 'getTransactions').mockResolvedValue([taggedRow(color)])
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <TransactionsRedesign />, host)
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="transactions-row"]')).not.toBeNull()
  })
}

/** The tag's coloured dot on the row, beside the tag's name. */
function tagDot(): HTMLElement {
  const cell = host.querySelector('[data-test-id="transactions-cell-description"]')!
  const found = Array.from(cell.querySelectorAll<HTMLElement>('span[aria-hidden="true"]')).find(
    (el) => el.parentElement?.textContent?.trim() === 'Company'
  )
  expect(found, 'the tag on the row should render with its dot').toBeTruthy()
  return found!
}

const painted = (el: HTMLElement) => el.style.background || el.style.backgroundColor

describe('a stored colour reaches the DOM in its own hue', () => {
  it('paints the tag on a transaction row', async () => {
    await mountList('#6e9bff')
    // Not "some colour": the hue of the one the tag was given. `##6e9bff` leaves the background unset.
    //
    // Asserting the attribute does not contain `##` would be worthless here: an invalid
    // declaration is dropped outright, so the attribute is empty either way and the check passes
    // with the bug present. The colour has to be read back.
    expect(painted(tagDot())).not.toBe('')
    expect(painted(tagDot())).toBe(tagColour('#6e9bff'))
    expect(painted(tagDot())).not.toBe(PLAIN_COLOUR)
  })

  it('keeps working for a colour written in upper case', async () => {
    // The seeded categories are upper case (`#F97316`), so the parser has to accept those too.
    await mountList('#F97316')
    expect(painted(tagDot())).toBe(tagColour('#f97316'))
    expect(painted(tagDot())).not.toBe(PLAIN_COLOUR)
  })

  it('still paints a tag that has no colour at all', async () => {
    // The column is nullable, and an unpainted dot is the same invisible tag the double hash
    // produced. It takes the plain tone.
    await mountList(null as unknown as string)
    expect(painted(tagDot())).toBe(PLAIN_COLOUR)
  })
})
