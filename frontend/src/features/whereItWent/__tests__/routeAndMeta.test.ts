import { describe, expect, it } from 'vitest'
import { cardDocument } from '../../../buildOutputFiles'
import { txBaseValue } from '../../../core/currency'
import { isCardRoute, resolvePageFromHash, WHERE_IT_WENT } from '../../../core/hashRoute'

describe('Where It Went routing, document metadata, and base currency helper', () => {
  it('recognizes /where-it-went, /where-it-went/, and #where-it-went without breaking app routes', () => {
    expect(isCardRoute({ pathname: '/where-it-went', hash: '' })).toBe(true)
    expect(isCardRoute({ pathname: '/where-it-went/', hash: '' })).toBe(true)
    expect(isCardRoute({ pathname: '/', hash: `#${WHERE_IT_WENT}` })).toBe(true)
    expect(isCardRoute({ pathname: '/', hash: '#dashboard' })).toBe(false)
    expect(resolvePageFromHash('#where-it-went', () => false)).toBeNull()
  })

  it('rewrites built HTML metadata for /where-it-went and throws on a missing tag', () => {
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

    const out = cardDocument(sample)
    expect(out).toContain('<title>Where It Went | Token Circles</title>')
    expect(out).toContain('https://tokencircles.com/where-it-went')
    expect(out).toContain('https://tokencircles.com/og-where-it-went.jpg')

    expect(() => cardDocument('<html><head><title>x</title></head></html>')).toThrow(
      /cardDocument: missing/
    )
  })

  it('converts txBaseValue against an explicit profile base currency', () => {
    const tx = { amount: 100, amount_local: null, currency: 'EUR' }
    expect(txBaseValue(tx, 'EUR')).toBe(100)
    const usd = txBaseValue(tx, 'USD')
    expect(usd).toBeGreaterThan(100)
  })
})
