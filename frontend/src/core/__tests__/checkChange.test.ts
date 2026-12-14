/**
 * A change inside a checked period (L3 soft lock): the write is refused with 409 and
 * `anchor_check_changes`, the screen asks the question the refusal words, and only a yes sends the
 * write again with the confirmation (core/checkChange.ts). Invented figures only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ANCHOR_CHECK_CHANGES } from '../../../../shared/balanceAnchors'
import { ApiError, apiErrorFrom } from '../apiError'
import { withCheckChange } from '../checkChange'
import { acceptConfirm, confirmRequests, resolveConfirm } from '../confirmStore'

const QUESTION = 'This changes your 30 Nov 2026 check by 12.40. Change it anyway?'

function refusal(): ApiError {
  const error = new ApiError(409, QUESTION)
  error.code = ANCHOR_CHECK_CHANGES
  return error
}

/** The open question, once the helper has asked it. */
async function asked() {
  await vi.waitFor(() => {
    expect(confirmRequests()).toHaveLength(1)
  })
  return confirmRequests()[0]
}

afterEach(() => {
  for (const request of confirmRequests()) resolveConfirm(request.id, false)
})

describe('withCheckChange', () => {
  it('reads the code from the answer', async () => {
    const error = await apiErrorFrom(
      new Response(JSON.stringify({ error: QUESTION, code: ANCHOR_CHECK_CHANGES }), {
        status: 409,
        headers: { 'content-type': 'application/json' },
      })
    )
    expect({ status: error.status, code: error.code, message: error.message }).toEqual({
      status: 409,
      code: ANCHOR_CHECK_CHANGES,
      message: QUESTION,
    })
  })

  it('asks the refusal question, and on a yes sends the write again with the confirmation', async () => {
    const write = vi.fn(async (confirm: boolean) => {
      if (!confirm) throw refusal()
      return 'saved'
    })
    const done = withCheckChange(write)
    const question = await asked()
    expect(question).toMatchObject({
      title: 'Change a checked period?',
      message: QUESTION,
      confirmText: 'Change it anyway',
      cancelText: 'Keep my check',
    })
    await acceptConfirm(question.id)
    expect(await done).toEqual({ kept: false, value: 'saved' })
    expect(write.mock.calls).toEqual([[false], [true]])
  })

  it('writes nothing more on a no', async () => {
    const write = vi.fn(async (confirm: boolean) => {
      if (!confirm) throw refusal()
      return 'saved'
    })
    const done = withCheckChange(write)
    resolveConfirm((await asked()).id, false)
    expect(await done).toEqual({ kept: true })
    expect(write.mock.calls).toEqual([[false]])
  })

  it('asks nothing for any other refusal', async () => {
    const other = new ApiError(409, 'This transaction was changed on another device.')
    await expect(withCheckChange(() => Promise.reject(other))).rejects.toBe(other)
    expect(confirmRequests()).toEqual([])
  })
})
