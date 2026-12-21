/**
 * Runs shared/contract/scenarios/dashboardMonths.ts against local-first, on the pinned clock, for
 * the cases in one time zone: the process's zone is local-first's calendar, so each zone has a file
 * of its own (dashboardMonths.*.test.ts) that sets TZ first. The Worker runs every case in
 * worker/test/dashboard-months.test.ts.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DASHBOARD_MONTH_CASES } from '../../../../../shared/contract/scenarios/dashboardMonths'
import { getDB } from '../idb'
import type { ContractApi, Expect, Reply } from '../../../../../shared/contract/types'

export function runDashboardMonths(zone: string): void {
  let routeApiRequest: (url: string, init?: RequestInit) => Promise<Response>

  beforeAll(async () => {
    routeApiRequest = (await import('../localApiRouter')).routeApiRequest
  }, 120_000)

  beforeEach(async () => {
    localStorage.clear()
    localStorage.setItem('currentProfileId', '1')
    localStorage.setItem('selectedProfileIds', '[1]')
    const db = await getDB()
    for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
    await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const send = async (method: string, path: string, body?: unknown): Promise<Reply> => {
    const res = await routeApiRequest(`http://localhost${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    return {
      status: res.status,
      body: text ? (JSON.parse(text) as unknown) : null,
      type: res.headers.get('Content-Type') ?? '',
    }
  }
  const unused = (): never => {
    throw new Error('not used by these cases')
  }
  const api: ContractApi = {
    runtime: 'local',
    profile: 1,
    get: (path) => send('GET', path),
    post: (path, body) => send('POST', path, body),
    put: (path, body) => send('PUT', path, body),
    patch: (path, body) => send('PATCH', path, body),
    delete: (path) => send('DELETE', path),
    get other(): ContractApi {
      return unused()
    },
    get unscoped(): ContractApi {
      return unused()
    },
    get household(): ContractApi {
      return unused()
    },
    as: unused,
    rowOf: unused,
    stored: unused,
  }

  const cases = DASHBOARD_MONTH_CASES.filter((c) => c.zone === zone)
  describe(`the Dashboard on a pinned day, in local-first, ${zone}`, () => {
    it('has a case in this zone', () => {
      expect(cases.length).toBeGreaterThan(0)
    })
    for (const c of cases) {
      it(`${c.name} (${c.now})`, async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date(c.now))
        expect.hasAssertions()
        await c.run(api, expect as unknown as Expect)
      })
    }
  })
}
