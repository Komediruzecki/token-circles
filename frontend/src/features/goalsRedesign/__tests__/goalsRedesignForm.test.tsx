/**
 * The redesigned Goals page's goal dialog caps the name at the length both runtimes accept
 * (GOAL_NAME_MAX in shared/goalSchema.ts), and a goal card keeps the full name in its title so a
 * name clamped by CSS can still be read.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GOAL_NAME_MAX } from '../../../../../shared/goalSchema'
import type * as ApiModule from '../../../core/api'
import type * as PageVisModule from '../../../core/pageVisibility'

const mockApiHouseholdGet = vi.fn()

vi.mock('../../../core/api', async (importOriginal) => {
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

vi.mock('../../../core/pageVisibility', async (importOriginal) => {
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

import GoalsRedesign from '../GoalsRedesign'

// 200 characters with no space to break on: an invented name.
const LONG_NAME = 'Sailboat'.repeat(25)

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

function mount(goals: unknown[]): HTMLDivElement {
  mockApiHouseholdGet.mockImplementation(async (url: string) =>
    url.includes('/api/savings-goals') ? goals : []
  )
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(() => <GoalsRedesign />, host)
  return host
}

describe('GoalsRedesign goal name', () => {
  it('caps the name input of a new goal at GOAL_NAME_MAX characters', async () => {
    const host = mount([])
    let create: HTMLButtonElement | undefined
    await vi.waitFor(() => {
      create = Array.from(host.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Create your first goal'
      )
      expect(create).toBeDefined()
    })
    create!.click()
    const input = document.querySelector<HTMLInputElement>('[data-test-id="goals-form-name"]')
    expect(input).not.toBeNull()
    expect(GOAL_NAME_MAX).toBe(100)
    expect(input!.maxLength).toBe(GOAL_NAME_MAX)
  })

  it('caps the name input when editing, and the card title carries the full name', async () => {
    const host = mount([
      {
        id: 9,
        name: LONG_NAME,
        target_amount: 4000,
        current_amount: 500,
        monthly_contribution: 250,
        deadline: null,
        profile_id: 1,
        created_at: '2026-01-01',
      },
    ])
    let title: HTMLElement | null = null
    await vi.waitFor(() => {
      title = host.querySelector<HTMLElement>('[data-test-id="goal-name"]')
      expect(title).not.toBeNull()
    })
    expect(title!.getAttribute('title')).toBe(LONG_NAME)

    host.querySelector<HTMLButtonElement>(`[aria-label="Edit ${LONG_NAME}"]`)!.click()
    const input = document.querySelector<HTMLInputElement>('[data-test-id="goals-form-name"]')
    expect(input!.maxLength).toBe(GOAL_NAME_MAX)
    // A goal stored under older rules keeps its longer name in the field: the cap limits typing.
    expect(input!.value).toBe(LONG_NAME)
  })
})
