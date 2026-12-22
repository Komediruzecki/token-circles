/**
 * HouseholdManager secretless invite flow tests:
 * - Sending an invite emits no token banner and displays the pending invite with Revoke.
 * - Owners/admins can revoke a pending invite via ConfirmDialog.
 * - Invitees see pending invitations directly (no token-paste input) and can Accept or Decline.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invalidateEntity } from '../../core/dataVersions'
import { removeToast, toasts } from '../../core/toastStore'
import ConfirmDialog from '../ConfirmDialog'
import HouseholdManager from '../HouseholdManager'

interface PendingInvite {
  id: number
  household_id: number
  invited_email: string
  role: string
  expires_at: string
  created_at: string
}

interface IncomingInvite {
  id: number
  household_id: number
  household_name: string
  role: string
  invited_by_label: string
  expires_at: string
  created_at: string
}

let host: HTMLDivElement
let dispose: (() => void) | undefined
let pendingInvites: PendingInvite[]
let incomingInvites: IncomingInvite[]
let revokedUrls: string[]
let acceptedUrls: string[]
let declinedUrls: string[]

function respond(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('currentProfileId', '1')
  pendingInvites = []
  incomingInvites = []
  revokedUrls = []
  acceptedUrls = []
  declinedUrls = []
  for (const t of toasts()) removeToast(t.id)

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const url = new URL(raw, 'http://localhost')
      const method = (init?.method ?? 'GET').toUpperCase()

      if (url.pathname === '/api/transfers/balances') return respond({ balances: [], groups: [] })
      if (url.pathname === '/api/households' && method === 'GET') {
        return respond([
          {
            id: 7,
            name: 'Maple Flat',
            role: 'owner',
            created_at: '2026-01-01 00:00:00',
            members: [
              {
                user_id: 1,
                email: 'owner@example.test',
                username: 'Owner',
                role: 'owner',
                joined_at: '2026-01-01 00:00:00',
                is_self: true,
              },
            ],
            pending_invites: pendingInvites,
            profiles: [],
          },
        ])
      }
      if (url.pathname === '/api/households/invites/incoming' && method === 'GET') {
        return respond(incomingInvites)
      }
      if (url.pathname === '/api/households/7/invites' && method === 'POST') {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
          email: string
          role: string
        }
        const created: PendingInvite = {
          id: 41,
          household_id: 7,
          invited_email: body.email.toLowerCase(),
          role: body.role || 'member',
          expires_at: '2026-12-17 12:00:00',
          created_at: '2026-12-15 12:00:00',
        }
        pendingInvites = [created]
        return respond({ ...created, email_sent: true }, 201)
      }
      if (url.pathname === '/api/households/7/invites/41' && method === 'DELETE') {
        revokedUrls.push(url.pathname)
        pendingInvites = pendingInvites.filter((inv) => inv.id !== 41)
        return respond({ ok: true })
      }
      if (/^\/api\/households\/invites\/\d+\/accept$/.test(url.pathname) && method === 'POST') {
        acceptedUrls.push(url.pathname)
        const id = Number(url.pathname.split('/')[4])
        incomingInvites = incomingInvites.filter((inv) => inv.id !== id)
        return respond({ ok: true, household_id: 9, role: 'member' })
      }
      if (/^\/api\/households\/invites\/\d+\/decline$/.test(url.pathname) && method === 'POST') {
        declinedUrls.push(url.pathname)
        const id = Number(url.pathname.split('/')[4])
        incomingInvites = incomingInvites.filter((inv) => inv.id !== id)
        return respond({ ok: true })
      }
      return respond({ error: 'not stubbed' }, 404)
    })
  )

  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('HouseholdManager secretless email invites', () => {
  it('sends an invite without displaying any secret token and lets the owner revoke it', async () => {
    dispose = render(
      () => (
        <>
          <HouseholdManager profiles={[{ id: 1, name: 'Personal', is_owner: 1 }]} />
          <ConfirmDialog />
        </>
      ),
      host
    )

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="household-invite-email"]')).toBeTruthy()
    })
    // Manual token-paste box is gone.
    expect(host.querySelector('[data-test-id="household-accept-token"]')).toBeNull()

    const input = host.querySelector<HTMLInputElement>('[data-test-id="household-invite-email"]')!
    input.value = 'partner@example.test'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    host.querySelector<HTMLButtonElement>('[data-test-id="household-invite-submit"]')!.click()

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="household-pending-invite-41"]')).toBeTruthy()
    })
    expect(host.querySelector('[data-test-id="household-issued-token"]')).toBeNull()
    expect(toasts().some((t) => t.message.includes('Invite emailed to partner@example.test'))).toBe(
      true
    )

    // Revoke pending invite through ConfirmDialog.
    host.querySelector<HTMLButtonElement>('[data-test-id="household-revoke-invite-41"]')!.click()
    await vi.waitFor(() => {
      const confirmBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) =>
          b.textContent?.trim() === 'Revoke' && b.closest('[role="alertdialog"], [role="dialog"]')
      )
      expect(confirmBtn).toBeTruthy()
      confirmBtn!.click()
    })

    await vi.waitFor(() => {
      expect(revokedUrls).toEqual(['/api/households/7/invites/41'])
      expect(host.querySelector('[data-test-id="household-pending-invite-41"]')).toBeNull()
    })
  })

  it('lists incoming invitations and lets the invitee accept or decline without a token', async () => {
    incomingInvites = [
      {
        id: 55,
        household_id: 9,
        household_name: 'Cedar Home',
        role: 'member',
        invited_by_label: 'Alex',
        expires_at: '2026-12-17 12:00:00',
        created_at: '2026-12-15 12:00:00',
      },
      {
        id: 56,
        household_id: 10,
        household_name: 'Studio Loft',
        role: 'admin',
        invited_by_label: 'Sam',
        expires_at: '2026-12-17 12:00:00',
        created_at: '2026-12-15 12:00:00',
      },
    ]
    const onProfilesChanged = vi.fn()
    dispose = render(
      () => (
        <HouseholdManager
          profiles={[{ id: 1, name: 'Personal', is_owner: 1 }]}
          onProfilesChanged={onProfilesChanged}
        />
      ),
      host
    )

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="household-incoming-invite-55"]')).toBeTruthy()
      expect(host.querySelector('[data-test-id="household-incoming-invite-56"]')).toBeTruthy()
    })

    // Decline Studio Loft.
    host.querySelector<HTMLButtonElement>('[data-test-id="household-incoming-decline-56"]')!.click()
    await vi.waitFor(() => {
      expect(declinedUrls).toEqual(['/api/households/invites/56/decline'])
      expect(host.querySelector('[data-test-id="household-incoming-invite-56"]')).toBeNull()
    })

    // Accept Cedar Home.
    host.querySelector<HTMLButtonElement>('[data-test-id="household-incoming-accept-55"]')!.click()
    await vi.waitFor(() => {
      expect(acceptedUrls).toEqual(['/api/households/invites/55/accept'])
      expect(host.querySelector('[data-test-id="household-incoming-invite-55"]')).toBeNull()
      expect(onProfilesChanged).toHaveBeenCalledTimes(1)
    })
  })

  it('blocks creating a duplicate household name case-insensitively with an inline warning', async () => {
    dispose = render(
      () => <HouseholdManager profiles={[{ id: 1, name: 'Personal', is_owner: 1 }]} />,
      host
    )

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="household-box-7"]')).toBeTruthy()
    })

    const nameInput = host.querySelector<HTMLInputElement>(
      '[data-test-id="household-create-name"]'
    )!
    const submitBtn = host.querySelector<HTMLButtonElement>(
      '[data-test-id="household-create-submit"]'
    )!

    nameInput.value = '  maple flat  '
    nameInput.dispatchEvent(new Event('input', { bubbles: true }))

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="household-create-duplicate-error"]')).toBeTruthy()
      expect(nameInput.getAttribute('aria-describedby')).toBe('household-create-error')
      expect(submitBtn.disabled).toBe(true)
    })

    nameInput.value = 'Cabin'
    nameInput.dispatchEvent(new Event('input', { bubbles: true }))

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="household-create-duplicate-error"]')).toBeNull()
      expect(nameInput.getAttribute('aria-describedby')).toBeNull()
      expect(submitBtn.disabled).toBe(false)
    })
  })
})

describe('the lists are read again while someone uses them', () => {
  const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)!
  const pending = (id: number, email: string): PendingInvite => ({
    id,
    household_id: 7,
    invited_email: email,
    role: 'member',
    expires_at: '2026-12-17 12:00:00',
    created_at: '2026-12-15 12:00:00',
  })
  const mount = async (): Promise<void> => {
    dispose = render(
      () => <HouseholdManager profiles={[{ id: 1, name: 'Personal', is_owner: 1 }]} />,
      host
    )
    await vi.waitFor(() => {
      expect(byTestId('household-invite-email')).toBeTruthy()
    })
  }

  // A press between two reads was lost: the button under it was a new one when it was let go.
  it('keeps the rows, their buttons and the address being typed', async () => {
    pendingInvites = [pending(41, 'first@example.test')]
    incomingInvites = [
      {
        id: 55,
        household_id: 9,
        household_name: 'Birch Row',
        role: 'member',
        invited_by_label: 'owner@example.test',
        expires_at: '2026-12-17 12:00:00',
        created_at: '2026-12-15 12:00:00',
      },
    ]
    await mount()
    const kept = [
      'household-box-7',
      'household-invite-email',
      'household-invite-submit',
      'household-revoke-invite-41',
      'household-incoming-accept-55',
    ]
    const before = kept.map((id) => byTestId(id))
    const leave = host.querySelector('[aria-label="Leave Maple Flat"]')
    const email = byTestId('household-invite-email') as HTMLInputElement
    email.focus()
    email.value = 'partner@exa'
    email.dispatchEvent(new Event('input', { bubbles: true }))

    pendingInvites = [...pendingInvites, pending(42, 'second@example.test')]
    invalidateEntity('households')
    await vi.waitFor(() => {
      expect(byTestId('household-pending-invite-42')).toBeTruthy()
    })

    kept.forEach((id, index) => {
      expect(byTestId(id), id).toBe(before[index])
    })
    expect(host.querySelector('[aria-label="Leave Maple Flat"]')).toBe(leave)
    expect(document.activeElement).toBe(email)
    expect(email.value).toBe('partner@exa')
  })

  /** Lets the next read of the households wait, and answers `reply` to the one after it. */
  const holdNextRead = (reply?: () => Response): { release: () => void; held: () => boolean } => {
    const answer = globalThis.fetch
    let reads = 0
    let release: (() => void) | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const real = await answer(input, init)
        const isRead = typeof input === 'string' && input.endsWith('/api/households')
        if (!isRead || init?.method) return real
        const mine = ++reads
        if (mine === 1) await new Promise<void>((resolve) => (release = resolve))
        return mine === 2 && reply ? reply() : real
      })
    )
    return { release: () => release?.(), held: () => release !== undefined }
  }

  it('shows the newest read when an older one answers after it', async () => {
    await mount()
    const older = holdNextRead()
    invalidateEntity('households')
    await vi.waitFor(() => {
      expect(older.held()).toBe(true)
    })
    pendingInvites = [pending(42, 'second@example.test')]
    invalidateEntity('households')
    await vi.waitFor(() => {
      expect(byTestId('household-pending-invite-42')).toBeTruthy()
    })
    older.release()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(byTestId('household-pending-invite-42')).toBeTruthy()
  })

  it('shows the older read when the newer one failed', async () => {
    await mount()
    const older = holdNextRead(() => respond({ error: 'busy' }, 503))
    pendingInvites = [pending(42, 'second@example.test')]
    invalidateEntity('households')
    await vi.waitFor(() => {
      expect(older.held()).toBe(true)
    })
    invalidateEntity('households')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(byTestId('household-pending-invite-42')).toBeNull()
    older.release()
    await vi.waitFor(() => {
      expect(byTestId('household-pending-invite-42')).toBeTruthy()
    })
  })
})
