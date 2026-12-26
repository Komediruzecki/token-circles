/**
 * The invalidation seam: a successful write bumps the entity its URL names, and the derived views
 * that write moves. These are the guards that keep the "stale until browser reload" class of bug
 * from coming back — each one fails if the corresponding rule is removed.
 */
import { createComputed, createRoot } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setProfiles } from '../appStore'
import {
  __resetDataVersionsForTest,
  asOneWrite,
  deliverWrite,
  entityVersion,
  invalidateAllEntities,
  invalidateEntity,
  invalidateForRequest,
  setWriteListener,
  sharedRead,
  tagsForPath,
} from '../dataVersions'

beforeEach(() => {
  __resetDataVersionsForTest()
})

describe('entityVersion / invalidateEntity', () => {
  it('starts at zero for an entity nobody has touched', () => {
    expect(entityVersion('categories')).toBe(0)
  })

  it('increments only the entity that was invalidated', () => {
    invalidateEntity('categories')
    expect(entityVersion('categories')).toBe(1)
    expect(entityVersion('accounts')).toBe(0)
  })

  it('keeps counting so two writes are two distinct values', () => {
    invalidateEntity('tags')
    invalidateEntity('tags')
    expect(entityVersion('tags')).toBe(2)
  })
})

describe('tagsForPath', () => {
  it.each([
    ['/api/categories', 'categories'],
    ['/api/categories/5', 'categories'],
    ['/api/categories/5/merge', 'categories'],
    ['/api/categories?type=expense', 'categories'],
    ['/api/savings-goals/3/contribute', 'savings-goals'],
  ])('%s resolves to %s', (path, expected) => {
    expect(tagsForPath(path)[0]).toBe(expected)
  })

  it('returns nothing for a path that is not an app-API route, so it cannot invalidate the world', () => {
    expect(tagsForPath('/healthz')).toEqual([])
    expect(tagsForPath('https://cdn.example.com/font.woff2')).toEqual([])
    expect(tagsForPath('/api/')).toEqual([])
  })

  it('carries a transaction write into the derived views that show it', () => {
    const tags = tagsForPath('/api/transactions/9')
    expect(tags).toContain('transactions')
    // A transaction changes dashboard totals, analytics charts, budget spend and account balances.
    // Without these, saving a transaction leaves every one of those pages showing the old number.
    expect(tags).toEqual(
      expect.arrayContaining(['dashboard', 'analytics', 'budgets', 'reports', 'accounts'])
    )
  })

  it('carries a completed import into everything it creates', () => {
    // The import routes are `/api/import/*`, singular. The table was keyed `imports`, a root no
    // URL ever produced, so a finished import refreshed nothing: not the transaction list, not
    // the accounts it created, not the dashboard.
    expect(tagsForPath('/api/import/execute')).toEqual(
      expect.arrayContaining(['transactions', 'accounts', 'categories', 'dashboard', 'budgets'])
    )
  })

  it.each(['/api/bills/3/mark-paid', '/api/recurring/4/populate', '/api/import/execute'])(
    '%s moves everything a transaction write moves, because it writes transactions',
    (path) => {
      // Each of these lists `transactions` in the fan-out table. Copying the transaction entry by
      // hand dropped views on the way: marking a bill paid never reached the budgets, analytics or
      // reports, although the payment it records is spending in all three.
      expect(tagsForPath(path)).toEqual(expect.arrayContaining(tagsForPath('/api/transactions')))
    }
  )

  it('carries undoing an import into everything a transaction write moves', () => {
    // Deleting an import's log deletes the transactions it created and recomputes the balances,
    // in the worker and in the local handler alike. The path names only the log, so the undo
    // reached nothing but the import history: the Dashboard, Analytics, Accounts and Budgets all
    // went on counting the removed rows.
    expect(tagsForPath('/api/import-logs/7')).toEqual(
      expect.arrayContaining(['import-logs', ...tagsForPath('/api/transactions')])
    )
  })

  it('moves only the history when an import is recorded in it', () => {
    // Every import ends with this POST. The transactions were written by the execute call before
    // it; counting the log as a transaction write too would reload every view a second time.
    expect(tagsForPath('/api/import-logs')).toEqual(['import-logs'])
  })

  it('moves what an import moves when rows waiting at a balance check are imported anyway', () => {
    // Import anyway writes the rows as an import does (L4a); Skip writes deleted rows' records,
    // which the Import page lists under Deleted rows your imports skip.
    expect(tagsForPath('/api/transfer-reviews/checked-period/import')).toEqual(
      expect.arrayContaining(['transfer-reviews', ...tagsForPath('/api/import/execute')])
    )
    expect(tagsForPath('/api/transfer-reviews/checked-period/skip')).toEqual([
      'transfer-reviews',
      'transaction-sources',
    ])
  })

  it.each([
    '/api/transfer-reviews/5/decide',
    '/api/transfer-reviews/decide-all',
    '/api/transfer-reviews/scan',
  ])('%s moves transfer-reviews and everything a transaction write moves', (path) => {
    expect(tagsForPath(path)).toEqual(
      expect.arrayContaining(['transfer-reviews', ...tagsForPath('/api/transactions')])
    )
  })

  it('carries unlinking a transfer into transactions, transfer-reviews, and categories', () => {
    expect(tagsForPath('/api/transactions/9/unlink')).toEqual(
      expect.arrayContaining(['transactions', 'transfer-reviews', 'categories', 'accounts'])
    )
  })

  it('carries a loan into net worth: what it owes, and the property its answer switches', () => {
    // An extra payment recorded on Loans left the Dashboard's net worth as it was until a reload.
    for (const path of ['/api/loans', '/api/loans/5', '/api/loans/5/prepayments/2']) {
      expect(tagsForPath(path)).toEqual(['loans', 'accounts', 'dashboard'])
    }
  })

  it('moves only the goal when money is put towards it', () => {
    // A contribution raises the goal's saved amount and nothing else, in the worker and in the
    // local handler alike: no transaction row, no account balance. The table used to claim both,
    // which reloaded every transaction-derived view for a change none of them show.
    expect(tagsForPath('/api/savings-goals/5/contribute')).toEqual(['savings-goals'])
  })

  it('names each entity once, however many routes through the table reach it', () => {
    const tags = tagsForPath('/api/import/execute')
    expect(new Set(tags).size).toBe(tags.length)
  })

  it.each([
    '/api/portfolio/prices',
    '/api/loans/7/calculate',
    '/api/tags/rules/preview',
    '/api/import/upload',
    '/api/import/googlesheet',
    '/api/import/execute?dry_run=1',
    '/api/transfer-reviews/5/decide?dry_run=1',
    '/api/transfer-reviews/decide-all?dry_run=1',
    '/api/transfer-reviews/scan?dry_run=1',
    '/api/transactions/9/unlink?dry_run=1',
  ])('treats %s as the read it is, although it is sent as a POST', (path) => {
    // These lookups take a body, so they POST. They change nothing, and each is called from a
    // page that follows the entity its URL names: counting a price quote as a portfolio write
    // reloaded the holdings after every quote refresh, and an import preview would refresh every
    // page the import feeds before a single row was written.
    expect(tagsForPath(path)).toEqual([])
  })

  it('still counts the import that writes', () => {
    expect(tagsForPath('/api/import/execute')).toContain('transactions')
  })
})

