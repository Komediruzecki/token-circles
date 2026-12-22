import { afterEach, describe, expect, it, vi } from 'vitest'
import { cardDocument, IN_THE_JAR_META } from '../../../buildOutputFiles'
import { markCardReturn, takeCardReturn } from '../../../core/cardReturn'
import {
  cardRouteOf,
  IN_THE_JAR,
  isCardRoute,
  resolvePageFromHash,
  WHERE_IT_WENT,
} from '../../../core/hashRoute'
import { createEntriesSource } from '../entriesSource'
import type { MoneySnapshot } from '../../inTheJar/data/readMoney'
import type { ProfileSnapshot } from '../../whereItWent/data/readProfile'

describe('Public cards routing, metadata, return hook, and shared entriesSource', () => {
  afterEach(() => {
    sessionStorage.clear()
  })

  it('recognizes both /where-it-went and /in-the-jar with hash winning over path', () => {
    expect(cardRouteOf({ pathname: '/in-the-jar', hash: '' })).toBe(IN_THE_JAR)
    expect(cardRouteOf({ pathname: '/in-the-jar/', hash: '' })).toBe(IN_THE_JAR)
    expect(cardRouteOf({ pathname: '/', hash: `#${IN_THE_JAR}` })).toBe(IN_THE_JAR)
    expect(cardRouteOf({ pathname: '/where-it-went', hash: `#${IN_THE_JAR}` })).toBe(IN_THE_JAR)
    expect(cardRouteOf({ pathname: '/', hash: '#dashboard' })).toBeNull()
    expect(isCardRoute({ pathname: '/in-the-jar', hash: '' })).toBe(true)
    expect(resolvePageFromHash('#in-the-jar', () => false)).toBeNull()
  })

  it('rewrites all 11 metadata tags for /in-the-jar while preserving 1-arg default for WIW', () => {
    const sample = `<!doctype html><html><head>
      <title>Token Circles</title>
      <meta name="description" content="desc" />
      <link rel="canonical" href="https://tokencircles.com/" />
      <meta property="og:title" content="t" />
      <meta property="og:description" content="d" />
      <meta property="og:url" content="https://tokencircles.com/" />
      <meta property="og:image" content="https://tokencircles.com/og-image.jpg" />
      <meta property="og:image:alt" content="alt" />
      <meta name="twitter:title" content="t" />
      <meta name="twitter:description" content="d" />
      <meta name="twitter:image" content="https://tokencircles.com/og-image.jpg" />
    </head></html>`

    const wiwOut = cardDocument(sample)
    expect(wiwOut).toContain('<title>Where It Went | Token Circles</title>')
    expect(wiwOut).toContain('https://tokencircles.com/where-it-went')

    const jarOut = cardDocument(sample, IN_THE_JAR_META)
    expect(jarOut).toContain('<title>In the Jar | Token Circles</title>')
    expect(jarOut).toContain('https://tokencircles.com/in-the-jar')
    expect(jarOut).toContain('https://tokencircles.com/og-in-the-jar.jpg')
    expect(jarOut).toContain('how many loaves it buys')
  })

  it('round-trips markCardReturn and takeCardReturn for both cards and legacy 1 value', () => {
    markCardReturn(IN_THE_JAR)
    expect(takeCardReturn()).toBe(IN_THE_JAR)
    expect(takeCardReturn()).toBeNull()

    markCardReturn(WHERE_IT_WENT)
    expect(takeCardReturn()).toBe(WHERE_IT_WENT)

    sessionStorage.setItem('tc-where-it-went-return', '1')
    expect(takeCardReturn()).toBe(WHERE_IT_WENT)
  })

  it('shares one discovery and one entries read across both views without caching errors', async () => {
    const find = vi.fn().mockResolvedValue({
      kind: 'cloud' as const,
      profiles: [{ id: 7, name: 'Personal' }],
    })
    let failFirst = true
    const readEntries = vi.fn(
      async (_src: 'cloud' | 'local', id: number): Promise<ProfileSnapshot> => {
        if (failFirst) {
          failFirst = false
          throw new Error('transient error')
        }
        return { profileId: id, currency: 'EUR', entries: [], categories: [] }
      }
    )
    const readMoney = vi.fn(
      async (_src: 'cloud' | 'local', id: number): Promise<MoneySnapshot> => ({
        profileId: id,
        accounts: [],
        goals: [],
        holdingsTotal: null,
      })
    )

    const source = createEntriesSource({ find, readEntries, readMoney })

    await source.discover()
    await source.discover()
    expect(find).toHaveBeenCalledTimes(1)

    await expect(source.entries(7)).rejects.toThrow('transient error')
    const snap1 = await source.entries(7)
    const snap2 = await source.entries(7)
    expect(snap1).toBe(snap2)
    expect(readEntries).toHaveBeenCalledTimes(2)

    const m1 = await source.money(7)
    const m2 = await source.money(7)
    expect(m1).toBe(m2)
    expect(readMoney).toHaveBeenCalledTimes(1)
  })
})
