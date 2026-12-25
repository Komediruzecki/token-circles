/**
 * theme-init.js is a classic script, so every top-level `var` and function it declares lands on
 * `window`. A name that a browser already uses there (`screen`, `name`, `status`, `event`...) is
 * replaced by whatever the script stores in it, and code that reads the browser's object later
 * breaks: with `window.screen` set to a string or null, an accessibility checker that reads
 * `screen.orientation` throws. This runs the real file in a page's own global scope, once per
 * storage state it branches on, and requires every global the page had before to be the same
 * value afterwards.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the one path is resolved from
   __dirname. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const INIT = readFileSync(resolve(__dirname, '../../public/theme-init.js'), 'utf8')

type Storage = Record<string, string>

/**
 * A page with the script's inputs set, and the script run in that page's global scope: a frame of
 * its own, so each run starts from a window the script has never touched.
 */
function runInPage(stored: Storage | 'throws', hash = '') {
  const frame = document.createElement('iframe')
  document.body.append(frame)
  const win = frame.contentWindow as Window & typeof globalThis
  win.document.head.innerHTML = '<meta name="theme-color" content="">'
  if (hash) win.location.hash = hash
  win.matchMedia = ((q: string) => ({ matches: q.includes('light') })) as typeof win.matchMedia
  if (stored === 'throws') {
    Object.defineProperty(win, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('storage is blocked')
      },
    })
  } else {
    win.localStorage.clear()
    for (const [k, v] of Object.entries(stored)) win.localStorage.setItem(k, v)
  }
  const before = new Map<string, unknown>()
  for (const key of Object.getOwnPropertyNames(win)) {
    if (key === 'localStorage') continue
    before.set(key, (win as unknown as Record<string, unknown>)[key])
  }
  const screenBefore = win.screen
  win.eval(INIT)
  return { win, before, screenBefore }
}

afterEach(() => {
  for (const frame of document.querySelectorAll('iframe')) frame.remove()
  localStorage.clear()
})

const STATES: [string, Storage | 'throws', string?][] = [
  ['nothing stored', {}],
  ['a stored light theme', { 'finance-theme': 'light' }],
  ['a stored dark theme', { 'finance-theme': 'dark' }],
  ['a stored Dusk', { 'finance-theme': 'dusk' }],
  ['the app screen recorded', { 'finance-screen': 'app' }],
  ['the signed-out screen recorded', { 'finance-screen': 'signed-out' }],
  ['no record but a current profile', { currentProfileId: '1' }],
  ['local-first', { finance_storage_mode: 'serverless' }],
  ['the reset link', { 'finance-screen': 'app' }, '#reset-password?token=example'],
  ['storage that throws', 'throws'],
]

describe('theme-init.js leaves the browser globals alone', () => {
  for (const [label, stored, hash] of STATES) {
    it(`keeps window.screen the browser's Screen with ${label}`, () => {
      const { win, screenBefore } = runInPage(stored, hash)
      expect(win.document.documentElement.getAttribute('data-theme')).toMatch(
        /^(light|dark|dusk|patina)$/
      )
      expect(win.screen).toBe(screenBefore)
      expect(win.screen).toBeInstanceOf(win.Screen)
      expect(typeof win.screen.width).toBe('number')
    })

    it(`changes no global the page already had with ${label}`, () => {
      const { win, before } = runInPage(stored, hash)
      const changed = [...before].filter(
        ([key, value]) => !Object.is((win as unknown as Record<string, unknown>)[key], value)
      )
      expect(changed.map(([key]) => key)).toEqual([])
    })
  }
})
