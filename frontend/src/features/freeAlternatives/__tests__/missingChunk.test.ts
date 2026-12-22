/**
 * The list's chunk does not load: offline before its first use, or gone after a deploy. The sheet
 * goes without its row, and the page is not reloaded for it, which would lose what is typed in the
 * bill editor.
 */
import { createRoot } from 'solid-js'
import { expect, it, vi } from 'vitest'
import { holdChunkReload } from '../../../core/bootRecovery'
import { createFreeAlternatives } from '../createFreeAlternatives'

vi.mock('../../../core/bootRecovery', () => ({ holdChunkReload: vi.fn() }))
vi.mock('../FreeAlternativesList', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

it('gives no row, and holds the failure back from a reload', async () => {
  const { alternatives, dispose } = createRoot((dispose) => ({
    alternatives: createFreeAlternatives(() => ({
      id: 1,
      name: 'Dropbox',
      amount: 11.99,
      paused: false,
    })),
    dispose,
  }))
  const request = vi.mocked(holdChunkReload).mock.calls[0]![0]
  await expect(request).rejects.toThrow()
  await Promise.resolve()
  expect(alternatives.answers()).toBeNull()
  alternatives.show()
  expect(alternatives.shown()).toBe(false)
  dispose()
})