describe('invalidateForRequest', () => {
  it('bumps on a successful write', () => {
    invalidateForRequest('/api/categories', 'POST', true)
    expect(entityVersion('categories')).toBe(1)
  })

  it.each(['GET', 'HEAD', 'OPTIONS', undefined])(
    'does not bump on %s — a read changes nothing',
    (method) => {
      invalidateForRequest('/api/categories', method, true)
      expect(entityVersion('categories')).toBe(0)
    }
  )

  it('does not bump when the write failed — the server state is unchanged, so refetching is waste', () => {
    invalidateForRequest('/api/categories', 'POST', false)
    expect(entityVersion('categories')).toBe(0)
  })

  it('is one reactive update however many counters a write bumps', () => {
    // A category write bumps `categories` and `budgets`. Budgets tracks both; delivered as two
    // separate updates, one save made that page load everything twice.
    const seen: number[] = []
    const dispose = createRoot((dispose) => {
      createComputed(() => seen.push(entityVersion('categories') + entityVersion('budgets')))
      return dispose
    })

    invalidateForRequest('/api/categories', 'POST', true)
    dispose()

    expect(seen).toEqual([0, 2])
  })

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'post', 'delete'])(
    'treats %s as a write, whatever its case',
    (method) => {
      invalidateForRequest('/api/accounts/2', method, true)
      expect(entityVersion('accounts')).toBe(1)
    }
  )
})

/**
 * The badge record is saved in the settings, and an evaluation that earns a badge saves it. Only
 * the badge store reads it back, so saving it may not tell the readers of other settings (the
 * circles on Dashboard and Progress, About this space) to read theirs again.
 */
describe('a settings write that saves the base currency', () => {
  it('moves the profile list too, which says each profile its currency', () => {
    invalidateForRequest('/api/settings', 'PUT', true, JSON.stringify({ currency: 'USD' }))
    expect(entityVersion('settings')).toBe(1)
    expect(entityVersion('profiles')).toBe(1)
  })

  it.each([
    ['another key', JSON.stringify({ theme: 'dark' })],
    ['a body that is not JSON', '{currency'],
    ['no body', undefined],
  ])('leaves the profile list alone for %s', (_, body) => {
    invalidateForRequest('/api/settings', 'PUT', true, body)
    expect(entityVersion('settings')).toBe(1)
    expect(entityVersion('profiles')).toBe(0)
  })

  it('a restore, sent without apiFetch, is delivered as a write is', () => {
    deliverWrite(['profiles'])
    expect(entityVersion('profiles')).toBe(1)
  })
})

