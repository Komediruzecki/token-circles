/**
 * The registry of what each page's adds run (core/pageAddsRegistry.ts): pages fill it as they
 * mount and take it back when they go; the add button reads it for the page on screen.
 */
import { createComputed, createRoot } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pageAdds, registerPageAdds, usePageAdds } from '../pageAddsRegistry'

const undo: Array<() => void> = []
afterEach(() => {
  for (const dispose of undo.splice(0)) dispose()
})
const register: typeof registerPageAdds = (page, runs) => {
  const dispose = registerPageAdds(page, runs)
  undo.push(dispose)
  return dispose
}

describe('the registry', () => {
  it('is empty for a page that has not mounted, and for a page without adds', () => {
    expect(pageAdds('bills')).toEqual([])
    expect(pageAdds('dashboard')).toEqual([])
  })

  it("lists a page's adds in the list's order, whatever order they were registered in", () => {
    const bill = vi.fn()
    const subscription = vi.fn()
    register('bills', { subscription, bill })
    const adds = pageAdds('bills')
    expect(adds.map((a) => a.id)).toEqual(['bill', 'subscription'])
    expect(adds[0]).toMatchObject({ label: 'Add bill', icon: 'bills', testId: 'add-bill-btn' })
    adds[1].run()
    expect(subscription).toHaveBeenCalledTimes(1)
    expect(bill).not.toHaveBeenCalled()
  })

  it('offers only the adds a page registered', () => {
    register('bills', { bill: () => {} })
    expect(pageAdds('bills').map((a) => a.id)).toEqual(['bill'])
  })

  it("never throws at a page's mount: an add that is not in the list is left out", () => {
    // The ids are typed per page, so these only get here past the type checker.
    expect(() => register('bills', { catalog: () => {} } as never)).not.toThrow()
    expect(pageAdds('bills')).toEqual([])
    expect(() => register('dashboard' as never, { widget: () => {} } as never)).not.toThrow()
    expect(pageAdds('dashboard')).toEqual([])
  })

  it('types the ids per page', () => {
    // @ts-expect-error -- "bil" is not one of Bills' adds
    register('bills', { bil: () => {} })
    // @ts-expect-error -- Accounts has no add "bill"
    register('accounts', { bill: () => {} })
    // @ts-expect-error -- Dashboard has no adds of its own
    register('dashboard', {})
    expect(pageAdds('accounts')).toEqual([])
  })

  it('takes the adds back when the page goes, and leaves a newer registration in place', () => {
    const first = register('accounts', { account: () => {} })
    first()
    expect(pageAdds('accounts')).toEqual([])

    const older = register('accounts', { account: () => {} })
    const newer = vi.fn()
    register('accounts', { account: newer })
    older()
    const adds = pageAdds('accounts')
    expect(adds).toHaveLength(1)
    adds[0].run()
    expect(newer).toHaveBeenCalledTimes(1)
  })

  it('registers from a component as it mounts and takes it back as it is disposed', () => {
    const dispose = createRoot((done) => {
      usePageAdds('tags', { tag: () => {} })
      return done
    })
    expect(pageAdds('tags').map((a) => a.label)).toEqual(['Add tag'])
    dispose()
    expect(pageAdds('tags')).toEqual([])
  })

  it('is reactive: a reader sees a page register and leave', () => {
    const seen: number[] = []
    const dispose = createRoot((done) => {
      // A computation that reads the list, as the button does.
      createComputed(() => {
        seen.push(pageAdds('loans').length)
      })
      return done
    })
    const stop = registerPageAdds('loans', { loan: () => {} })
    stop()
    dispose()
    expect(seen).toEqual([0, 1, 0])
  })
})
