/**
 * The first-run seed is one transaction: a seed that fails part-way, from a full disk or a throw
 * in its own code, leaves the workspace empty and unmarked, so the next read seeds it again, never
 * a half-seeded example.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { getDB, seedDemoProfiles } from '../idb'

const proto = (globalThis as unknown as { IDBObjectStore: { prototype: Record<string, unknown> } })
  .IDBObjectStore.prototype
const realAdd = proto.add as (...args: unknown[]) => unknown

afterEach(() => {
  proto.add = realAdd
})

describe('the first-run seed', () => {
  it('stores nothing when it fails part-way, and seeds whole the next time', async () => {
    localStorage.clear()
    const db = await getDB()
    for (const store of Array.from(db.objectStoreNames)) await db.clear(store as never)
    // The profiles, categories, accounts and transactions are written; then a bill throws.
    proto.add = function (this: { name: string }, ...args: unknown[]) {
      if (this.name === 'bills') throw new TypeError('A bill the seed could not build')
      return realAdd.apply(this, args)
    }

    await expect(seedDemoProfiles()).rejects.toThrow('A bill the seed could not build')
    proto.add = realAdd

    for (const store of ['profiles', 'categories', 'accounts', 'transactions', 'settings']) {
      expect(await db.count(store as never), store).toBe(0)
    }
    expect(localStorage.getItem('finance_had_profiles')).toBeNull()

    await seedDemoProfiles()
    expect(await db.count('profiles')).toBe(3)
    expect(await db.count('bills')).toBeGreaterThan(0)
    expect(localStorage.getItem('finance_had_profiles')).toBe('1')
  }, 120_000)
})
