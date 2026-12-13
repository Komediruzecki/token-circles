import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildFocusHash,
  buildTagHash,
  FOCUS_STORAGE_KEY,
  loadInitialFocus,
  parseFocusFromHash,
  persistFocus,
  persistTagHash,
} from '../dashboardFocus'

beforeEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '', '#dashboard')
})

describe('dashboardFocus', () => {
  it('parses valid focus presets from dashboard hashes and ignores other pages or bad values', () => {
    expect(parseFocusFromHash('#dashboard?focus=spending&tag=3')).toBe('spending')
    expect(parseFocusFromHash('#dashboard?focus=progress')).toBe('progress')
    expect(parseFocusFromHash('#dashboard?focus=unknown')).toBeNull()
    expect(parseFocusFromHash('#transactions?focus=spending')).toBeNull()
    expect(parseFocusFromHash('#dashboard')).toBeNull()
  })

  it('prefers URL focus over localStorage and falls back to overview', () => {
    expect(loadInitialFocus('#dashboard')).toBe('overview')
    localStorage.setItem(FOCUS_STORAGE_KEY, 'wealth')
    expect(loadInitialFocus('#dashboard')).toBe('wealth')
    expect(loadInitialFocus('#dashboard?focus=subscriptions&tag=3')).toBe('subscriptions')
  })

  it('preserves tag and period query parameters when updating focus or tag', () => {
    expect(buildFocusHash('#dashboard?tag=3&period=2026-09', 'spending')).toBe(
      '#dashboard?tag=3&period=2026-09&focus=spending'
    )
    expect(buildFocusHash('#dashboard?focus=spending&tag=3', 'overview')).toBe('#dashboard?tag=3')
    expect(buildTagHash('#dashboard?focus=spending&period=2026-09', 3)).toBe(
      '#dashboard?focus=spending&period=2026-09&tag=3'
    )
    expect(buildTagHash('#dashboard?focus=spending&tag=3', null)).toBe('#dashboard?focus=spending')
  })

  it('persists focus to localStorage and URL hash together', () => {
    window.history.replaceState(null, '', '#dashboard?tag=3')
    persistFocus('spending')
    expect(localStorage.getItem(FOCUS_STORAGE_KEY)).toBe('spending')
    expect(window.location.hash).toBe('#dashboard?tag=3&focus=spending')

    persistTagHash(null)
    expect(window.location.hash).toBe('#dashboard?focus=spending')
  })
})
