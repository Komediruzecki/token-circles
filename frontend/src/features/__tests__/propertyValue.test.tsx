/**
 * Update value (PropertyValue.tsx), through the real local-first router: what a home or a car is worth
 * now, its values newest first with what each moved by, and one filled button that adds one. A value's
 * Edit and Delete are in its three dots, and a form is open one at a time.
 * Invented names, days and amounts only.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '../../../../shared/calendarMonths'
import { give, saidOf, valueOf } from '../../components/lineForm/testing'
import { apiGet, apiPost } from '../../core/api'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB } from '../../core/storage/idb'
import { localToday } from '../../utils/period'
import { PropertyValueDialog } from '../PropertyValue'
import type { AnchorReport } from '../../../../shared/balanceAnchors'
import type { showConfirm as ShowConfirm } from '../../core/confirmStore'

const confirmSpy = vi.fn<typeof ShowConfirm>(() => Promise.resolve(true))
vi.mock('../../core/confirmStore', async (importOriginal) => ({
  ...(await importOriginal<{ showConfirm: typeof ShowConfirm }>()),
  showConfirm: (...args: Parameters<typeof ShowConfirm>) => confirmSpy(...args),
}))

let host: HTMLElement
let dispose: (() => void) | null = null
let flat = 0
const onClose = vi.fn()

const all = (testId: string) => [
  ...host.querySelectorAll<HTMLElement>(`[data-test-id="${testId}"]`),
]
const find = (testId: string) => host.querySelector<HTMLElement>(`[data-test-id="${testId}"]`)
const shown = (testId: string) =>
  vi.waitFor(() => {
    expect(find(testId)).not.toBeNull()
  })
/** Pressed as a person does it: with focus on it. */
const press = (button: HTMLElement) => {
  button.focus()
  button.click()
}
const fill = (testId: string, value: string) => {
  give(find(testId)!, value)
}
/** What a question holds: the amount as it was typed, the day as YYYY-MM-DD. */
const held = (testId: string) => valueOf(find(testId)!)
/** What a marked field says under itself, or '' while it isn't marked. */
const saidUnder = (testId: string) =>
  find(testId)!.getAttribute('aria-invalid') === 'true' ? saidOf(find(testId)!) : ''
const filled = () => [...host.querySelectorAll('.tc-primary')].map((button) => button.textContent)
const lines = () => all('property-value-line').map((line) => line.textContent)
const report = () => apiGet<AnchorReport>(`/api/accounts/${flat}/anchors`)
/** The values as they are stored, oldest first: "2026-03-01 245000". */
const stored = async () =>
  (await report()).anchors.map((value) => `${value.as_of_date} ${value.balance}`)
/** Opens the three dots of the value at `at` (the newest is 0), and answers one of its items. */
const more = async (at: number, item: 'edit' | 'delete') => {
  const button = find(`property-value-${item}`)
  if (!button) press(all('property-value-more')[at])
  await shown(`property-value-${item}`)
  return find(`property-value-${item}`) as HTMLButtonElement
}

beforeAll(async () => {
  await import('../../core/storage/localApiRouter')
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  flat = (
    await apiPost<{ id: number }>('/api/accounts', {
      name: 'Sample Flat',
      type: 'property',
      currency: 'EUR',
      starting_balance: 200000,
      starting_date: '2025-06-30',
    })
  ).id
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = null
  host.remove()
  onClose.mockClear()
  confirmSpy.mockClear()
  confirmSpy.mockImplementation(() => Promise.resolve(true))
})

async function open(values: Array<[day: string, worth: number]> = []): Promise<void> {
  for (const [as_of_date, balance] of values)
    await apiPost(`/api/accounts/${flat}/anchors`, { as_of_date, balance })
  dispose = render(
    () => <PropertyValueDialog account={{ id: flat, name: 'Sample Flat' }} onClose={onClose} />,
    host
  )
  await shown('property-value-now')
}

