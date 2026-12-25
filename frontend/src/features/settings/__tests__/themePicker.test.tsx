/**
 * The theme picker in Settings, Appearance: four themes and Match device, as real radio buttons, so
 * the arrow keys and a screen reader work as they do on any form.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { groundIsDrawn } from '../../../core/ground'
import { theme } from '../../../core/theme'
import { chooseTheme } from '../../../core/themeChoice'
import ThemePicker from '../ThemePicker'

const KEY = 'finance-theme'
const root = document.documentElement

let host: HTMLElement
let dispose: () => void
let lightDevice: boolean

beforeEach(() => {
  lightDevice = false
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('light') && lightDevice,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  localStorage.clear()
  theme.init()
  chooseTheme('dark')
  host = document.createElement('div')
  document.body.append(host)
  dispose = render(() => <ThemePicker />, host)
})

afterEach(() => {
  dispose()
  host.remove()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'startViewTransition')
})

const radio = (choice: string) =>
  host.querySelector<HTMLInputElement>(`[data-test-id="theme-${choice}"] input`)!

describe('the theme picker', () => {
  it('offers four themes and Match device, each named, under one heading', () => {
    expect(host.querySelector('legend')?.textContent).toBe('Theme')
    expect([...host.querySelectorAll('label')].map((label) => label.textContent)).toEqual([
      'Dark',
      'Dusk',
      'Patina',
      'Patina light',
      'Match device',
    ])
    expect([...host.querySelectorAll('input')].map((one) => [one.type, one.name])).toEqual(
      Array.from({ length: 5 }, () => ['radio', 'theme'])
    )
    expect(radio('dark').checked).toBe(true)
  })

  it('draws each picture in the colours of its own theme', () => {
    const themes = (choice: string) =>
      [...host.querySelectorAll(`[data-test-id="theme-${choice}"] [data-theme]`)].map((picture) =>
        picture.getAttribute('data-theme')
      )
    expect(themes('dusk')).toEqual(['dusk'])
    expect(themes('device')).toEqual(['dark', 'light'])
  })

  it('puts the theme on the page and keeps it', () => {
    radio('patina').click()
    expect(root.getAttribute('data-theme')).toBe('patina')
    expect(root.getAttribute('data-scheme')).toBe('dark')
    expect(localStorage.getItem(KEY)).toBe('patina')
    expect(radio('patina').checked).toBe(true)
  })

  it('goes back to the device with Match device, light on a light one', () => {
    radio('dusk').click()
    lightDevice = true
    radio('device').click()
    expect(root.getAttribute('data-theme')).toBe('light')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('opens the theme over the page from a press, and changes at once from the keyboard', async () => {
    const start = vi.fn((update: () => void) => {
      update()
      return { ready: Promise.reject(new Error('skipped')), finished: Promise.resolve() }
    })
    Object.defineProperty(document, 'startViewTransition', { value: start, configurable: true })
    const picker = host.querySelector('fieldset')!

    picker.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    radio('dusk').click()
    await vi.waitFor(() => {
      expect(root.getAttribute('data-theme')).toBe('dusk')
    })
    expect(start).toHaveBeenCalledOnce()

    picker.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    radio('patina').click()
    expect(root.getAttribute('data-theme')).toBe('patina')
    expect(start).toHaveBeenCalledOnce()
    // The page is left as it was: no class or variable of the circle stays behind.
    await vi.waitFor(() => {
      expect(root.classList.contains('theme-opening')).toBe(false)
    })
    expect(root.style.getPropertyValue('--from-x')).toBe('')
  })

  it('keeps the last of two quick choices, also when that is the theme on the page', async () => {
    const start = vi.fn((update: () => void) => {
      update()
      return { ready: Promise.resolve(), finished: Promise.resolve() }
    })
    Object.defineProperty(document, 'startViewTransition', { value: start, configurable: true })
    // A ground that takes its time to make the new theme's picture ready.
    let picture = () => {}
    const gone = groundIsDrawn({
      prepare: () =>
        new Promise((resolve) => {
          picture = resolve
        }),
      swap: () => {},
      look: () => {},
      dialog: () => {},
    })
    const press = (choice: string) => {
      radio(choice).dispatchEvent(new Event('pointerdown', { bubbles: true }))
      radio(choice).click()
    }
    press('dusk')
    press('dark')
    picture()
    await new Promise((resolve) => setTimeout(resolve))
    expect(root.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem(KEY)).toBe('dark')
    expect(start).not.toHaveBeenCalled()
    gone()
  })
})
