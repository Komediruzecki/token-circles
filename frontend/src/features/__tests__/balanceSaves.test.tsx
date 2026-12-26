/**
 * A balance typed in Balance check, and a home's worth in Update value, while the save is slow, refused
 * or has no network: the button says so and sends once, a refusal is said under its field, and what was
 * typed stays. Through the real local-first router, with the answer to the save made up.
 * Invented names, days and amounts only.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, networkError } from '../../core/apiError'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { getDB } from '../../core/storage/idb'
import { BalanceCheckDialog } from '../BalanceCheck'
import { PropertyValueDialog } from '../PropertyValue'

/** What answers the next save. */
const answer = vi.fn<(path: string, body: unknown) => Promise<unknown>>()
vi.mock('../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiPost: (path: string, body: unknown) => answer(path, body),
}))

let host: HTMLElement
let dispose: (() => void) | null = null
let account = 0

const find = (testId: string) => host.querySelector<HTMLElement>(`[data-test-id="${testId}"]`)
const field = (testId: string) => find(testId) as HTMLInputElement
const press = async (testId: string) => {
  const button = await vi.waitFor(() => {
    expect(find(testId)).not.toBeNull()
    return find(testId)!
  })
  button.focus()
  button.click()
}
const said = (testId: string) =>
  (find(testId)!.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')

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
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = null
  host.remove()
  answer.mockReset()
})

async function addAccount(type: string): Promise<void> {
  account = (await (
    await getDB()
  ).add('accounts', {
    name: 'Example',
    type,
    balance: 100,
    starting_balance: 100,
    starting_date: '2026-10-01',
    currency: 'EUR',
    drift_tolerance: null,
    drift_check: 1,
    profile_id: 1,
  })) as number
}

const DIALOGS = [
  {
    name: 'Balance check',
    type: 'giro',
    show: () => (
      <BalanceCheckDialog
        account={{ id: account, name: 'Example', type: 'giro' }}
        onClose={() => {}}
      />
    ),
    start: 'balance-check-enter-today',
    input: 'balance-check-today-input',
    save: 'balance-check-today-save',
    path: 'history',
  },
  {
    name: 'Update value',
    type: 'property',
    show: () => (
      <PropertyValueDialog account={{ id: account, name: 'Example' }} onClose={() => {}} />
    ),
    start: 'property-value-add',
    input: 'property-value-worth',
    save: 'property-value-save',
    path: 'anchors',
  },
]

describe.each(DIALOGS)('$name, while a save is out', (dialog) => {
  async function typed(): Promise<void> {
    await addAccount(dialog.type)
    dispose = render(dialog.show, host)
    await press(dialog.start)
    await vi.waitFor(() => {
      expect(find(dialog.input)).not.toBeNull()
    })
    field(dialog.input).value = '1250.40'
    field(dialog.input).dispatchEvent(new InputEvent('input', { bubbles: true }))
  }

  it('says that it saves, keeps focus on the button and sends once', async () => {
    let land = (_: unknown) => {}
    answer.mockImplementation(
      () =>
        new Promise((resolve) => {
          land = resolve
        })
    )
    await typed()
    await press(dialog.save)
    await vi.waitFor(() => {
      expect(find(dialog.save)!.textContent).toBe('Saving…')
    })
    expect(find(dialog.save)!.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(find(dialog.save))
    await press(dialog.save)
    expect(answer).toHaveBeenCalledTimes(1)
    expect(answer.mock.calls[0]).toEqual([
      `/api/accounts/${account}/${dialog.path}`,
      expect.objectContaining({ balance: 1250.4 }),
    ])

    land({ id: 1 })
    await vi.waitFor(() => {
      expect(find(dialog.input)).toBeNull()
    })
  })

  it('says a refusal under its field, with focus in it, and keeps what was typed', async () => {
    answer.mockRejectedValue(
      new ApiError(400, 'Validation failed', { balance: 'Enter a smaller amount.' })
    )
    await typed()
    await press(dialog.save)
    await vi.waitFor(() => {
      expect(said(dialog.input)).toContain('Enter a smaller amount.')
    })
    expect(field(dialog.input).getAttribute('aria-invalid')).toBe('true')
    expect(field(dialog.input).value).toBe('1250.40')
    expect(document.activeElement).toBe(field(dialog.input))
  })

  it('says there is no answer, keeps what was typed, and can send it again', async () => {
    answer.mockRejectedValueOnce(networkError(new TypeError('Failed to fetch')))
    await typed()
    await press(dialog.save)
    const notice = await vi.waitFor(() => {
      const alert = host.querySelector('[role="alert"]')
      expect(alert?.textContent).toBeTruthy()
      return alert!.textContent
    })
    expect(notice).not.toContain('fetch')
    expect(field(dialog.input).value).toBe('1250.40')
    expect(find(dialog.save)!.textContent).toBe('Save')

    answer.mockResolvedValueOnce({ id: 1 })
    await press(dialog.save)
    await vi.waitFor(() => {
      expect(find(dialog.input)).toBeNull()
    })
    expect(answer).toHaveBeenCalledTimes(2)
  })
})
