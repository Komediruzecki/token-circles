/**
 * The colour of an installed app's status bar follows the theme (core/screenTheme.ts), also after a
 * page that had a look of its own, the public cards, gives it back.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { restoreScreenTheme, stampTheme } from '../screenTheme'

const root = document.documentElement
let sheet: HTMLStyleElement
let meta: HTMLMetaElement

beforeEach(() => {
  localStorage.clear()
  sheet = document.createElement('style')
  sheet.textContent = `
    [data-theme='dark'] { --bg: #010203; }
    [data-theme='patina'] { --bg: #040506; }`
  meta = document.createElement('meta')
  meta.name = 'theme-color'
  document.head.append(sheet, meta)
  root.removeAttribute('data-theme')
  root.removeAttribute('data-scheme')
})

afterEach(() => {
  sheet.remove()
  meta.remove()
})

describe('the colour at the top of the page', () => {
  it('is the top of the theme that was put on it', () => {
    stampTheme('dark')
    expect(meta.content).toBe('#010203')
    stampTheme('patina')
    expect(meta.content).toBe('#040506')
  })

  it('comes back after a page with a colour of its own, under the same theme too', () => {
    localStorage.setItem('finance-theme', 'patina')
    stampTheme('patina')
    meta.content = '#f0efeb'
    restoreScreenTheme()
    expect(root.getAttribute('data-theme')).toBe('patina')
    expect(meta.content).toBe('#040506')
  })
})
