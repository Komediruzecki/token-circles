/**
 * Settings' five sections and API access subview (core/settingsStore.ts): which show in which
 * storage mode, and where every name a link or a component has used, old ones included, opens.
 */
import { describe, expect, it } from 'vitest'
import { isTabVisible, isViewVisible, resolveSettingsRequest } from '../settingsStore'
import type { SettingsTab } from '../settingsStore'

const ALWAYS: SettingsTab[] = ['general', 'household', 'data']

describe('Settings sections', () => {
  it('shows Account and Billing only with a cloud account', () => {
    expect(isTabVisible('account', 'serverless')).toBe(false)
    expect(isTabVisible('account', 'self-hosted')).toBe(true)
    expect(isTabVisible('billing', 'serverless')).toBe(false)
    expect(isTabVisible('billing', 'self-hosted')).toBe(true)
  })

  it('shows the other three in both modes', () => {
    for (const tab of ALWAYS) {
      expect(isTabVisible(tab, 'serverless'), `${tab} in serverless`).toBe(true)
      expect(isTabVisible(tab, 'self-hosted'), `${tab} in self-hosted`).toBe(true)
    }
  })

  it('offers API access only with a cloud account', () => {
    expect(isViewVisible('api', 'serverless')).toBe(false)
    expect(isViewVisible('api', 'self-hosted')).toBe(true)
  })
})

describe('a link to Settings', () => {
  it('opens each section by its name', () => {
    for (const tab of ['general', 'account', 'billing', 'household', 'data'] as const) {
      expect(resolveSettingsRequest(tab)).toEqual({ tab, view: null })
    }
  })

  // Mails sent before 6.0.1 and Activity rows name these for good; #settings?view=billing and
  // #settings?tab=about too.
  it('keeps the old names working: billing, about, api and exports', () => {
    expect(resolveSettingsRequest('billing')).toEqual({ tab: 'billing', view: null })
    expect(resolveSettingsRequest(null, 'billing')).toEqual({ tab: 'billing', view: null })
    expect(resolveSettingsRequest('account', 'billing')).toEqual({ tab: 'billing', view: null })
    expect(resolveSettingsRequest('general', 'billing')).toEqual({ tab: 'billing', view: null })
    expect(resolveSettingsRequest('about')).toEqual({ tab: 'general', view: null, anchor: 'about' })
    expect(resolveSettingsRequest('api')).toEqual({ tab: 'data', view: 'api' })
    expect(resolveSettingsRequest('exports')).toEqual({ tab: 'household', view: null })
  })

  it('opens a subview in its own section, and nothing for a name it does not know', () => {
    expect(resolveSettingsRequest('data', 'api')).toEqual({ tab: 'data', view: 'api' })
    expect(resolveSettingsRequest('general', 'api')).toEqual({ tab: 'data', view: 'api' })
    expect(resolveSettingsRequest('nope')).toBeNull()
    // Names every object has: Settings opened with no section at all for them.
    expect(resolveSettingsRequest('constructor')).toBeNull()
    expect(resolveSettingsRequest('toString')).toBeNull()
    expect(resolveSettingsRequest('__proto__')).toBeNull()
    expect(resolveSettingsRequest(null, 'nope')).toBeNull()
  })
})
