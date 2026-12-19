/**
 * A cancelled dialog holds no unsaved input (round 3 of #894, finding 8). The Goals page makes its
 * goal form once, for the page, and Cancel only hides the dialog. A form holds start-up's reload
 * only while a field of it is on the page with input not yet saved (createForm), so once Cancel has
 * thrown what was typed away, nothing holds it.
 *
 * The harness is goalsRedesign/__tests__/goalsRedesignForm.test.tsx's. From the review's probe.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formsHoldInput } from '../../core/unsavedInput'
import type * as ApiModule from '../../core/api'
import type * as PageVisModule from '../../core/pageVisibility'

const mockApiHouseholdGet = vi.fn()

vi.mock('../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiHouseholdGet: (...args: unknown[]) => mockApiHouseholdGet(...args),
    apiPost: vi.fn(),
    apiPut: vi.fn(),
    apiDelete: vi.fn(),
    showToast: vi.fn(),
  }
})

vi.mock('../../core/pageVisibility', async (importOriginal) => {
  const actual = await importOriginal<typeof PageVisModule>()
  return {
    ...actual,
    gatedSource: (_page: string, source: () => unknown) => source,
    refetchOnActive: (_page: string, _track: () => void, run: () => void) => {
      run()
    },
    usePageActive: () => () => true,
  }
})

import GoalsRedesign from '../goalsRedesign/GoalsRedesign'

let dispose: (() => void) | undefined

beforeEach(() => {
  document.body.innerHTML = ''
  mockApiHouseholdGet.mockReset()
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.innerHTML = ''
})

describe('the goal dialog, typed in and cancelled', () => {
  it('holds no unsaved input once Cancel has thrown it away', async () => {
    mockApiHouseholdGet.mockImplementation(async () => [])
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(() => <GoalsRedesign />, host)

    let create: HTMLButtonElement | undefined
    await vi.waitFor(() => {
      create = Array.from(host.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Create your first goal'
      )
      expect(create).toBeDefined()
    })
    create!.click()
    const input = document.querySelector<HTMLInputElement>('[data-test-id="goals-form-name"]')!
    input.value = 'Sample trip'
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    expect(formsHoldInput(), 'typing marks the form').toBe(true)

    const cancel = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Cancel'
    )!
    cancel.click()
    await vi.waitFor(() => {
      expect(document.querySelector('[data-test-id="goals-form-name"]')).toBeNull()
    })

    expect(formsHoldInput(), 'nothing typed is left to lose').toBe(false)
  })
})
