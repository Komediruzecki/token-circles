/**
 * When the server refuses a Danger Zone action, the person reads why. Deleting all transactions
 * and resetting categories are for the profile's owner only, and a household member who tries
 * either on a shared profile gets a 403 that says so. The Danger Zone used to show "Failed to
 * complete the operation" for every refusal, so the reason never reached anyone.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DangerZone from '../DangerZone'

const toast = vi.fn()
const apiFetch = vi.fn()
vi.mock('../../core/api', () => ({ toast: (...args: unknown[]) => toast(...args) }))
vi.mock('../../core/apiFetch', () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}))

let dispose: (() => void) | undefined
let host: HTMLDivElement

function mount(): void {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <DangerZone
        profiles={[{ id: 7, name: 'Shared with me' }]}
        onReset={async () => {}}
        onDeleteProfile={async () => {}}
      />
    ),
    host
  )
}

const button = (text: string): HTMLButtonElement | undefined =>
  Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.trim() === text)

afterEach(() => {
  dispose?.()
  host.remove()
  toast.mockReset()
  apiFetch.mockReset()
})

describe('a refused Danger Zone action', () => {
  it.each([
    [
      'Delete Transactions',
      'Yes, Delete Transactions',
      'Only the profile owner can delete all transactions in this profile',
    ],
    [
      'Reset Categories',
      'Yes, Reset Categories',
      'Only the profile owner can reset the categories in this profile',
    ],
  ])('after %s, shows the reason the server gave', async (open, confirm, reason) => {
    apiFetch.mockResolvedValue(
      new Response(JSON.stringify({ error: reason }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    mount()
    button(open)!.click()
    button(confirm)!.click()

    await vi.waitFor(() => {
      expect(toast).toHaveBeenCalled()
    })
    expect(toast).toHaveBeenCalledWith(reason, 'error')
  })

  it('keeps the general message when the answer carries no reason', async () => {
    apiFetch.mockResolvedValue(new Response('', { status: 500 }))
    mount()
    button('Reset Categories')!.click()
    button('Yes, Reset Categories')!.click()

    await vi.waitFor(() => {
      expect(toast).toHaveBeenCalled()
    })
    expect(toast).toHaveBeenCalledWith('Failed to complete the operation', 'error')
  })
})
