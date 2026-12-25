/**
 * One holding's sheet: its figures are lines to read, never fields, and each is said once. Edit is handed
 * to the page, which opens its form instead (holdingForm.test.tsx). Delete is in the menu beside the cross
 * and asks first. Invented holdings.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as ProfileAccessModule from '../../../core/profileAccess'

const readOnly = vi.hoisted(() => ({ value: false }))
vi.mock('../../../core/profileAccess', async (importOriginal) => {
  const actual = await importOriginal<typeof ProfileAccessModule>()
  return { ...actual, activeIsReadOnly: () => readOnly.value }
})

import ConfirmDialog from '../../../components/ConfirmDialog'
import { confirmRequests, resolveConfirm } from '../../../core/confirmStore'
import HoldingDetailDrawer from '../HoldingDetailDrawer'
import { enrichHoldings } from '../portfolioModel'
import type { PortfolioHolding } from '../../../types/models'
import type { LiveQuote } from '../portfolioModel'

const HELD: PortfolioHolding = {
  id: 7,
  profile_id: 1,
  ticker: 'EXMPL',
  shares: 12.5,
  purchase_price: 80,
  purchase_date: '2026-02-10',
  notes: '',
  created_at: '2026-02-10T09:00:00Z',
} as PortfolioHolding

let dispose: (() => void) | undefined
let host: HTMLDivElement
const onClose = vi.fn()
const onEdit = vi.fn()
const onDelete = vi.fn()

const byId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((done) => setTimeout(done, 0))
}
const text = (part: Element | null) => part?.textContent?.replaceAll('\u00a0', ' ').trim()
/** Each line of the sheet: its name, and what it says. */
const lines = () =>
  [...byId('holding-drawer-facts')!.children].map((line) => [
    text(line.querySelector('dt')),
    text(line.querySelector('dd')),
  ])

function draw(over: Partial<PortfolioHolding> = {}, quote?: LiveQuote) {
  const other = { ...HELD, id: 8, ticker: 'OTHER', shares: 30, purchase_price: 100 }
  const [holding] = enrichHoldings([{ ...HELD, ...over }, other], quote ? { EXMPL: quote } : {})
  dispose = render(
    () => (
      <>
        <HoldingDetailDrawer
          holding={holding!}
          onClose={onClose}
          onEdit={onEdit}
          onDelete={onDelete}
        />
        <ConfirmDialog />
      </>
    ),
    host
  )
  return holding!
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('localCurrency', 'EUR')
  readOnly.value = false
  host = document.createElement('div')
  document.body.append(host)
  for (const mock of [onClose, onEdit, onDelete]) mock.mockReset()
  onDelete.mockResolvedValue(undefined)
})
afterEach(() => {
  for (const request of confirmRequests()) resolveConfirm(request.id, false)
  dispose?.()
  dispose = undefined
  host.remove()
})

describe('what it says', () => {
  it('has a line for each figure, and no field', () => {
    draw({}, { price: 100, currency: 'EUR', name: 'Example Fund' })
    expect(text(byId('holding-drawer-value'))).toBe('€1,250.00')
    expect(text(byId('holding-drawer-return'))).toBe('+€250.00+25.00% unrealized')
    expect(lines()).toEqual([
      ['Shares', '12.5'],
      ['Live price', '€100.00'],
      ['Average cost', '€80.00'],
      ['Cost basis', '€1,000.00'],
      ['Purchase date', '10 Feb 2026'],
    ])
    expect(host.querySelector('form, input, select, textarea')).toBeNull()
  })

  it('names its ticker under its name, and once when it has no other name', () => {
    draw({}, { price: 100, currency: 'EUR', name: 'Example Fund' })
    expect(text(host.querySelector('h2'))).toBe('Example Fund')
    expect(text(byId('holding-drawer-meta'))).toBe('EXMPL · Equities · 29.4% of portfolio')
    dispose?.()

    draw()
    expect(text(host.querySelector('h2'))).toBe('EXMPL')
    expect(text(byId('holding-drawer-meta'))).toBe('Equities · 25.0% of portfolio')
  })

  it('has its note as a line, unless that is what it is called', () => {
    draw({ notes: 'For the house' }, { price: 100, currency: 'EUR', name: 'Example Fund' })
    expect(lines().at(-1)).toEqual(['Notes', 'For the house'])
    dispose?.()

    draw({ notes: 'For the house' })
    expect(text(host.querySelector('h2'))).toBe('For the house')
    expect(lines().map(([name]) => name)).not.toContain('Notes')
  })

  it.each([
    ['a gain', 100, 'toneIncome'],
    ['a loss', 60, 'toneExpense'],
    ['neither', 80, null],
  ])('colors what it made: %s', (_name, price, tone) => {
    draw({}, { price, currency: 'EUR' })
    const colors = [...byId('holding-drawer-return')!.classList].filter((c) => c.includes('tone'))
    expect(colors).toEqual(tone ? [expect.stringContaining(tone)] : [])
  })
})

describe('what it does', () => {
  it('hands Edit to the page', () => {
    const holding = draw()
    byId('holding-edit-btn')!.click()
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(holding)
  })

  it('keeps Delete in the menu beside the cross, and asks first', async () => {
    const holding = draw()
    expect(byId('holding-delete-btn')).toBeNull()
    const dots = byId('holding-drawer-more')!
    expect(dots.getAttribute('aria-label')).toBe('More actions for EXMPL')
    dots.click()
    expect(text(byId('holding-drawer-more-list'))).toBe('Delete')
    byId('holding-delete-btn')!.click()
    await settle()

    const asks = document.querySelector('[role="alertdialog"]')!
    expect(text(asks)).toContain('Delete EXMPL?')
    expect(text(asks)).toContain('Remove EXMPL from your portfolio? This cannot be undone.')
    expect(onDelete).not.toHaveBeenCalled()

    resolveConfirm(confirmRequests()[0]!.id, true)
    await settle()
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(holding)
  })

  it('deletes nothing when the answer is Cancel', async () => {
    draw()
    byId('holding-drawer-more')!.click()
    byId('holding-delete-btn')!.click()
    await settle()
    resolveConfirm(confirmRequests()[0]!.id, false)
    await settle()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('has neither where the profile is only to look at', () => {
    readOnly.value = true
    draw()
    expect(byId('holding-edit-btn')).toBeNull()
    expect(byId('holding-drawer-more')).toBeNull()
    byId('holding-drawer-close')!.click()
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