describe('Update value', () => {
  it('has no title over nothing while there are no values', async () => {
    await open()
    expect(find('property-value-now')!.textContent).toMatch(/200,000\.00/)
    expect(host.querySelectorAll('h3')).toHaveLength(0)
    expect(host.querySelectorAll('ol')).toHaveLength(0)
    expect(filled()).toEqual(['Update value'])
  })

  it('lists its values newest first, each with what it moved by', async () => {
    await open([
      ['2026-03-01', 215000],
      ['2026-06-01', 209500.5],
      ['2026-09-01', 209500.5],
    ])
    expect([...host.querySelectorAll('h3')].map((title) => title.textContent)).toEqual(['Values'])
    expect(lines()).toEqual([
      expect.stringMatching(/^1 Sep 2026.?209,500\.50$/),
      expect.stringMatching(/^1 Jun 2026.?209,500\.50-.?5,499\.50$/),
      expect.stringMatching(/^1 Mar 2026.?215,000\.00\+.?15,000\.00$/),
      expect.stringMatching(/^30 Jun 2025.?200,000\.00$/),
    ])
    // The opening value is the account's own, changed with the account: it has no three dots.
    expect(all('property-value-more').map((dots) => dots.getAttribute('aria-label'))).toEqual([
      'More actions for 1 Sep 2026',
      'More actions for 1 Jun 2026',
      'More actions for 1 Mar 2026',
    ])
    expect(filled()).toEqual(['Update value'])
  })

  it('adds a value, and says what is missing under its field', async () => {
    await open()
    press(find('property-value-add')!)
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(find('property-value-worth'))
    })
    expect(filled()).toEqual(['Save'])
    expect(held('property-value-day')).toBe(localToday())

    fill('property-value-day', '')
    press(find('property-value-save')!)
    expect(saidUnder('property-value-worth')).toBe("Enter what it's worth, like 230000.")
    // What it is worth in comes first, for a reader who can't see the sign.
    const [first] = find('property-value-worth')!.getAttribute('aria-describedby')!.split(' ')
    expect(document.getElementById(first!)?.textContent).toBe('€')
    expect(saidUnder('property-value-day')).toBe('Enter the day of this value.')
    fill('property-value-worth', '-5')
    expect(saidUnder('property-value-worth')).toBe("Enter what it's worth, like 230000.")
    fill('property-value-day', addDays(localToday(), 1))
    expect(saidUnder('property-value-day')).toBe('Choose today or an earlier day.')
    // One that is none is no day, and one typed short is one that has been.
    fill('property-value-day', '31 feb')
    press(find('property-value-save')!)
    expect(saidUnder('property-value-day')).toBe('Enter the day of this value.')
    const [, month, day] = addDays(localToday(), 40).split('-')
    fill('property-value-day', `${day}/${month}`)
    expect(held('property-value-day') < localToday()).toBe(true)
    expect(await stored()).toEqual([])

    fill('property-value-worth', '230.000')
    fill('property-value-day', '2026-03-01')
    press(find('property-value-save')!)
    await vi.waitFor(() => {
      expect(lines()).toHaveLength(2)
    })
    expect(await stored()).toEqual(['2025-06-30 200000', '2026-03-01 230000'])
    expect(find('property-value-form')).toBeNull()
    expect(document.activeElement).toBe(find('property-value-add'))
  })

  it('changes a value from its three dots, in the same form', async () => {
    await open([['2026-03-01', 215000.25]])
    const before = (await report()).anchors[1].id
    press(await more(0, 'edit'))
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(find('property-value-worth'))
    })
    expect(held('property-value-worth')).toBe('215000.25')
    expect(held('property-value-day')).toBe('2026-03-01')
    fill('property-value-worth', '216000')
    fill('property-value-day', '2026-04-01')
    press(find('property-value-save')!)
    await vi.waitFor(() => {
      expect(lines()[0]).toMatch(/^1 Apr 2026.?216,000\.00\+.?16,000\.00$/)
    })
    expect(await stored()).toEqual(['2025-06-30 200000', '2026-04-01 216000'])
    expect((await report()).anchors[1].id).toBe(before)

    // The next new value starts empty, on today.
    press(find('property-value-add')!)
    expect(held('property-value-worth')).toBe('')
    expect(held('property-value-day')).toBe(localToday())
  })

  it('keeps the form and its words when the day has a value already', async () => {
    await open([
      ['2026-03-01', 215000],
      ['2026-06-01', 220000],
    ])
    press(await more(0, 'edit'))
    fill('property-value-day', '2026-03-01')
    press(find('property-value-save')!)
    await vi.waitFor(() => {
      expect(find('property-value-form')!.textContent).toContain(
        'This account already has a balance for that day.'
      )
    })
    expect(held('property-value-worth')).toBe('220000')
    expect(await stored()).toEqual(['2025-06-30 200000', '2026-03-01 215000', '2026-06-01 220000'])
  })

  it('asks before it deletes a value', async () => {
    await open([
      ['2026-03-01', 215000],
      ['2026-06-01', 220000],
    ])
    confirmSpy.mockImplementationOnce(() => Promise.resolve(false))
    press(await more(0, 'delete'))
    expect(confirmSpy).toHaveBeenLastCalledWith([], {
      title: 'Delete its worth on 1 Jun 2026?',
      confirmText: 'Delete',
      danger: true,
    })
    await Promise.resolve()
    expect(await stored()).toHaveLength(3)

    press(await more(0, 'delete'))
    await vi.waitFor(() => {
      expect(lines()).toHaveLength(2)
    })
    expect(await stored()).toEqual(['2025-06-30 200000', '2026-03-01 215000'])
  })

  it('leaves focus on the sheet when the last three dots go with their value', async () => {
    await open([['2026-03-01', 215000]])
    press(await more(0, 'delete'))
    await vi.waitFor(() => {
      expect(all('property-value-more')).toHaveLength(0)
    })
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(find('property-value-add'))
    })
  })

  it('keeps what is typed: no Edit or Delete while a form is open', async () => {
    await open([['2026-03-01', 215000]])
    press(find('property-value-add')!)
    fill('property-value-worth', '230000')
    for (const item of ['edit', 'delete'] as const) {
      const button = await more(0, item)
      expect(button.disabled || button.getAttribute('aria-disabled') === 'true').toBe(true)
      button.click()
    }
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(held('property-value-worth')).toBe('230000')
  })

  it('shuts the form alone with Cancel or Escape, and gives focus back', async () => {
    await open([['2026-03-01', 215000]])
    const cancel = () => {
      const button = find('property-value-save')!.parentElement!.querySelector('button')!
      expect(button.textContent).toBe('Cancel')
      press(button)
    }
    const escape = () => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      )
    }
    for (const leave of [cancel, escape]) {
      press(find('property-value-add')!)
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(find('property-value-worth'))
      })
      fill('property-value-worth', '1')
      leave()
      expect(find('property-value-form')).toBeNull()
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(find('property-value-add'))
      })
    }
    expect(onClose).not.toHaveBeenCalled()
    expect(await stored()).toHaveLength(2)
  })
})
