import { createSignal } from 'solid-js'
import { findAvailableEntries } from '../whereItWent/data/findEntries'
import { readProfileSnapshot } from '../whereItWent/data/readProfile'
import type { MoneySnapshot } from '../inTheJar/data/readMoney'
import type { EntriesAvailability } from '../whereItWent/data/findEntries'
import type { ProfileSnapshot } from '../whereItWent/data/readProfile'
import type { EntriesSource } from './types'

const CACHE_TTL_MS = 5 * 60 * 1000

interface Cached<T> {
  value: T
  at: number
}

/**
 * Shared read-only discovery & profile snapshot cache across Where It Went and In the Jar.
 * - Runs `findAvailableEntries()` once per page life (retrying only if `'unanswered'`).
 * - Shares `readProfileSnapshot` across views for 5 minutes.
 * - Loads `readMoneySnapshot` lazily on demand (only when In the Jar asks for accounts/goals).
 * - Never caches failed reads.
 */
export function createEntriesSource(deps?: {
  find?: () => Promise<EntriesAvailability>
  readEntries?: (source: 'cloud' | 'local', id: number) => Promise<ProfileSnapshot>
  readMoney?: (source: 'cloud' | 'local', id: number) => Promise<MoneySnapshot>
  now?: () => number
}): EntriesSource {
  const find = deps?.find ?? findAvailableEntries
  const readEntries = deps?.readEntries ?? readProfileSnapshot
  const readMoney =
    deps?.readMoney ??
    (async (source: 'cloud' | 'local', id: number) => {
      const mod = await import('../inTheJar/data/readMoney')
      return await mod.readMoneySnapshot(source, id)
    })
  const now = deps?.now ?? (() => Date.now())

  const [availability, setAvailability] = createSignal<EntriesAvailability | null>(null)
  const [profileId, setProfileId] = createSignal<number | null>(null)

  let discoverInFlight: Promise<EntriesAvailability> | null = null
  const entriesCache = new Map<number, Cached<ProfileSnapshot>>()
  const entriesInFlight = new Map<number, Promise<ProfileSnapshot>>()
  const moneyCache = new Map<number, Cached<MoneySnapshot>>()
  const moneyInFlight = new Map<number, Promise<MoneySnapshot>>()

  const discover = async (): Promise<EntriesAvailability> => {
    const existing = availability()
    if (existing !== null && existing.kind !== 'unanswered') {
      return existing
    }
    if (discoverInFlight) return await discoverInFlight
    discoverInFlight = find()
      .then((found) => {
        setAvailability(found)
        if (found.kind === 'cloud' || found.kind === 'local') {
          if (profileId() === null && found.profiles[0]) {
            setProfileId(found.profiles[0].id)
          }
        }
        return found
      })
      .finally(() => {
        discoverInFlight = null
      })
    return await discoverInFlight
  }

  const resolveKind = async (): Promise<'cloud' | 'local'> => {
    const av = availability() ?? (await discover())
    if (av.kind !== 'cloud' && av.kind !== 'local') {
      throw new Error('No entries source available')
    }
    return av.kind
  }

  const entries = async (id: number): Promise<ProfileSnapshot> => {
    const hit = entriesCache.get(id)
    if (hit && now() - hit.at < CACHE_TTL_MS) {
      return hit.value
    }
    const pending = entriesInFlight.get(id)
    if (pending) return await pending

    const kind = await resolveKind()
    const promise = readEntries(kind, id)
      .then((snap) => {
        entriesCache.set(id, { value: snap, at: now() })
        return snap
      })
      .finally(() => {
        entriesInFlight.delete(id)
      })
    entriesInFlight.set(id, promise)
    return await promise
  }

  const money = async (id: number): Promise<MoneySnapshot> => {
    const hit = moneyCache.get(id)
    if (hit && now() - hit.at < CACHE_TTL_MS) {
      return hit.value
    }
    const pending = moneyInFlight.get(id)
    if (pending) return await pending

    const kind = await resolveKind()
    const promise = readMoney(kind, id)
      .then((snap) => {
        moneyCache.set(id, { value: snap, at: now() })
        return snap
      })
      .finally(() => {
        moneyInFlight.delete(id)
      })
    moneyInFlight.set(id, promise)
    return await promise
  }

  const refresh = () => {
    entriesCache.clear()
    moneyCache.clear()
    setAvailability(null)
    void discover()
  }

  return {
    availability,
    discover,
    profileId,
    setProfileId,
    entries,
    money,
    refresh,
  }
}
