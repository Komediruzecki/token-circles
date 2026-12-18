/**
 * The redesigned Retirement page says in plain words when its assumptions or goals fail to load.
 *
 * Both banners go through describeFailure (core/loadFailure.ts), so a raw error message, an HTTP
 * status, a JSON body or a stack never reaches the screen. Each case below rejects the read with
 * the kind of error the client can throw and checks the banner holds a sentence, not the raw text.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../../shared/retirementSettings'
import { ApiError } from '../../core/apiError'
import type * as ApiModule from '../../core/api'
import type * as PageVisModule from '../../core/pageVisibility'

const mockApiGet = vi.fn()

vi.mock('../../core/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>()
  return {
    ...actual,
    apiGet: (...args: unknown[]) => mockApiGet(...args),
    apiPut: vi.fn(),
    apiDelete: vi.fn(),
    showToast: vi.fn(),
  }
})

vi.mock('../../core/pageVisibility', async (importOriginal) => {
  const actual = await importOriginal<typeof PageVisModule>()
  return {
    ...actual,
    refetchOnActive: (_page: string, _track: () => void, run: () => void) => {
      run()
    },
    usePageActive: () => () => true,
  }
})

import RetirementRedesign from '../retirementRedesign/RetirementRedesign'

/** Text that must never be shown: status codes, JSON, error class names, network jargon. */
const RAW = [
  'HTTP',
  '500',
  '{',
  '"error"',
  'internal',
  'Failed to fetch',
  'TypeError',
  'SyntaxError',
  'Unexpected token',
  'JSON',
  'D1_ERROR',
  'no such table',
  'ApiError',
  '    at ',
]

const FAILURES: Array<[string, () => Error]> = [
  [
    'a raw Error carrying a status and JSON body',
    () => new Error('HTTP 500: {"error":"internal"}'),
  ],
  ['a network TypeError', () => new TypeError('Failed to fetch')],
  [
    'a server ApiError with database text',
    () => new ApiError(500, 'D1_ERROR: no such table: retirement_settings'),
  ],
  ['an answer that is not JSON', () => new SyntaxError('Unexpected token < in JSON at position 0')],
]

let dispose: (() => void) | undefined

beforeEach(() => {
  document.body.innerHTML = ''
  mockApiGet.mockReset()
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.innerHTML = ''
})

function mount(): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(() => <RetirementRedesign />, host)
  return host
}

function expectPlain(text: string) {
  for (const raw of RAW) expect(text, `banner shows raw text "${raw}"`).not.toContain(raw)
  // Said once: "Could not load ...: This didn't load." used to say it twice.
  expect(text.match(/\bload/gi) ?? [], `"load" repeats in "${text}"`).toHaveLength(1)
}

describe('Retirement redesign load failures', () => {
  it.each(FAILURES)('assumptions banner is plain for %s', async (_name, makeError) => {
    mockApiGet.mockImplementation(async (url: string) => {
      if (url.includes('/api/retirement/settings')) throw makeError()
      return { goals: [] }
    })
    const host = mount()
    const banner = await vi.waitFor(() => {
      const el = host.querySelector('[data-test-id="retirement-settings-error"]')
      expect(el).not.toBeNull()
      return el!
    })
    const text = banner.textContent ?? ''
    expect(text).toContain("Your retirement assumptions didn't load.")
    // "Failed to fetch" is the connection: "…check your connection and try again."
    expect(text).toMatch(/try again/i)
    expectPlain(text)
  })

  it.each(FAILURES)('goals banner is plain for %s', async (_name, makeError) => {
    mockApiGet.mockImplementation(async (url: string) => {
      if (url.includes('/api/retirement/settings')) {
        return {
          settings: DEFAULT_SETTINGS,
          filled: [],
          missing: [],
          startMonth: '2026-12',
        }
      }
      throw makeError()
    })
    const host = mount()
    const banner = await vi.waitFor(() => {
      const el = host.querySelector('[data-test-id="retirement-goals-error"]')
      expect(el).not.toBeNull()
      return el!
    })
    const text = banner.textContent ?? ''
    expect(text).toContain("Your retirement goals didn't load.")
    expectPlain(text)
  })
})
