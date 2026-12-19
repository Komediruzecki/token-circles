/**
 * Round 3 of #894 (R3-2): a create Token Circles saved whose answer was lost on the way hands no id
 * that is not there to what comes next. The screen finds the row again (core/afterLostAnswer.ts),
 * or says what it does not know: a new tag is still picked by its id, and a bill marked paid offers
 * no Undo that, naming nothing, could reach another payment.
 */
import { createRoot } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { lostAnswer } from '../../core/apiError'
import { removeToast, toasts } from '../../core/toastStore'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const broken = (status = 201) =>
  new Response('{"id": ', { status, headers: { 'content-type': 'application/json' } })

function serve(answer: (path: string, method: string) => Response) {
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
      return Promise.resolve(answer(url.pathname, (init?.method ?? 'GET').toUpperCase()))
    })
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  for (const t of toasts()) removeToast(t.id)
})

describe('createdRow', () => {
  it('keeps an answer that arrived, and reads nothing', async () => {
    const { createdRow } = await import('../../core/afterLostAnswer')
    const readList = vi.fn(() => Promise.resolve([{ id: 2 }]))
    expect(await createdRow({ id: 9 }, readList, () => true)).toEqual({ id: 9 })
    expect(readList).not.toHaveBeenCalled()
  })

  it('finds a lost answer again: the newest row that matches', async () => {
    const { createdRow } = await import('../../core/afterLostAnswer')
    const rows = [
      { id: 4, name: 'Sample' },
      { id: 8, name: 'Sample' },
      { id: 9, name: 'Other' },
    ]
    const found = await createdRow(
      lostAnswer() as { id: number },
      () => Promise.resolve(rows),
      (row) => row.name === 'Sample'
    )
    expect(found).toEqual({ id: 8, name: 'Sample' })
  })

  it('says nothing is known when the list cannot be read either', async () => {
    const { createdRow } = await import('../../core/afterLostAnswer')
    const found = await createdRow(
      lostAnswer() as { id: number },
      () => Promise.reject(new Error('offline')),
      () => true
    )
    expect(found).toBeNull()
  })
})

describe('a new tag whose answer was lost', () => {
  it('is handed on with the id it was saved under', async () => {
    serve((path, method) => {
      if (path === '/api/tags' && method === 'POST') return broken()
      if (path === '/api/tags') {
        return json([
          { id: 3, name: 'Older', color: '#111111' },
          { id: 7, name: 'Sample trip', color: '#6e9bff' },
        ])
      }
      return json([])
    })
    const saved = vi.fn()
    const { createTagForm } = await import('../tagForm')
    await createRoot(async (dispose) => {
      const form = createTagForm({ onSaved: saved })
      form.openNew('#6e9bff')
      form.set('name', 'Sample trip')
      await form.submit()
      dispose()
    })
    expect(saved).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7, name: 'Sample trip', created: true })
    )
  })
})

describe('a bill marked paid whose answer was lost', () => {
  it('offers no Undo, and says where to undo it', async () => {
    serve((path) => (path.endsWith('/mark-paid') ? broken(200) : json({})))
    const { markBillPaid } = await import('../billPayment')
    await markBillPaid({ id: 5, name: 'Sample rent', profile_id: 1 } as never, { kind: 'recorded' })
    const said = toasts().find((t) => t.message.startsWith('Marked "Sample rent" paid'))
    expect(said?.message).toBe('Marked "Sample rent" paid. To undo it, open the bill.')
    expect(said?.action).toBeUndefined()
  })
})
