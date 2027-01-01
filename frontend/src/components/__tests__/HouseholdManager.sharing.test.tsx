/**
 * The sharing picker and what a cross-profile transfer may touch, in a signed-in (cloud) session.
 *
 * The owner picks one of four levels for each profile of theirs: Private, Totals only, View only,
 * View and edit, each with one line that says what the household gets. A transfer writes both of
 * its sides, so the form offers only the profiles the person may change (their own, and those
 * shared with them as View and edit), and Reverse shows only where both sides are such a profile.
 * The Worker refuses the rest anyway (worker/src/routes/transfers.ts). Invented names.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { invalidateEntity } from '../../core/dataVersions'
import { removeToast, toasts } from '../../core/toastStore'
import HouseholdManager from '../HouseholdManager'
import { choicesOf } from '../lineForm/testing'

const HOUSEHOLD = {
  id: 9,
  name: 'Elm Sample House',
  role: 'owner',
  created_at: '2026-01-01T00:00:00.000Z',
  members: [],
  pending_invites: [],
  profiles: [],
}
const OWN = { id: 1, name: 'Sam Everyday', is_owner: 1, visibility: 'private', household_id: null }
const VIEW_ONLY = {
  id: 2,
  name: 'Robin Sample',
  is_owner: 0,
  visibility: 'household_view',
  household_id: 9,
}
const VIEW_AND_EDIT = {
  id: 3,
  name: 'Kim Sample',
  is_owner: 0,
  visibility: 'household_shared',
  household_id: 9,
}
const ACCOUNTS = [
  { id: 10, profile_id: 1, name: 'Sample Wallet', type: 'giro', balance: 100, currency: 'EUR' },
  { id: 20, profile_id: 2, name: 'Sample Savings', type: 'savings', balance: 200, currency: 'EUR' },
  { id: 30, profile_id: 3, name: 'Sample Kitty', type: 'giro', balance: 300, currency: 'EUR' },
]
const group = (
  id: string,
  from: { id: number; name: string },
  to: { id: number; name: string }
) => ({
  transferGroupId: id,
  role: 'standard',
  date: '2026-11-02',
  description: `Sample ${id}`,
  amount: 25,
  currency: 'EUR',
  fromProfileId: from.id,
  fromProfileName: from.name,
  toProfileId: to.id,
  toProfileName: to.name,
  fromTransactionId: 1,
  toTransactionId: 2,
})

let host: HTMLDivElement
let dispose: (() => void) | undefined
let groups: unknown[] = []
let saved: { path: string; body: Record<string, unknown> } | null

function respond(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('currentProfileId', '1')
  groups = []
  saved = null
  for (const t of toasts()) removeToast(t.id)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const url = new URL(raw, 'http://localhost')
      const method = (init?.method ?? 'GET').toUpperCase()
      if (url.pathname === '/api/households') return respond([HOUSEHOLD])
      if (url.pathname === '/api/transfers/balances') return respond({ balances: [], groups })
      if (url.pathname === '/api/accounts' && method === 'GET') {
        const pid = Number(new Headers(init?.headers).get('X-Profile-Id'))
        return respond(ACCOUNTS.filter((a) => a.profile_id === pid))
      }
      if (url.pathname.endsWith('/visibility') && method === 'PUT') {
        saved = {
          path: url.pathname,
          body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
            string,
            unknown
          >,
        }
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
})

describe('the sharing picker', () => {
  it('lists the four levels in order, each with one line, and saves View only', async () => {
    dispose = render(() => <HouseholdManager profiles={[OWN, VIEW_ONLY]} />, host)
    const picker = await vi.waitFor(() => {
      const el = host.querySelector<HTMLSelectElement>('[aria-label="Visibility for Sam Everyday"]')
      expect(el).not.toBeNull()
      return el!
    })

    expect(Array.from(picker.options).map((o) => [o.value, o.text])).toEqual([
      ['private', 'Private'],
      ['household_summary', 'Totals only'],
      ['household_view', 'View only'],
      ['household_shared', 'View and edit'],
    ])
    expect(picker.value).toBe('private')
    // What each level shows is the section's info tip, drawn at the end of the page when opened.
    expect(byTestId('household-visibility-help')).toBeNull()
    byTestId('household-visibility-info')!.click()
    const help = document.querySelector<HTMLElement>(
      '[data-test-id="household-visibility-info-panel"] [data-test-id="household-visibility-help"]'
    )!
    const lines = Array.from(help.querySelectorAll('div')).map((row) => [
      row.querySelector('dt')!.textContent,
      row.querySelector('dd')!.textContent,
    ])
    expect(lines).toEqual([
      ['Private', 'Only you see it.'],
      [
        'Totals only',
        'The household sees its totals and charts, never a single transaction, account or bill.',
      ],
      ['View only', 'The household sees every record and changes none.'],
      [
        'View and edit',
        'The household sees and changes every record. Renaming, emptying, deleting and sharing it stay with you.',
      ],
    ])
    // A profile shared with Sam is its owner's to share: no picker for it.
    expect(host.querySelector('[aria-label="Visibility for Robin Sample"]')).toBeNull()

    picker.value = 'household_view'
    picker.dispatchEvent(new Event('change', { bubbles: true }))
    await vi.waitFor(() => {
      expect(saved).toEqual({
        path: '/api/profiles/1/visibility',
        body: { visibility: 'household_view', household_id: 9 },
      })
    })
  })

  it('shows a profile already shared as View only at that level', async () => {
    const shared = { ...OWN, visibility: 'household_view', household_id: 9 }
    dispose = render(() => <HouseholdManager profiles={[shared]} />, host)
    const picker = await vi.waitFor(() => {
      const el = host.querySelector<HTMLSelectElement>('[aria-label="Visibility for Sam Everyday"]')
      expect(el).not.toBeNull()
      return el!
    })
    expect(picker.value).toBe('household_view')
  })
})

describe('telling look-alike households apart (H-S4)', () => {
  const member = (user_id: number, email: string, is_self = false) => ({
    user_id,
    email,
    username: null,
    role: is_self ? 'owner' : 'member',
    joined_at: '2026-01-01 00:00:00',
    is_self,
  })
  const TWINS = [
    {
      ...HOUSEHOLD,
      id: 9,
      name: 'Home',
      members: [member(1, 'sam@example.test', true), member(2, 'robin@example.test')],
    },
    {
      ...HOUSEHOLD,
      id: 10,
      name: 'Home',
      members: [member(1, 'sam@example.test', true)],
    },
  ]

  it('shows the other members next to each household in the share picker', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const raw =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const url = new URL(raw, 'http://localhost')
        if (url.pathname === '/api/households') return respond(TWINS)
        if (url.pathname === '/api/transfers/balances') return respond({ balances: [], groups: [] })
        return respond({ error: 'not stubbed' }, 404)
      })
    )
    const shared = { ...OWN, visibility: 'household_view', household_id: 9 }
    dispose = render(() => <HouseholdManager profiles={[shared]} />, host)
    const picker = await vi.waitFor(() => {
      const el = host.querySelector<HTMLSelectElement>('[aria-label="Household for Sam Everyday"]')
      expect(el).not.toBeNull()
      return el!
    })
    expect(Array.from(picker.options).map((o) => [o.value, o.text])).toEqual([
      ['9', 'Home (with robin@example.test)'],
      ['10', 'Home (only you)'],
    ])
  })

  it('brings the household a join notice links to into view, once', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const raw =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const url = new URL(raw, 'http://localhost')
        if (url.pathname === '/api/households') return respond(TWINS)
        if (url.pathname === '/api/transfers/balances') return respond({ balances: [], groups: [] })
        return respond({ error: 'not stubbed' }, 404)
      })
    )
    history.replaceState(null, '', '#settings?household=10')
    dispose = render(() => <HouseholdManager profiles={[OWN]} />, host)
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(byTestId('household-box-10'))
    })
    // The address no longer asks for it, so a reload does not jump back.
    expect(window.location.hash).toBe('#settings')
  })

  it('waits until a hidden Settings container becomes active before focusing the linked household', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const raw =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const url = new URL(raw, 'http://localhost')
        if (url.pathname === '/api/households') return respond(TWINS)
        if (url.pathname === '/api/transfers/balances') return respond({ balances: [], groups: [] })
        return respond({ error: 'not stubbed' }, 404)
      })
    )
    setPage('dashboard')
    const wrapper = host.appendChild(document.createElement('div'))
    wrapper.setAttribute('data-page-container', 'settings')
    wrapper.style.display = 'none'
    dispose = render(() => <HouseholdManager profiles={[OWN]} />, wrapper)

    history.replaceState(null, '', '#settings?household=10')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await vi.waitFor(() => {
      expect(byTestId('household-box-10')).not.toBeNull()
    })
    // Still hidden behind Dashboard: focus waits instead of firing into display: none.
    expect(document.activeElement).not.toBe(byTestId('household-box-10'))

    wrapper.style.display = 'block'
    setPage('settings')
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(byTestId('household-box-10'))
    })
  })

  it('drops the pending household focus when leaving Settings before households load', async () => {
    let releaseHouseholds!: () => void
    const householdsHeld = new Promise<void>((resolve) => {
      releaseHouseholds = resolve
    })
    let holdOnce = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const raw =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const url = new URL(raw, 'http://localhost')
        if (url.pathname === '/api/households') {
          if (holdOnce) {
            holdOnce = false
            await householdsHeld
          }
          return respond(TWINS)
        }
        if (url.pathname === '/api/transfers/balances') return respond({ balances: [], groups: [] })
        return respond({ error: 'not stubbed' }, 404)
      })
    )
    setPage('settings')
    const wrapper = host.appendChild(document.createElement('div'))
    wrapper.setAttribute('data-page-container', 'settings')
    wrapper.style.display = 'block'
    history.replaceState(null, '', '#settings?household=10')
    dispose = render(() => <HouseholdManager profiles={[OWN]} />, wrapper)

    // Leave Settings before /api/households resolves.
    history.replaceState(null, '', '#dashboard')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    wrapper.style.display = 'none'
    setPage('dashboard')

    // Now the in-flight fetch finishes while on Dashboard.
    releaseHouseholds()
    await vi.waitFor(() => {
      expect(byTestId('household-box-10')).not.toBeNull()
    })

    // A later ordinary visit to Settings must not pull focus to household 10.
    history.replaceState(null, '', '#settings')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    wrapper.style.display = 'block'
    setPage('settings')
    await Promise.resolve()
    await Promise.resolve()
    expect(document.activeElement).not.toBe(byTestId('household-box-10'))
  })

  describe('when the list comes late', () => {
    /** Settings on screen, and a list of households that answers when told to. */
    const openLate = (link: string) => {
      const answers: (() => void)[] = []
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const raw =
            typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
          const url = new URL(raw, 'http://localhost')
          if (url.pathname === '/api/households') {
            await new Promise<void>((resolve) => answers.push(resolve))
            return respond(TWINS)
          }
          if (url.pathname === '/api/transfers/balances')
            return respond({ balances: [], groups: [] })
          return respond({ error: 'not stubbed' }, 404)
        })
      )
      setPage('settings')
      history.replaceState(null, '', link)
      dispose = render(() => <HouseholdManager profiles={[OWN]} />, host)
      return {
        answerAll: () => {
          answers.splice(0).forEach((answer) => {
            answer()
          })
        },
      }
    }

    it('leaves the focus with somebody who is typing by then', async () => {
      const list = openLate('#settings?household=10')
      const name = byTestId('household-create-name') as HTMLInputElement
      name.focus()
      name.value = 'Example'
      list.answerAll()
      await vi.waitFor(() => {
        expect(byTestId('household-box-10')).not.toBeNull()
      })
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(document.activeElement).toBe(name)

      // And it stays there: the link had its turn.
      name.blur()
      invalidateEntity('households')
      await new Promise((resolve) => setTimeout(resolve, 20))
      list.answerAll()
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(document.activeElement).not.toBe(byTestId('household-box-10'))
    })

    it('follows the newer of two links', async () => {
      const list = openLate('#settings?household=10')
      history.replaceState(null, '', '#settings?household=9')
      window.dispatchEvent(new HashChangeEvent('hashchange'))
      await vi.waitFor(() => {
        expect(byTestId('household-create-name')).not.toBeNull()
      })
      list.answerAll()
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(byTestId('household-box-9'))
      })
    })
  })
})