// The first account saved in such a profile names its currency, and a statement does (worker/src/
// base-currency.ts). The list went on saying none, so the profile was shown in the currency of the one
// open before it, and the next account saved there was refused.
describe('a write to a profile nobody chose a currency for', () => {
  const HOME = 1
  const PARTNER = 2
  beforeEach(() => {
    setProfiles([
      { id: HOME, name: 'Home', created_at: '2026-01-01', currency: 'USD' },
      { id: PARTNER, name: 'Partner', created_at: '2026-01-01', currency: null },
    ])
  })
  afterEach(() => {
    setWriteListener(null)
    setProfiles([])
  })

  it.each([
    ['POST', '/api/accounts'],
    ['PUT', '/api/accounts/7'],
    ['POST', '/api/import/execute'],
  ])('moves the profile list too: %s %s', (method, path) => {
    invalidateForRequest(path, method, true, '{}', PARTNER)
    expect(entityVersion('accounts')).toBe(1)
    expect(entityVersion('profiles')).toBe(1)
  })

  it('tells the other tabs so, whichever profile they show', () => {
    const told: string[] = []
    setWriteListener((tags) => told.push(...tags))
    invalidateForRequest('/api/accounts', 'POST', true, '{}', PARTNER)
    expect(told).toEqual(['accounts', 'profiles'])
  })

  it.each([
    ['a profile that has one', 'POST', '/api/accounts', HOME],
    ['no profile named', 'POST', '/api/accounts', undefined],
    ['a write that names no currency', 'POST', '/api/transactions', PARTNER],
    ['a statement that is only read', 'POST', '/api/import/upload', PARTNER],
    ['an import tried out', 'POST', '/api/import/execute?dry_run=1', PARTNER],
  ])('leaves the list alone for %s', (_, method, path, profileId) => {
    invalidateForRequest(path, method, true, '{}', profileId)
    expect(entityVersion('profiles')).toBe(0)
  })
})

describe('a settings write that saves only the badge record', () => {
  const put = (body: unknown) => {
    invalidateForRequest('/api/settings', 'PUT', true, JSON.stringify(body))
  }

  it.each([
    ['the cloud key', { achievements: '{"v":1,"unlocks":[]}' }],
    ['the local-first key, which names the profile', { 'achievements:7': '{"v":1}' }],
    ['a record adopted from the old key', { 'achievements:7': '{"v":1}', achievements: '' }],
  ])('bumps nothing: %s', (_, body) => {
    put(body)
    expect(entityVersion('settings')).toBe(0)
  })

  it.each([
    ['another key', { currency: 'USD' }],
    ['another key beside the badge record', { achievements: '{"v":1}', currency: 'USD' }],
    ['a key that only starts like it', { achievements_extra: 'x' }],
  ])('still bumps the settings: %s', (_, body) => {
    put(body)
    expect(entityVersion('settings')).toBe(1)
  })

  it.each([
    ['a body that is not JSON', '{achievements'],
    ['an empty object', '{}'],
    ['an array', '["achievements"]'],
    ['no body', undefined],
  ])('still bumps the settings when it cannot tell what was written: %s', (_, body) => {
    invalidateForRequest('/api/settings', 'PUT', true, body)
    expect(entityVersion('settings')).toBe(1)
  })

  it('applies to the settings route alone', () => {
    invalidateForRequest(
      '/api/settings/set-storage',
      'POST',
      true,
      JSON.stringify({ achievements: 'x' })
    )
    expect(entityVersion('settings')).toBe(1)
  })
})

describe('invalidateAllEntities', () => {
  it('bumps every tracked counter in one update, so a page tracking several refetches once', () => {
    // Resume revalidation calls this. Budgets tracks `categories` and `budgets`; bumped one at a
    // time, every return to the app loaded that page twice.
    const seen: number[] = []
    const dispose = createRoot((dispose) => {
      createComputed(() => seen.push(entityVersion('categories') + entityVersion('budgets')))
      return dispose
    })

    invalidateAllEntities()
    dispose()

    expect(seen).toEqual([0, 2])
  })
})

