/**
 * The theme in use: applying it, following the device while none is chosen, and the colours charts
 * take from it. The themes are in core/themes.ts and styles/themes/ (themes/README.md), the rule for
 * the first paint in core/screenTheme.ts, and the choice made in Settings, which the account keeps,
 * in core/themeChoice.ts.
 */
import {
  LINK_THEME_KEY,
  recordedScreen,
  stampTheme,
  storedTheme,
  systemLight,
  THEME_KEY,
  themeFor,
} from './screenTheme'
import { schemeOf } from './themes'
import type { ThemeId } from './themes'

export { THEMES } from './themes'

export class ThemeStore {
  /** Whether the theme on the page is a dark one. */
  isDark(): boolean {
    return schemeOf(document.documentElement.getAttribute('data-theme')) === 'dark'
  }

  /** Choose a theme on this device: stored, and applied. */
  setTheme(theme: ThemeId): void {
    sessionStorage.removeItem(LINK_THEME_KEY)
    localStorage.setItem(THEME_KEY, theme)
    this.applyTheme(theme)
  }

  /** Take the choice away: light or dark again, as the device is set, and following it from here. */
  followDevice(): void {
    sessionStorage.removeItem(LINK_THEME_KEY)
    localStorage.removeItem(THEME_KEY)
    this.applyTheme(this.resolveTheme())
  }

  /**
   * The theme to use: the one chosen, or the screen's rule (core/screenTheme.ts), so a signed-out
   * screen stays dark whatever the system says, and the app follows the system.
   */
  private resolveTheme(): ThemeId {
    return themeFor(storedTheme(), recordedScreen(), systemLight())
  }

  /**
   * Put a theme on the page WITHOUT recording it as the user's choice.
   *
   * The distinction matters: `setTheme` persists, and persistence is what "following the system"
   * must never do. Applying the system preference through `setTheme` would write that value to
   * storage, so the very next `resolveTheme()` would read it back as an explicit choice: the theme
   * would track the OS exactly once and then be pinned forever, silently converting "follow my
   * system" into "stay light" (or dark).
   */
  private applyTheme(theme: ThemeId): void {
    stampTheme(theme)
  }

  /**
   * Apply the theme chosen, or the device's, and follow the device for as long as none is chosen.
   */
  init(): void {
    this.applyTheme(this.resolveTheme())

    // Follow system changes, but only while no theme is chosen, and only by applying, never by
    // persisting (see applyTheme).
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    if (!mq.addEventListener) return
    mq.addEventListener('change', () => {
      if (storedTheme() !== null) return
      // Through the screen's rule, not the raw system: after a sign-out in this tab the sign-in
      // screen stays dark when the OS turns light.
      this.applyTheme(this.resolveTheme())
    })
  }

  /**
   * Get chart colors based on current theme. Colors come from the active
   * theme's CSS tokens so charts always match the surface they sit on.
   */
  getChartColors() {
    const cs = window.getComputedStyle(document.documentElement)
    const token = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback
    const alpha = (hex: string, a: number) => {
      const m = /^#([0-9a-f]{6})$/i.exec(hex)
      if (!m) return hex
      const n = parseInt(m[1], 16)
      return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
    }
    const primary = token('--primary', '#6e9bff')
    const income = token('--income', '#7dffb0')
    const expense = token('--expense', '#ff9d9d')
    return {
      income,
      expense,
      transfer: token('--transfer', '#93b4ff'),
      primary,
      incomeBg: alpha(income, 0.12),
      expenseBg: alpha(expense, 0.12),
      primaryBg: token('--chart-primary-bg', 'rgba(110,155,255,.12)'),
      grid: token('--chart-grid', this.isDark() ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.06)'),
      text: token('--text', '#eaf0ff'),
      textSecondary: token('--text-secondary', '#9fb0d6'),
      border: token('--border', '#26324f'),
      legend: token('--text', '#eaf0ff'),
    }
  }
}

// Export singleton instance
export const theme = new ThemeStore()

// Initialize theme on load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    theme.init()
  })
} else {
  theme.init()
}
