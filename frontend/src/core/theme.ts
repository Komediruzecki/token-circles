/**
 * Theme module — registry-based theme switching.
 *
 * Every theme is a CSS file in src/styles/themes/ that defines the full
 * token contract under [data-theme='<id>'] (see themes/README.md). To add
 * a theme: create the CSS file, import it from styles/index.css, and add
 * an entry to THEMES below — the Settings toggle and persistence pick it
 * up from the registry.
 */

import { lookById, LOOKS } from './looks'
import { recordedScreen, themeFor } from './screenTheme'

const THEME_STORAGE_KEY = 'finance-theme'

export interface ThemeDefinition {
  id: string
  label: string
  /** Base scheme, used for scheme-dependent fallbacks (charts, toggles). */
  scheme: 'light' | 'dark'
}

export const THEMES: ThemeDefinition[] = [
  ...LOOKS.map(({ id, label, scheme }) => ({ id, label, scheme })),
  { id: 'dark', label: 'Orbit (dark)', scheme: 'dark' },
  { id: 'light', label: 'Dawn (light)', scheme: 'light' },
]

/**
 * Classes that re-ground a theme for the part of the page under them, in styles/themes/: the
 * deck that Analytics and Portfolio sit in. Something rendered away from its place, like an
 * InfoTip's panel at the end of the page, takes these along to keep that part's tokens.
 */
export const THEME_SCOPES = ['instrument-deck'] as const

const DEFAULT_THEME = 'dark'

export type Theme = string

/**
 * Point <meta name="theme-color"> at the active theme's page background.
 *
 * iOS tints the standalone status bar with this colour, so a theme switch that does not update it
 * leaves a strip of the *other* theme above the app — the light theme under a dark navy bar. Read
 * from the live computed `--bg` rather than a table, so a theme that changes its background only
 * has to change it in one place. public/theme-init.js carries the same two values as literals for
 * the pre-paint stamp, because no stylesheet has loaded that early; a test pins them together.
 */
function syncStatusBarColor(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) return
  const bg = window.getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
  if (bg) meta.setAttribute('content', bg)
}

/**
 * Theme store - handles theme state and CSS variable updates
 */
export class ThemeStore {
  private currentTheme: Theme = DEFAULT_THEME

  /**
   * Check if the active theme is dark-schemed
   */
  isDark(): boolean {
    const active = document.documentElement.getAttribute('data-theme') ?? this.currentTheme
    return (THEMES.find((t) => t.id === active)?.scheme ?? 'dark') === 'dark'
  }

  /**
   * Get current theme
   */
  getTheme(): Theme {
    return this.currentTheme
  }

  /**
   * List registered themes (for settings UIs)
   */
  getThemes(): ThemeDefinition[] {
    return THEMES
  }

  /**
   * Set theme by registry id (unknown ids fall back to the default)
   */
  setTheme(theme: Theme): void {
    const resolved = THEMES.some((t) => t.id === theme) ? theme : DEFAULT_THEME
    localStorage.setItem(THEME_STORAGE_KEY, resolved)
    this.applyTheme(resolved)
  }

  /**
   * Toggle between the dark and light base themes
   */
  toggle(): void {
    const newTheme = this.isDark() ? 'light' : 'dark'
    this.setTheme(newTheme)
  }

  /**
   * Read the system color-scheme preference.
   * Returns undefined when matchMedia is unavailable.
   */
  private systemPrefers(): 'light' | 'dark' | undefined {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  }

  /**
   * Resolve the effective theme, respecting user choice over system preference.
   */
  private resolveTheme(): Theme {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    if (saved && THEMES.some((t) => t.id === saved)) return saved
    // No choice stored: the screen's rule (core/screenTheme.ts), so a signed-out screen stays dark
    // whatever the system says, and the app follows the system.
    return themeFor(null, recordedScreen(), this.systemPrefers() === 'light')
  }

  /**
   * Apply a theme to the document WITHOUT recording it as the user's choice.
   *
   * The distinction matters: `setTheme` persists, and persistence is what "following the system"
   * must never do. Applying the system preference through `setTheme` would write that value to
   * storage, so the very next `resolveTheme()` would read it back as an explicit choice — the
   * theme would track the OS exactly once and then be pinned forever, silently converting
   * "follow my system" into "stay light" (or dark).
   */
  private applyTheme(theme: Theme): void {
    const resolved = THEMES.some((t) => t.id === theme) ? theme : DEFAULT_THEME
    this.currentTheme = resolved
    const look = lookById(resolved)
    document.documentElement.setAttribute('data-theme', look?.scheme ?? resolved)
    if (look) document.documentElement.setAttribute('data-look', look.id)
    else document.documentElement.removeAttribute('data-look')
    syncStatusBarColor()
    this.refreshCharts()
  }

  /** True when the user has pinned a theme, which system changes must not override. */
  private hasExplicitChoice(): boolean {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    return Boolean(saved && THEMES.some((t) => t.id === saved))
  }

  /**
   * Initialize theme, respecting: 1) explicit user choice, 2) system preference, 3) dark default.
   * Also follows live system-preference changes for as long as no explicit choice is stored.
   */
  init(): void {
    this.applyTheme(this.resolveTheme())

    // Follow system changes — but only while the user hasn't pinned a theme, and only by applying,
    // never by persisting (see applyTheme).
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    if (!mq.addEventListener) return
    mq.addEventListener('change', () => {
      if (this.hasExplicitChoice()) return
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

  /**
   * Refresh charts after theme change
   * This is a placeholder - actual implementation would call chart refresh methods
   */
  private refreshCharts(): void {
    // Called when theme changes to refresh charts
    // Implementation would depend on which charts are loaded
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
