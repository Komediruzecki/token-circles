/**
 * A finding's action runs a request the server named (shared/importPlan.ts excludeCategoryAction).
 * The page runs one kind only, Turn it on: PUT /api/categories/:id with exactly
 * `{ exclude_from_totals: true }`. Anything else is refused before a request goes out.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const apiPut = vi.fn(async () => ({}))
vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiPut: (...args: unknown[]) => apiPut(...(args as [])),
}))

const { isTurnOnAction, runFindingAction } = await import('../importFlow')
const { ApiError } = await import('../../../core/apiError')

const TURN_ON = {
  label: 'Turn it on',
  method: 'PUT' as const,
  path: '/api/categories/12',
  body: { exclude_from_totals: true },
}

beforeEach(() => apiPut.mockClear())

describe("a finding's action", () => {
  it('turns the category switch on through the category route', async () => {
    expect(isTurnOnAction(TURN_ON)).toBe(true)
    await runFindingAction(TURN_ON)
    expect(apiPut).toHaveBeenCalledTimes(1)
    expect(apiPut).toHaveBeenCalledWith('/api/categories/12', { exclude_from_totals: true })
  })

  it('refuses any other method, path or body, and sends nothing', async () => {
    const refused: unknown[] = [
      { ...TURN_ON, method: 'DELETE' },
      { ...TURN_ON, method: 'POST' },
      { ...TURN_ON, method: 'put' },
      { ...TURN_ON, path: '/api/categories/12/merge' },
      { ...TURN_ON, path: '/api/categories/' },
      { ...TURN_ON, path: '/api/categories/abc' },
      { ...TURN_ON, path: '/api/transactions/12' },
      { ...TURN_ON, path: '/api/categories/12?force=1' },
      { ...TURN_ON, path: 'https://example.invalid/api/categories/12' },
      { ...TURN_ON, path: '/api/../api/categories/12' },
      { ...TURN_ON, path: 12 },
      { ...TURN_ON, body: { exclude_from_totals: false } },
      { ...TURN_ON, body: { exclude_from_totals: 'true' } },
      { ...TURN_ON, body: { exclude_from_totals: true, name: 'Renamed' } },
      { ...TURN_ON, body: {} },
      { ...TURN_ON, body: [true] },
      { ...TURN_ON, body: null },
      { label: 'Turn it on' },
      null,
      'PUT /api/categories/12',
    ]
    for (const action of refused) {
      expect(isTurnOnAction(action), JSON.stringify(action)).toBe(false)
      const error = await runFindingAction(action as typeof TURN_ON).catch((err: unknown) => err)
      expect(error, JSON.stringify(action)).toBeInstanceOf(ApiError)
      expect((error as Error).message).toBe(
        'Nothing was changed: the Import page only turns on Exclude from totals & charts for a category.'
      )
    }
    expect(apiPut).not.toHaveBeenCalled()
  })
})