describe('asOneWrite', () => {
  /** Every value a page tracking these counters would see, one entry per reactive update. */
  function watch(...tags: string[]) {
    const seen: number[] = []
    const dispose = createRoot((dispose) => {
      createComputed(() => seen.push(tags.reduce((sum, tag) => sum + entityVersion(tag), 0)))
      return dispose
    })
    return { seen, dispose }
  }

  it('delivers several requests as one update, bumping each counter once', async () => {
    // Applying auto-categorize picks is one PUT per row; a save with a receipt is the save and
    // the upload. Delivered per request, the list refetched after every one of them.
    const { seen, dispose } = watch('transactions', 'receipts')

    await asOneWrite(async () => {
      invalidateForRequest('/api/transactions', 'POST', true)
      await Promise.resolve()
      invalidateForRequest('/api/transactions/9', 'PUT', true)
      invalidateForRequest('/api/receipts/upload', 'POST', true)
    })
    dispose()

    expect(seen).toEqual([0, 2])
    expect(entityVersion('transactions')).toBe(1)
    expect(entityVersion('receipts')).toBe(1)
  })

  it('still delivers what succeeded when a later request fails, and passes the failure on', async () => {
    const failure = new Error('network down')

    await expect(
      asOneWrite(async () => {
        invalidateForRequest('/api/transactions/1', 'PUT', true)
        throw failure
      })
    ).rejects.toBe(failure)

    expect(entityVersion('transactions')).toBe(1)
  })

  it('stops holding once it has returned, so the next write is delivered at once', async () => {
    await asOneWrite(async () => {
      invalidateForRequest('/api/transactions/1', 'PUT', true)
    })
    await expect(
      asOneWrite(async () => {
        throw new Error('refused')
      })
    ).rejects.toThrow('refused')

    invalidateForRequest('/api/transactions/2', 'PUT', true)

    expect(entityVersion('transactions')).toBe(2)
  })

  it('holds across actions that overlap, and delivers once, when the last one ends', async () => {
    // apiFetch cannot tell whose request it completed, so the hold is app-wide.
    let finishFirst = () => {}
    const first = asOneWrite(async () => {
      invalidateForRequest('/api/transactions/1', 'PUT', true)
      await new Promise<void>((resolve) => (finishFirst = resolve))
    })
    try {
      await asOneWrite(async () => {
        invalidateForRequest('/api/tags/5/transactions', 'POST', true)
      })
      expect(entityVersion('transactions')).toBe(0)
      expect(entityVersion('tags')).toBe(0)
    } finally {
      finishFirst()
      await first
    }

    expect(entityVersion('transactions')).toBe(1)
    expect(entityVersion('tags')).toBe(1)
  })
})

describe('sharedRead', () => {
  /** A read that counts how often it was asked, answering a new object each time. */
  function counter(fail = false) {
    let asked = 0
    return {
      read: () => {
        asked += 1
        return fail ? Promise.reject(new Error('offline')) : Promise.resolve({ asked })
      },
      asked: () => asked,
    }
  }

  it('asks once for two readers between the same two writes, and both get that answer', async () => {
    const c = counter()
    const first = sharedRead('/api/x', 'p1', ['portfolio'], c.read)
    const second = sharedRead('/api/x', 'p1', ['portfolio'], c.read)
    expect(c.asked()).toBe(1)
    expect(await second).toBe(await first)
  })

  it('asks again after a write to what it reads, and after a resume', () => {
    const c = counter()
    void sharedRead('/api/x', 'p1', ['portfolio'], c.read)
    invalidateForRequest('/api/portfolio/holdings', 'POST', true)
    void sharedRead('/api/x', 'p1', ['portfolio'], c.read)
    invalidateAllEntities()
    void sharedRead('/api/x', 'p1', ['portfolio'], c.read)
    expect(c.asked()).toBe(3)
  })

  it('keeps an answer through a write to something it does not read', () => {
    const c = counter()
    void sharedRead('/api/x', 'p1', ['portfolio'], c.read)
    invalidateEntity('categories')
    void sharedRead('/api/x', 'p1', ['portfolio'], c.read)
    expect(c.asked()).toBe(1)
  })

  it('never hands one scope the answer asked for another', () => {
    const c = counter()
    void sharedRead('/api/x', 'p1', ['portfolio'], c.read)
    void sharedRead('/api/x', 'p2', ['portfolio'], c.read)
    expect(c.asked()).toBe(2)
  })

  it('forgets a read that failed, so the next reader asks again', async () => {
    const failing = counter(true)
    await expect(sharedRead('/api/x', 'p1', ['portfolio'], failing.read)).rejects.toThrow()
    const c = counter()
    await sharedRead('/api/x', 'p1', ['portfolio'], c.read)
    expect(c.asked()).toBe(1)
  })

  it('does not make the caller follow the counters it reads', () => {
    let runs = 0
    const c = counter()
    createRoot((dispose) => {
      createComputed(() => {
        runs += 1
        void sharedRead('/api/x', 'p1', ['portfolio'], c.read)
      })
      invalidateEntity('portfolio')
      dispose()
    })
    expect(runs).toBe(1)
  })
})
