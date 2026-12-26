/**
 * A phone's keyboard, which no browser here draws. It does what an iPhone's does, the strictest there is: it
 * comes up for a field that is tapped, for one that takes the focus while a tap is being dealt with, or while
 * it is up already, and for no field that asks for no keys (`inputmode="none"`). It goes as the focus leaves
 * the fields. It takes a moment to come, and then the visual viewport is that much lower. Nothing else is told.
 */
import type { Page } from '@playwright/test'

/** Before the page is opened. `height` is what the keyboard takes, px. */
export async function withKeys(page: Page, height: number): Promise<void> {
  await page.addInitScript((KEYS) => {
    const view = window.visualViewport
    if (!view || window.top !== window) return
    const own = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height')
    /** It has been asked for, and it stands there. */
    let up = false
    let stands = false
    let tap: Event | undefined
    Object.defineProperty(view, 'height', {
      get: () => (own?.get?.call(view) as number) - (stands ? KEYS : 0),
    })
    const takesKeys = (el: Element | null) =>
      el instanceof HTMLElement &&
      el.matches('textarea, input:not([type="checkbox"], [type="radio"], [type="range"])') &&
      el.getAttribute('inputmode') !== 'none'
    const set = (now: boolean) => {
      if (now === up) return
      up = now
      setTimeout(() => {
        if (stands === up) return
        stands = up
        view.dispatchEvent(new Event('resize'))
      }, 250)
      document.documentElement.toggleAttribute('data-keys-up', up)
    }
    window.addEventListener(
      'click',
      (event) => {
        tap = event
        // The finger is on the field itself, which has the focus since it came down.
        if (event.target === document.activeElement && takesKeys(document.activeElement)) set(true)
      },
      true
    )
    window.addEventListener(
      'focusin',
      (event) => {
        // An event has a phase only while it is being dealt with.
        const now = up || (tap !== undefined && tap.eventPhase !== Event.NONE)
        if (!now || !takesKeys(event.target as Element)) return
        setTimeout(() => {
          if (takesKeys(document.activeElement)) set(true)
        })
      },
      true
    )
    window.addEventListener(
      'focusout',
      () => {
        setTimeout(() => {
          if (!takesKeys(document.activeElement)) set(false)
        })
      },
      true
    )
  }, height)
}

/** Whether the keyboard has been asked for. */
export const keysUp = (page: Page) =>
  page.evaluate(() => document.documentElement.hasAttribute('data-keys-up'))

/** The px left over it. */
export const room = (page: Page) => page.evaluate(() => window.visualViewport?.height ?? 0)
