/**
 * The settings of a backup taken in this browser after one was restored here.
 *
 * The cloud keeps a currency, the mail choices and whether setup is done for each profile, and a
 * browser one value for all its profiles. A restore parks the rows a cloud backup came with, so the
 * next backup carries them on. It carried them on whatever happened since: a setting changed here
 * was left out, and a profile made here had no settings at all, so in the cloud its amounts were
 * euros whatever they had been.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { showCurrency } from '../../shownCurrency'
import { theme } from '../../theme'
import { BACKUP_EXTENSION_SETTINGS_KEY } from '../backup'
import { ensureBaseCurrency } from '../baseCurrency'
import { settingsUpdate } from '../handlers/settings'
import { getDB, IndexedDBAdapter } from '../idb'
import type { ExportData } from '../../../types/storage'

const adapter = new IndexedDBAdapter()

beforeEach(async () => {
  localStorage.clear()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
})

/** What each profile holds in the cloud: two currencies, and mail off for one of them. */
const HOME = { currency: 'EUR', onboarding: 'completed', email_notifications: 'false' }
const LAKE = { currency: 'USD', week_start: 'monday' }

/** A whole backup as the Worker writes it: a row for each setting of each profile. */
function cloudFile(profiles: Record<string, Record<string, string>>): ExportData {
  const names = Object.keys(profiles)
  return {
    version: '3.0.0',
    export_date: '2026-03-01T00:00:00.000Z',
    storage_mode: 'self-hosted',
    profiles: names.map((name, i) => ({ id: 41 + i, name, created_at: '2026-01-01T00:00:00Z' })),
    categories: [],
    transactions: [],
    accounts: [],
    budgets: [],
    goals: [],
    loans: [],
    settingsRows: names.flatMap((name, i) =>
      Object.entries(profiles[name]!).map(([key, value]) => ({ key, value, profile_id: 41 + i }))
    ),
    settings: profiles[names[0]!],
  } as unknown as ExportData
}

const put = async (settings: Record<string, unknown>) => {
  expect((await settingsUpdate(settings)).status).toBe(200)
}

/** The settings of each profile in a backup taken now, by the profile's name. */
async function exported(only?: string): Promise<Record<string, Record<string, unknown>>> {
  const { profiles } = await adapter.exportData()
  const ids = profiles.filter((p) => !only || p.name === only).map((p) => p.id)
  const file = await adapter.exportData(only ? ids : undefined)
  return Object.fromEntries(
    file.profiles.map((p) => {
      const rows = (file.settingsRows ?? []).filter((row) => row.profile_id === p.id)
      const settings = Object.fromEntries(rows.map((row) => [row.key, row.value]))
      // The Worker's table takes one row for each setting of a profile, or none of the file.
      expect(rows).toHaveLength(Object.keys(settings).length)
      return [p.name, settings]
    })
  )
}

describe('a backup taken after a cloud backup was restored here', () => {
  beforeEach(async () => {
    await adapter.importData(cloudFile({ Home: HOME, 'Lake house': LAKE }))
  })

  it('gives each profile back what it came with while nothing changed', async () => {
    expect(await exported()).toEqual({ Home: HOME, 'Lake house': LAKE })
  })

  it('gives a setting changed here to every profile, and leaves the others', async () => {
    await put({ onboarding: 'skipped' })
    expect(await exported()).toEqual({
      Home: { ...HOME, onboarding: 'skipped' },
      'Lake house': { ...LAKE, onboarding: 'skipped' },
    })
  })

  it('gives a currency chosen here to every profile, also one that another had', async () => {
    await put({ currency: 'USD' })
    const now = { currency: 'USD', primary_currency: 'USD' }
    expect(await exported()).toEqual({
      Home: { ...HOME, ...now },
      'Lake house': { ...LAKE, ...now },
    })
  })

  it('changes nothing when a setting is written again as it was', async () => {
    await put({ onboarding: 'completed' })
    expect(await exported()).toEqual({ Home: HOME, 'Lake house': LAKE })
  })

  it("gives a profile made here this browser's settings, and no choice about mail", async () => {
    await adapter.createProfile('Cabin')
    const { Cabin, ...restored } = await exported()
    expect(Cabin).toMatchObject({ currency: 'EUR', onboarding: 'completed' })
    expect(Object.keys(Cabin!).filter((key) => key.startsWith('email_'))).toEqual([])
    expect(restored).toEqual({ Home: HOME, 'Lake house': LAKE })
  })

  it('keeps the currency of a profile when the first one is deleted here, or left out', async () => {
    expect(await exported('Lake house')).toEqual({ 'Lake house': LAKE })
    const { id } = (await adapter.exportData()).profiles.find((p) => p.name === 'Home')!
    await adapter.clearProfileData([id], { deleteProfiles: true })
    expect(await exported()).toEqual({ 'Lake house': LAKE })
  })

  it('goes back to a browser with the currency that browser shows', async () => {
    await put({ currency: 'USD' })
    const file = await adapter.exportData()
    await adapter.importData(file)
    expect((await adapter.getSettings()).currency).toBe('USD')
    expect((await exported()).Home).toMatchObject({ currency: 'USD', onboarding: 'completed' })
  })
})

// The next thing that needs a currency stored this device's own, and gave it to every account.
describe('an account whose first profile never stored a currency', () => {
  it.each(['EUR', 'USD'])('leaves every account in its own, on a device in %s', async (device) => {
    const { currency: _none, ...first } = HOME
    const file = cloudFile({ Home: first, 'Lake house': LAKE })
    const account = { type: 'checking', balance: 100 }
    await adapter.importData({
      ...file,
      accounts: [
        { ...account, id: 1, profile_id: 41, name: 'Purse', currency: 'EUR' },
        { ...account, id: 2, profile_id: 42, name: 'Till', currency: 'USD' },
      ],
    } as unknown as ExportData)
    showCurrency(device)

    expect(await ensureBaseCurrency()).toBe('EUR')
    const { accounts } = await adapter.exportData()
    expect(accounts.map((a) => `${a.name} ${a.currency}`)).toEqual(['Purse EUR', 'Till USD'])
    expect(await exported()).toEqual({ Home: first, 'Lake house': LAKE })
  })
})

describe('a restore made by an older version', () => {
  it('leaves its rows as they are, and gives every profile what they do not name', async () => {
    await adapter.importData(cloudFile({ Home: HOME, 'Lake house': LAKE }))
    const db = await getDB()
    const parked = await db.get('settings', BACKUP_EXTENSION_SETTINGS_KEY)
    const { settingsRows } = parked.value as { settingsRows: unknown }
    // Only the rows: which value the browser was given was not kept.
    await db.put('settings', { key: BACKUP_EXTENSION_SETTINGS_KEY, value: { settingsRows } })
    await put({ onboarding: 'skipped', language: 'de' })
    expect(await exported()).toEqual({
      Home: { ...HOME, language: 'de' },
      'Lake house': { ...LAKE, language: 'de' },
    })
  })
})

describe('the theme in a backup', () => {
  it.each(['light', 'dark'] as const)('is the one on screen: %s', async (shown) => {
    await adapter.createProfile('Home')
    theme.setTheme(shown)
    expect((await adapter.exportData()).settings.theme).toBe(shown)
    expect((await exported()).Home).toMatchObject({ theme: shown })
  })
})
