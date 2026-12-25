/**
 * When the server refuses a Danger zone action, the person reads why. Deleting all transactions
 * and resetting categories are for the profile's owner only, and a household member who tries
 * either on a shared profile gets a 403 that says so. The Danger zone used to show "Failed to
 * complete the operation" for every refusal, so the reason never reached anyone.
 */
import { createSignal } from 'solid-js'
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

describe('a refused Danger zone action', () => {
  it.each([
    [
      'Delete transactions',
      'Yes, delete transactions',
      'Only the profile owner can delete all transactions in this profile',
    ],
    [
      'Reset categories',
      'Yes, reset categories',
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
    button('Reset categories')!.click()
    button('Yes, reset categories')!.click()

    await vi.waitFor(() => {
      expect(toast).toHaveBeenCalled()
    })
    expect(toast).toHaveBeenCalledWith('Failed to complete the operation', 'error')
  })
})

describe('Danger zone owned-profile filtering', () => {
  function mountWith(
    profiles: readonly { id: number; name: string; is_owner?: boolean | number }[]
  ): void {
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <DangerZone profiles={profiles} onReset={async () => {}} onDeleteProfile={async () => {}} />
      ),
      host
    )
  }

  afterEach(() => {
    localStorage.clear()
  })

  it('excludes shared profiles (is_owner: 0 or false) from the selector and keeps Delete profile disabled with 1 owned + shared', () => {
    localStorage.setItem('currentProfileId', '2')
    mountWith([
      { id: 1, name: 'Sam Own', is_owner: 1 },
      { id: 2, name: 'Robin Shared Num', is_owner: 0 },
      { id: 3, name: 'Pat Shared Bool', is_owner: false },
    ])

    const select = host.querySelector<HTMLSelectElement>('#danger-profile-select')!
    const options = Array.from(select.options).map((o) => ({
      value: o.value,
      label: o.textContent?.trim(),
    }))
    expect(options).toEqual([{ value: '1', label: 'Sam Own' }])
    expect(select.value).toBe('1')
    expect(button('Delete profile')!.disabled).toBe(true)
    expect(host.textContent).toContain('Cannot delete the last remaining profile')
  })

  it('enables Delete profile when at least two owned profiles exist alongside a shared one', () => {
    mountWith([
      { id: 1, name: 'Sam Primary', is_owner: true },
      { id: 2, name: 'Sam Business', is_owner: 1 },
      { id: 3, name: 'Robin Shared', is_owner: 0 },
    ])

    const select = host.querySelector<HTMLSelectElement>('#danger-profile-select')!
    const labels = Array.from(select.options).map((o) => o.textContent?.trim())
    expect(labels).toEqual(['Sam Primary', 'Sam Business'])
    expect(button('Delete profile')!.disabled).toBe(false)
  })

  it('handles zero owned profiles gracefully without crashing and disables profile actions', () => {
    mountWith([{ id: 2, name: 'Robin Shared', is_owner: false }])

    const select = host.querySelector<HTMLSelectElement>('#danger-profile-select')!
    expect(select.options.length).toBe(0)
    expect(button('Delete transactions')!.disabled).toBe(true)
    expect(button('Reset categories')!.disabled).toBe(true)
    expect(button('Clear profile data')!.disabled).toBe(true)
    expect(button('Delete profile')!.disabled).toBe(true)
  })

  it('clears an open confirmation when ownedProfiles shrinks so it never targets a fallen-back profile', () => {
    const onDeleteProfile = vi.fn(async () => {})
    const [profiles, setProfiles] = createSignal<
      readonly { id: number; name: string; is_owner?: boolean | number }[]
    >([
      { id: 1, name: 'Sam Primary', is_owner: 1 },
      { id: 2, name: 'Sam Business', is_owner: 1 },
    ])
    localStorage.setItem('currentProfileId', '2')
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <DangerZone
          profiles={profiles()}
          onReset={async () => {}}
          onDeleteProfile={onDeleteProfile}
        />
      ),
      host
    )

    // Open Delete profile confirmation targeting Sam Business.
    button('Delete profile')!.click()
    expect(button('Yes, delete profile')).toBeDefined()
    expect(host.textContent).toContain('Delete profile "Sam Business"?')

    // Owned profiles shrink to only Sam Primary -> confirmation closes and Delete profile disables.
    setProfiles([{ id: 1, name: 'Sam Primary', is_owner: 1 }])
    expect(button('Yes, delete profile')).toBeUndefined()
    expect(button('Delete profile')!.disabled).toBe(true)

    // Open Delete transactions on Sam Primary, then drop all owned profiles -> closes & disables.
    button('Delete transactions')!.click()
    expect(button('Yes, delete transactions')).toBeDefined()
    setProfiles([{ id: 3, name: 'Robin Shared', is_owner: 0 }])
    expect(button('Yes, delete transactions')).toBeUndefined()
    expect(button('Delete transactions')!.disabled).toBe(true)
    expect(onDeleteProfile).not.toHaveBeenCalled()
    expect(apiFetch).not.toHaveBeenCalled()
  })
})