describe('what a cross-profile transfer may touch', () => {
  it('offers only the profiles the person may change', async () => {
    dispose = render(() => <HouseholdManager profiles={[OWN, VIEW_ONLY, VIEW_AND_EDIT]} />, host)
    await vi.waitFor(() => {
      expect(byTestId('open-cross-transfer-btn')).not.toBeNull()
    })
    byTestId('open-cross-transfer-btn')!.click()
    await vi.waitFor(() => {
      expect(byTestId('cross-transfer-modal')).not.toBeNull()
    })

    const offered = (id: string) => choicesOf(byTestId(id)!).map((choice) => choice.label)
    expect(offered('cross-transfer-from')).toEqual([
      'Sample Wallet Sam Everyday €100.00',
      'Sample Kitty Kim Sample €300.00',
    ])
    expect(offered('cross-transfer-to')).toEqual(['Sample Kitty Kim Sample €300.00'])
  })

  it('offers no transfer while only one profile can change', async () => {
    dispose = render(() => <HouseholdManager profiles={[OWN, VIEW_ONLY]} />, host)
    await vi.waitFor(() => {
      expect(byTestId('who-owes-whom-card')).not.toBeNull()
    })
    expect(byTestId('open-cross-transfer-btn')).toBeNull()
  })

  it('offers Reverse only where both sides can change', async () => {
    groups = [group('A', OWN, VIEW_AND_EDIT), group('B', OWN, VIEW_ONLY)]
    dispose = render(() => <HouseholdManager profiles={[OWN, VIEW_ONLY, VIEW_AND_EDIT]} />, host)
    const rows = await vi.waitFor(() => {
      const found = host.querySelectorAll<HTMLElement>(
        '[data-test-id="cross-transfer-history-row"]'
      )
      expect(found.length).toBe(2)
      return Array.from(found)
    })

    expect(rows[0]!.querySelector('[aria-label="Reverse transfer Sample A"]')).not.toBeNull()
    expect(rows[1]!.querySelector('[aria-label="Reverse transfer Sample B"]')).toBeNull()
    expect(
      rows[1]!.querySelector('[data-test-id="cross-transfer-reverse-locked"]')!.textContent
    ).toBe('Reversing it needs View and edit on both profiles.')
  })
})
