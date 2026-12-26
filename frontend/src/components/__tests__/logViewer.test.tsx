// @vitest-environment jsdom
/** The log in Settings: its counts and levels are readable in every theme, its times are ours. */
import { render } from 'solid-js/web'
import { afterEach, expect, it, vi } from 'vitest'
import { colour, contrast, ruleIn, THEMED } from '../../__tests__/themeCss'
import { LogViewer } from '../LogViewer'
import css from '../LogViewer.module.css'

const LEVELS = ['error', 'warn', 'info', 'debug'] as const

vi.mock('../../core/logger', () => ({
  logger: {
    getLogs: () =>
      ['error', 'warn', 'info', 'debug'].map((level) => ({
        timestamp: new Date(2026, 10, 4, 15, 8, 9).toISOString(),
        level,
        component: 'Example',
        message: 'An example line',
      })),
    getStats: () => ({ total: 4, errors: 1, warnings: 1, last24h: 4, last7d: 4 }),
  },
}))
vi.mock('../../core/api', () => ({ toast: vi.fn() }))

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  document.body.replaceChildren()
})

it('marks an error and writes the time on 24 hours', () => {
  dispose = render(() => <LogViewer />, document.body)
  const rows = [...document.querySelectorAll(`.${css.row}`)]
  expect(rows).toHaveLength(LEVELS.length)
  expect(rows.map((row) => row.classList.contains(css.rowError))).toEqual([
    true,
    false,
    false,
    false,
  ])
  expect(rows.map((row) => row.querySelector(`.${css.timeText}`)?.textContent)).toEqual(
    LEVELS.map(() => '15:08:09')
  )
})

it.each(THEMED)('counts and levels stand out 4.5 to 1 in $id', ({ tokens }) => {
  const sheet = 'components/LogViewer.module.css'
  const token = (selector: string, property: string) =>
    ruleIn(sheet, selector).split(`\n  ${property}: var(`)[1].split(')')[0]
  for (const badge of ['.badgeError', '.badgeWarn', '.badgeInfo', '.badgeDebug']) {
    const ratio = contrast(tokens, token(badge, 'color'), token(badge, 'background'))
    expect(ratio, badge).toBeGreaterThanOrEqual(4.5)
  }
  for (const count of ['.statValueError', '.statValueWarn']) {
    expect(contrast(tokens, token(count, 'color'), '--card-bg'), count).toBeGreaterThanOrEqual(4.5)
  }
  expect(() => colour(tokens, token('.rowError', 'background'))).not.toThrow()
})
