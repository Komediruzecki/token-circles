/**
 * A write Token Circles answered 2xx is saved, whatever becomes of its body (review of #894, A3):
 * never a failure that invites a second send. But a caller that reads the answer must not act on
 * what is not there (round 3, R3-2): the Transactions form took `{}` for the new row, its id for 0,
 * and skipped the tags and the reconciled mark without a word. So the answer says it is lost
 * (isAnswerLost), from both client surfaces, and a non-JSON 2xx write is saved and lost rather than
 * an "Invalid response format" failure. A lookup sent as POST is a read (core/readsSentAsPost.ts):
 * its broken answer fails, and its deadline is a read's.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, apiPost } from '../api'
import { isAnswerLost } from '../apiError'
import { requestKind } from '../apiFetch'

const broken = () =>
  new Response('{"id": 4, "name": "Sample', {
    status: 201,
    headers: { 'content-type': 'application/json' },
  })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

function answering(make: () => Response) {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(make()))
  )
}

describe('a write answered 2xx whose answer cannot be read', () => {
  it('is saved, and its answer says it is lost (typed client)', async () => {
    answering(broken)
    const created = await api.createTag('Sample tag', '#6e9bff')
    expect(isAnswerLost(created)).toBe(true)
    expect((created as { id?: number }).id).toBeUndefined()
  })

  it('is saved, and its answer says it is lost (raw helper)', async () => {
    answering(broken)
    const created = await apiPost<{ id: number }>('/api/accounts', { name: 'Sample account' })
    expect(isAnswerLost(created)).toBe(true)
  })

  it('that is not JSON is saved and lost, not an invalid-format failure', async () => {
    answering(
      () =>
        new Response('<html>Saved</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        })
    )
    const created = await apiPost<{ id: number }>('/api/accounts', { name: 'Sample account' })
    expect(isAnswerLost(created)).toBe(true)
  })

  it('with nothing to say (204) is no lost answer', async () => {
    answering(() => new Response(null, { status: 204 }))
    const answer = await apiPost('/api/accounts', { name: 'Sample account' })
    expect(isAnswerLost(answer)).toBe(false)
  })
})

describe('a lookup sent as POST', () => {
  it('whose answer breaks fails, as a read does', async () => {
    answering(broken)
    await expect(apiPost('/api/portfolio/prices', { tickers: ['SMPL'] })).rejects.toBeDefined()
  })

  it('is a read for its deadline', () => {
    const init = { method: 'POST', body: JSON.stringify({ tickers: ['SMPL'] }) }
    expect(requestKind('/api/portfolio/prices', init)).toBe('read')
    expect(requestKind('/api/import/execute?dry_run=1', init)).toBe('long-read')
    expect(requestKind('/api/accounts', init)).toBe('write')
  })
})
