import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import ConfirmDialog from '../ConfirmDialog'
import HouseholdManager from '../HouseholdManager'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../core/storage/localApiRouter')
}, 60_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')

  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('profiles', { id: 2, name: 'Joint', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('accounts', {
    id: 10,
    profile_id: 1,
    name: 'Personal Checking',
    type: 'giro',
    balance: 1000,
    currency: 'EUR',
    created_at: '2026-01-01T00:00:00.000Z',
  })
  await db.add('accounts', {
    id: 20,
    profile_id: 2,
    name: 'Joint Checking',
    type: 'giro',
    balance: 200,
    currency: 'EUR',
    created_at: '2026-01-01T00:00:00.000Z',
  })
  for (const t of toasts()) removeToast(t.id)

  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.restoreAllMocks()
})

describe('HouseholdManager cross-profile transfers UI', () => {
  it('records a cross-profile Borrowed transfer, updates Who owes whom, and reverses it cleanly', async () => {
    const profiles = [
      { id: 1, name: 'Personal' },
      { id: 2, name: 'Joint' },
    ]
    dispose = render(
      () => (
        <>
          <HouseholdManager profiles={profiles} />
          <ConfirmDialog />
        </>
      ),
      host
    )

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="who-owes-whom-settled"]')?.textContent).toContain(
        'All settled'
      )
    })

    const openBtn = host.querySelector<HTMLButtonElement>(
      '[data-test-id="open-cross-transfer-btn"]'
    )
    expect(openBtn).toBeTruthy()
    openBtn!.click()

    await vi.waitFor(() => {
      const modal = host.querySelector('[data-test-id="cross-transfer-modal"]')
      expect(modal?.getAttribute('role')).toBe('dialog')
      expect(modal?.getAttribute('aria-modal')).toBe('true')
    })

    const amountInput = host.querySelector<HTMLInputElement>(
      '[data-test-id="cross-transfer-amount"]'
    )!
    amountInput.value = '250'
    amountInput.dispatchEvent(new Event('input', { bubbles: true }))

    const descInput = host.querySelector<HTMLInputElement>(
      '[data-test-id="cross-transfer-description"]'
    )!
    descInput.value = 'Rent split'
    descInput.dispatchEvent(new Event('input', { bubbles: true }))

    const submitBtn = host.querySelector<HTMLButtonElement>(
      '[data-test-id="cross-transfer-submit"]'
    )!
    submitBtn.click()

    await vi.waitFor(() => {
      const row = host.querySelector('[data-test-id="who-owes-whom-row"]')
      expect(row?.textContent).toContain('Joint owes Personal')
      expect(row?.textContent).toContain('250')
      expect(
        host.querySelector('[data-test-id="cross-transfer-history-row"]')?.textContent
      ).toContain('Rent split')
      expect(
        host.querySelector('[data-test-id="cross-transfer-history-row"]')?.textContent
      ).toContain('Borrowed')
    })

    // Reverse requires confirmation via ConfirmDialog, then returns balances to settled.
    const reverseBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Reverse'
    )!
    expect(reverseBtn.getAttribute('aria-label')).toContain('Rent split')
    reverseBtn.click()

    await vi.waitFor(() => {
      const confirmBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === 'Reverse transfer'
      )
      expect(confirmBtn).toBeTruthy()
      confirmBtn!.click()
    })

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="who-owes-whom-settled"]')?.textContent).toContain(
        'All settled'
      )
    })
  })

  it('shows inline validation and currency-mismatch errors inside the transfer modal', async () => {
    const db = await getDB()
    await db.put('accounts', {
      id: 20,
      profile_id: 2,
      name: 'Joint USD',
      type: 'giro',
      balance: 200,
      currency: 'USD',
      created_at: '2026-01-01T00:00:00.000Z',
    })
    const profiles = [
      { id: 1, name: 'Personal' },
      { id: 2, name: 'Joint' },
    ]
    dispose = render(() => <HouseholdManager profiles={profiles} />, host)
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="open-cross-transfer-btn"]')).toBeTruthy()
    })
    host.querySelector<HTMLButtonElement>('[data-test-id="open-cross-transfer-btn"]')!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="cross-transfer-modal"]')).toBeTruthy()
    })

    // Invalid amount -> inline field error under Amount
    const amountInput = host.querySelector<HTMLInputElement>(
      '[data-test-id="cross-transfer-amount"]'
    )!
    amountInput.value = '0'
    amountInput.dispatchEvent(new Event('input', { bubbles: true }))
    host.querySelector<HTMLButtonElement>('[data-test-id="cross-transfer-submit"]')!.click()

    await vi.waitFor(() => {
      expect(
        host.querySelector('[data-test-id="cross-transfer-amount-error"]')?.textContent
      ).toContain('greater than 0')
    })

    // Positive amount between EUR and USD -> inline server error inside modal
    amountInput.value = '50'
    amountInput.dispatchEvent(new Event('input', { bubbles: true }))
    host.querySelector<HTMLButtonElement>('[data-test-id="cross-transfer-submit"]')!.click()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="cross-transfer-error"]')?.textContent).toContain(
        'same currency'
      )
    })
  })
})
