import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { THEME_KEY } from '../../../core/screenTheme'
import { saveJarDraft } from '../../inTheJar/draft'
import { jarInputFromPreset } from '../../inTheJar/presets'
import { saveDraft } from '../../whereItWent/draft'
import { cardInputFromPreset } from '../../whereItWent/presets'
import { LookSwitch } from '../LookSwitch'

let dispose: (() => void) | undefined
let host: HTMLDivElement | undefined

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  document.documentElement.setAttribute('data-theme', 'dark')
  document.documentElement.setAttribute('data-scheme', 'dark')
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  host = undefined
  localStorage.clear()
  sessionStorage.clear()
})

function mountSwitch(prefix = 'jar'): HTMLDivElement {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <LookSwitch testIdPrefix={prefix} />, host)
  return host
}

describe('LookSwitch', () => {
  it('renders four radios and follows data-theme on html', async () => {
    const root = mountSwitch('jar')
    const group = root.querySelector('[role="radiogroup"][aria-label="Look"]')
    expect(group).toBeTruthy()
    const radios = [...root.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
    expect(radios.map((r) => r.textContent)).toEqual(['Dark', 'Dusk', 'Patina', 'Patina light'])
    expect(radios.map((r) => r.getAttribute('data-test-id'))).toEqual([
      'jar-theme-dark',
      'jar-theme-dusk',
      'jar-theme-patina',
      'jar-theme-light',
    ])
    expect(radios[0]!.getAttribute('aria-checked')).toBe('true')

    document.documentElement.setAttribute('data-theme', 'patina')
    await Promise.resolve()
    expect(radios[2]!.getAttribute('aria-checked')).toBe('true')
    expect(radios[0]!.getAttribute('aria-checked')).toBe('false')
  })

  it('moves with arrow keys and stores finance-theme on press', async () => {
    const root = mountSwitch('wiw')
    const group = root.querySelector<HTMLElement>('[role="radiogroup"]')!
    const darkBtn = root.querySelector<HTMLButtonElement>('[data-test-id="wiw-theme-dark"]')!
    const duskBtn = root.querySelector<HTMLButtonElement>('[data-test-id="wiw-theme-dusk"]')!
    const lightBtn = root.querySelector<HTMLButtonElement>('[data-test-id="wiw-theme-light"]')!

    darkBtn.focus()
    group.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await Promise.resolve()
    expect(document.documentElement.getAttribute('data-theme')).toBe('dusk')
    expect(localStorage.getItem(THEME_KEY)).toBe('dusk')
    expect(duskBtn.getAttribute('aria-checked')).toBe('true')

    lightBtn.click()
    await Promise.resolve()
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
    expect(lightBtn.getAttribute('aria-checked')).toBe('true')
  })

  it('writes no theme field into either public-card draft', () => {
    saveJarDraft(jarInputFromPreset('six-years'))
    const rawJar = sessionStorage.getItem('tc-in-the-jar')
    expect(rawJar).toBeTruthy()
    expect(JSON.parse(rawJar!) as Record<string, unknown>).not.toHaveProperty('theme')

    saveDraft(cardInputFromPreset('balanced'))
    const rawWiw = sessionStorage.getItem('tc-where-it-went')
    expect(rawWiw).toBeTruthy()
    expect(JSON.parse(rawWiw!) as Record<string, unknown>).not.toHaveProperty('theme')
  })
})
