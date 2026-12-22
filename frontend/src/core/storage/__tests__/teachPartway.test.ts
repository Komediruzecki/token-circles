// A local write that fails partway stores nothing and leaves no rejection behind: on 85cf8968c the
// first case answered teach_failed with the word stored, and the second left "AbortError" unhandled,
// which components/ErrorBoundary.tsx turns into the crash screen. Invented names only.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { chosenRow } from '../../../../../shared/filing/remembered'
import { recordStops, rememberedCreate } from '../handlers/remembered'
import { teachAfterImport } from '../handlers/teach'
import { getDB } from '../idb'

const PROFILE = 1
const seen: string[] = []
const note = (reason: unknown) => {
  seen.push(reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason))
}
let kept: ((reason: unknown) => void)[] = []

/** A store's own write, to call from a spy in its place. */
const original = (name: 'add' | 'put') =>
  Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, name)!.value as (
    this: IDBObjectStore,
    ...args: unknown[]
  ) => IDBRequest

beforeEach(async () => {
  seen.length = 0
  kept = process.listeners('unhandledRejection') as never
  process.removeAllListeners('unhandledRejection')
  process.on('unhandledRejection', note)
  const db = await getDB()
  for (const store of ['profiles', 'categories', 'categoryMappings', 'transactions'] as const) {
    await db.clear(store)
  }
  await db.add('profiles', { id: PROFILE, name: 'Me', created_at: '2026-01-01T00:00:00Z' })
  await db.add('categories', { id: 3, profile_id: PROFILE, name: 'Eating out', type: 'expense' })
  await db.add('categories', { id: 9, profile_id: PROFILE, name: 'Other', type: 'expense' })
  await db.add('transactions', {
    id: 5,
    profile_id: PROFILE,
    type: 'expense',
    date: '2026-10-01',
    description: 'KONOBA X',
    amount: 5,
    category_id: 9,
  })
})
afterEach(() => {
  process.removeAllListeners('unhandledRejection')
  for (const one of kept) process.on('unhandledRejection', one)
  vi.restoreAllMocks()
})

const body = {
  entries: [
    {
      match: 'word' as const,
      pattern: 'konoba',
      direction: 'expense' as const,
      action: 'file' as const,
      category_id: 3,
      text: 'konoba',
    },
  ],
  moves: [{ word: 'konoba', to: 3, rows: [{ id: 5, from: 9 }] }],
}

it('a write that throws partway stores nothing', async () => {
  const put = original('put')
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
    this: IDBObjectStore,
    value: unknown,
    ...rest: []
  ) {
    if (this.name === 'transactions') throw new DOMException('full', 'QuotaExceededError')
    return put.call(this, value, ...rest)
  })
  expect(Object.keys(await teachAfterImport(PROFILE, body))).toEqual(['teach_failed'])
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(await (await getDB()).getAll('categoryMappings')).toEqual([])
  expect(seen).toEqual([])
})

it('a request that fails leaves nothing unhandled', async () => {
  const db = await getDB()
  await db.put('categoryMappings', {
    id: 77,
    profile_id: 2,
    match: 'joined',
    pattern: 'x',
    category_id: 1,
  })
  const add = original('add')
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
    this: IDBObjectStore,
    value: unknown,
    ...rest: []
  ) {
    if (this.name === 'categoryMappings')
      return add.call(this, { ...(value as object), id: 77 } as never, ...rest)
    return add.call(this, value, ...rest)
  })
  expect(Object.keys(await teachAfterImport(PROFILE, body))).toEqual(['teach_failed'])
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(await db.getAll('categoryMappings')).toHaveLength(1)
  expect(seen).toEqual([])
})

it('a remembered word saved on the tab: a failed request leaves nothing unhandled', async () => {
  const db = await getDB()
  await db.put('categoryMappings', { id: 77, profile_id: 2, match: 'joined', pattern: 'x' })
  const add = original('add')
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
    this: IDBObjectStore,
    value: unknown,
    ...rest: []
  ) {
    if (this.name === 'categoryMappings') {
      return add.call(this, { ...(value as object), id: 77 } as never, ...rest)
    }
    return add.call(this, value, ...rest)
  })
  await expect(
    rememberedCreate({ match: 'word', text: 'konoba', direction: 'expense', category_id: 3 })
  ).rejects.toThrow()
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(await db.getAll('categoryMappings')).toHaveLength(1)
  expect(seen).toEqual([])
})

it('a stop that fails partway records none of its stops, and nothing unhandled', async () => {
  const db = await getDB()
  for (const [id, pattern] of [
    [41, 'konoba'],
    [42, 'zorblatt'],
  ] as const) {
    await db.put('categoryMappings', {
      id,
      profile_id: PROFILE,
      match: 'word',
      pattern,
      direction: 'expense',
      action: 'file',
      category_id: 3,
    })
  }
  const put = original('put')
  let puts = 0
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
    this: IDBObjectStore,
    value: unknown,
    ...rest: []
  ) {
    if (this.name === 'categoryMappings' && ++puts === 2) {
      throw new DOMException('full', 'QuotaExceededError')
    }
    return put.call(this, value, ...rest)
  })
  const row = chosenRow(
    { type: 'expense', date: '2026-10-02', description: 'KONOBA ZORBLATT', amount: 5 },
    { id: 9, name: 'Garden' }
  )
  await expect(recordStops(PROFILE, [row])).rejects.toThrow('full')
  await new Promise((resolve) => setTimeout(resolve, 50))
  const stored = await db.getAll('categoryMappings')
  expect(stored.map((one) => one.stopped_at ?? null)).toEqual([null, null])
  expect(seen).toEqual([])
})
