/**
 * A stack overflow on a phone, as Copy details reports it (maff's iPhone, 19 Dec 2026, build
 * 5.17.6-1011-g786bb277).
 *
 * The report kept the first 25 lines of the stack and folded only runs of one repeated frame. That
 * overflow's stack repeats a pair of frames, Solid's runUpdates and completeUpdates, so nothing
 * folded and the 25 lines were all near its top: they could not say what started it. The error on
 * screen was also not the first one. Its stack starts in Solid's runErrors: a second overflow,
 * raised while the first was being handed to an error boundary. The first error's stack is the one
 * that says which code was running when the stack ran out.
 *
 * So the report folds a repeating block of any length, keeps both ends of a long stack, and adds
 * the first error the crash handling met. The page asks for 5000 frames of each stack before
 * anything else runs: V8 keeps 10 and WebKit 100.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JSX } from 'solid-js'
import type * as BoundaryModule from '../ErrorBoundary'

const at = (name: string, column: number, file = 'index-Sample1') =>
  `${name}@https://app.example.invalid/assets/${file}.js:2:${String(column)}`

/** The overflow's innermost frames, as WebKit wrote them in that report. */
const TOP = [
  at('Fe', 10996),
  at('fn', 11112),
  at('Se', 7321),
  at('xe', 7100),
  at('we', 8490),
  at('Oe', 9408),
  at('Te', 8651),
]
/** Solid's nested updates: completeUpdates calls runUpdates, which calls completeUpdates. */
const CYCLE = [at('Ee', 9258), at('Te', 8663)]
/** What started it, at the bottom: invented frames of a page chunk. */
const BOTTOM = [
  at('measureRows', 2048, 'SamplePage-Sample2'),
  at('onFrame', 4096, 'SamplePage-Sample2'),
  at('', 400),
]

/** 5,000 lines: the top, 2,495 turns of the cycle, and the bottom. */
function overflowStack(message: string): string {
  const lines = [...TOP]
  for (let turn = 0; turn < 2495; turn++) lines.push(...CYCLE)
  lines.push(...BOTTOM)
  expect(lines).toHaveLength(5000)
  return [`RangeError: ${message}`, ...lines].join('\n')
}

function overflow(message = 'Maximum call stack size exceeded.'): RangeError {
  const error = new RangeError(message)
  error.stack = overflowStack(message)
  return error
}

describe('stackOf', () => {
  it('folds a repeating pair of frames and keeps the bottom of a 5,000-line stack', async () => {
    const { stackOf } = await import('../ErrorBoundary')
    const lines = stackOf(overflow()).split('\n')

    expect(lines.length).toBeLessThanOrEqual(31)
    expect(lines.slice(0, TOP.length)).toEqual(TOP)
    expect(lines.filter((line) => line === CYCLE[0])).toHaveLength(1)
    expect(lines).toContain('… the 2 lines above, 2494 more times')
    for (const frame of BOTTOM) expect(lines).toContain(frame)
  })

  it('keeps the first 15 and the last 15 lines of a long stack, and says how many it left out', async () => {
    const { stackOf } = await import('../ErrorBoundary')
    const frames = Array.from({ length: 100 }, (_, i) => at(`step${String(i)}`, i + 1))
    const error = new Error('Sample failure')
    error.stack = ['Error: Sample failure', ...frames].join('\n')

    const lines = stackOf(error).split('\n')

    expect(lines).toEqual([...frames.slice(0, 15), '… 70 lines skipped', ...frames.slice(85)])
  })
})

describe('Copy details, after a second error', () => {
  let host: HTMLDivElement | undefined
  let dispose: (() => void) | undefined
  const writeText = vi.fn(async (_text: string) => {})

  beforeEach(() => {
    writeText.mockClear()
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
  })

  afterEach(() => {
    dispose?.()
    dispose = undefined
    host?.remove()
  })

  type Boundary = typeof BoundaryModule

  /** The crash screen's own boundary around `page`, from a fresh module: no error met before. */
  async function mount(page: (boundary: Boundary) => JSX.Element) {
    vi.resetModules()
    const boundary = await import('../ErrorBoundary')
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <boundary.ErrorBoundary>{page(boundary)}</boundary.ErrorBoundary>, host)
  }

  async function copied(): Promise<string> {
    const button = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Copy details'
    )
    expect(button, 'the crash screen offers Copy details').toBeDefined()
    button!.click()
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1)
    })
    return writeText.mock.calls[0]![0]
  }

  it('shows the first error the page boundary met, with both ends of its stack', async () => {
    // The page's boundary takes the first overflow; handing it on overflows again, and that second
    // error is the one the crash screen shows.
    await mount(({ CaughtBoundary }) => (
      <CaughtBoundary
        fallback={() => {
          throw overflow('Maximum call stack size exceeded (second).')
        }}
      >
        {(() => {
          throw overflow('Maximum call stack size exceeded (first).')
        })()}
      </CaughtBoundary>
    ))

    const report = await copied()
    expect(report).toContain('Error: RangeError: Maximum call stack size exceeded (second).')
    expect(report).toContain('First error: RangeError: Maximum call stack size exceeded (first).')
    const first = report.slice(report.indexOf('First error:'))
    expect(first).toContain(TOP[0])
    for (const frame of BOTTOM) expect(first).toContain(frame)
  })

  it('shows the first error when a later one reaches the window', async () => {
    await mount(() => {
      throw overflow('Maximum call stack size exceeded (first).')
    })
    const later = new RangeError('Maximum call stack size exceeded (later).')
    window.dispatchEvent(new ErrorEvent('error', { error: later, message: later.message }))

    const report = await copied()
    expect(report).toContain('Error: RangeError: Maximum call stack size exceeded (later).')
    expect(report).toContain('First error: RangeError: Maximum call stack size exceeded (first).')
  })

  it('names one error once when it is the only one', async () => {
    await mount(() => {
      throw overflow()
    })

    const report = await copied()
    expect(report).toContain('Error: RangeError: Maximum call stack size exceeded.')
    expect(report).not.toContain('First error:')
  })
})

describe('the page', () => {
  it('asks for 5000 frames of each stack before its scripts run', () => {
    const html = readFileSync(resolve(import.meta.dirname, '../../../index.html'), 'utf8')
    const app = html.indexOf('<script src="/src/index.tsx" type="module">')
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    const asking = inline.find((script) => /Error\.stackTraceLimit\s*=\s*5000\b/.test(script[1]!))

    expect(app).toBeGreaterThan(0)
    expect(asking, 'an inline script sets Error.stackTraceLimit to 5000').toBeDefined()
    expect(asking!.index).toBeLessThan(app)
    // The first script that runs is the theme stamp, which neither throws nor recurses: the limit
    // is set in the next one, ahead of everything that can.
    const firstScript = html.indexOf('<script')
    expect(html.slice(firstScript, firstScript + 40)).toContain('theme-init.js')
    expect(html.indexOf('<script', firstScript + 1)).toBe(asking!.index)
  })
})
