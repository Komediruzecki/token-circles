import 'fake-indexeddb/auto'
import { beforeEach } from 'vitest'
import { resetTabProfileForTests } from './core/apiProfileScope'

const localStorageMock = (function () {
  let store: Record<string, string> = {}
  return {
    getItem(key: string) {
      return store[key] || null
    },
    setItem(key: string, value: string) {
      store[key] = value
    },
    removeItem(key: string) {
      delete store[key]
    },
    clear() {
      store = {}
    },
    // Listing what is stored, as the real Storage can (core/entryQueue.ts reads its entries so).
    get length() {
      return Object.keys(store).length
    },
    key(index: number) {
      return Object.keys(store)[index] ?? null
    },
  }
})()

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
  writable: true,
})

// Each test starts as a new tab does: with no profile or currency of its own, reading what
// localStorage keeps (core/apiProfileScope.ts). A profile App opened in one test is not the next's.
beforeEach(() => {
  resetTabProfileForTests()
})

// ApiClient.request imports the response schemas (core/apiSchemas.ts, zod included) on first use.
// In the browser that chunk is precached and loads while the request is out; here it is a cold
// module transform that would land inside the first checked request's vi.waitFor window and time
// it out on a slow runner. Loaded once up front, as it was when api.ts imported zod statically.
await import('./core/apiSchemas')
