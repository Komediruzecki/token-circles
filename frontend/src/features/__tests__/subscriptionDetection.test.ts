import { afterEach, describe, expect, it, vi } from 'vitest'
import { BRANDS } from '../subscriptionBrands'
import { CATALOG_ITEMS } from '../subscriptionCatalog'
import {
  cadenceFromGapDays,
  detectSubscriptions,
  dueDateForRow,
  editDistance,
  matchMerchant,
  MERCHANT_KEYS,
  normalizeMerchantText,
  recentForScan,
  SCAN_WINDOW_DAYS,
  withinEditDistance,
  worthTracking,
} from '../subscriptionDetection'
import type { DetectableTransaction } from '../subscriptionDetection'

const TODAY = '2026-07-16'

/** Expense transaction with statement-ish text. */
function txn(
  description: string,
  amount: number,
  date: string,
  extra: Partial<DetectableTransaction> = {}
): DetectableTransaction {
  return { description, amount, date, type: 'expense', currency: 'EUR', ...extra }
}

function detect(txns: DetectableTransaction[], bills: { name: string }[] = []) {
  return detectSubscriptions(txns, bills, { today: TODAY })
}

describe('normalizeMerchantText', () => {
  it('lowercases, strips punctuation and diacritics, collapses whitespace', () => {
    expect(normalizeMerchantText('NETFLIX.COM  *Amsterdam')).toBe('netflix com amsterdam')
    expect(normalizeMerchantText('CAFÉ Zürich')).toBe('cafe zurich')
    expect(normalizeMerchantText('GOOGLE *Google One')).toBe('google google one')
  })
})

describe('editDistance', () => {
  it('computes small edit distances', () => {
    expect(editDistance('netflix', 'netflix')).toBe(0)
    expect(editDistance('netflx', 'netflix')).toBe(1)
    expect(editDistance('spotefy', 'spotify')).toBe(1)
    expect(editDistance('amazon', 'amzn')).toBe(2)
  })
})

describe('withinEditDistance', () => {
  // The scan asks only "at most this many edits", and stops early; the answer must be editDistance's.
  it('agrees with editDistance on every pair of short words, at every budget', () => {
    const words = ['', 'a', 'ab', 'ba', 'abc', 'netflix', 'netflx', 'nteflix', 'spotify', 'spotefy']
    words.push('amazon', 'amzn', 'amazonprime', 'google', 'goolge', 'youtube', 'yotube', 'xbox')
    for (const a of words) {
      for (const b of words) {
        for (const max of [0, 1, 2, 3]) {
          expect(withinEditDistance(a, b, max), `${a} ${b} ${max}`).toBe(editDistance(a, b) <= max)
        }
      }
    }
  })

  it('reads a word longer than any before it whole', () => {
    const long = 'a'.repeat(90)
    expect(withinEditDistance(long, `${long}b`, 1)).toBe(true)
    expect(withinEditDistance(long, `${long}bc`, 1)).toBe(false)
  })
})

describe('MERCHANT_KEYS', () => {
  // Prepared once when the module loads. It must hold exactly what normalising the catalogue and
  // the brand registry on the spot gives, in the order matchMerchant used to try them.
  it('is the catalogue and the brand registry, normalised, in the order they are tried', () => {
    const aliases: Record<string, string[]> = {
      'Gym membership': ['gym', 'fitness'],
      Internet: ['internet'],
      'Mobile plan': ['mobile'],
    }
    const prepared = (key: string) => {
      const norm = normalizeMerchantText(key)
      return { norm, tokens: norm.split(' ') }
    }
    expect(MERCHANT_KEYS.catalog.map(({ item, keys }) => ({ item, keys }))).toEqual(
      CATALOG_ITEMS.map((item) => ({
        item,
        keys: [item.name, ...(aliases[item.name] ?? [])].map(prepared),
      }))
    )
    expect(MERCHANT_KEYS.brands.map(({ brand, keys }) => ({ brand, keys }))).toEqual(
      BRANDS.map((brand) => ({
        brand,
        keys: [...brand.keywords].sort((a, b) => b.length - a.length).map(prepared),
      }))
    )
  })
})

describe('matchMerchant', () => {
  const cases: [string, string | null][] = [
    ['NETFLIX.COM AMSTERDAM', 'Netflix'],
    ['NETFLX COM', 'Netflix'], // one-letter typo still matches
    ['Spotify P0FF8B1C34', 'Spotify'],
    ['GOOGLE *GOOGLE ONE g.co/helppay#', 'Google One'], // catalog phrase beats bare brand
    ['CLAUDE.AI SUBSCRIPTION', 'Claude'],
    ['ANTHROPIC, PBC', 'Claude'], // brand alias resolves to the Claude identity
    ['To YouTube Premium', 'YouTube Premium'],
    ['HBO MAX MONTH', 'HBO Max'],
    ['MAXIMA MARKET ZAGREB', null], // bare "max" must not substring-match
    ['KONZUM ZAGREB 042', null],
    ['1PASSWORD.COM', '1Password'],
  ]
  for (const [text, expected] of cases) {
    it(`resolves "${text}" -> ${expected}`, () => {
      expect(matchMerchant(text)?.name ?? null).toBe(expected)
    })
  }
})

describe('cadenceFromGapDays', () => {
  it('buckets gaps into frequencies', () => {
    expect(cadenceFromGapDays(7)).toBe('weekly')
    expect(cadenceFromGapDays(14)).toBe('biweekly')
    expect(cadenceFromGapDays(30)).toBe('monthly')
    expect(cadenceFromGapDays(28)).toBe('monthly')
    expect(cadenceFromGapDays(365)).toBe('yearly')
    expect(cadenceFromGapDays(55)).toBeNull()
    expect(cadenceFromGapDays(3)).toBeNull()
  })
})

describe('detectSubscriptions', () => {
  it('detects a stable monthly charge with high confidence and the right cadence', () => {
    const result = detect([
      txn('NETFLIX.COM', 13.99, '2026-04-14'),
      txn('NETFLIX.COM', 13.99, '2026-05-14'),
      txn('NETFLIX.COM', 13.99, '2026-06-14'),
    ])
    expect(result).toHaveLength(1)
    const netflix = result[0]
    expect(netflix.name).toBe('Netflix')
    expect(netflix.frequency).toBe('monthly')
    expect(netflix.confidence).toBe('high')
    expect(netflix.amount).toBeCloseTo(13.99, 2)
    expect(netflix.occurrences).toBe(3)
    expect(netflix.matchedPlan?.price).toBeCloseTo(13.99, 2)
    expect(netflix.suggestedDueDate).toBe('2026-07-14' < TODAY ? '2026-08-14' : '2026-07-14')
    expect(netflix.alreadyTracked).toBe(false)
  })

  it('proposes a single charge that exactly matches a catalogue plan (Claude Pro)', () => {
    const result = detect([txn('CLAUDE.AI SUBSCRIPTION ANTHROPIC', 18.0, '2026-07-02')])
    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('Claude')
    expect(result[0].confidence).toBe('medium')
    expect(result[0].frequency).toBe('monthly')
    expect(result[0].matchedPlan?.label).toBe('Pro')
    expect(result[0].suggestedDueDate).toBe('2026-08-02')
  })

  it('ignores merchants that match nothing', () => {
    expect(detect([txn('KONZUM ZAGREB', 45.12, '2026-07-01')])).toEqual([])
  })

  it('drops a one-off charge matched only via an ambiguous retailer token', () => {
    expect(detect([txn('AMAZON.DE ORDER 402-99', 63.49, '2026-06-21')])).toEqual([])
  })

  it('drops repeated ambiguous-token charges when amounts vary (shopping, not a plan)', () => {
    const result = detect([
      txn('AMAZON.DE 402-1', 63.49, '2026-04-03'),
      txn('AMAZON.DE 402-2', 12.0, '2026-05-11'),
      txn('AMAZON.DE 402-3', 129.9, '2026-06-27'),
    ])
    expect(result).toEqual([])
  })

  it('detects a real Prime cadence hidden among Amazon shopping', () => {
    const result = detect([
      txn('AMAZON PRIME*2B4', 8.99, '2026-04-05'),
      txn('AMAZON.DE ORDER', 63.49, '2026-04-19'),
      txn('AMAZON PRIME*9K1', 8.99, '2026-05-05'),
      txn('AMAZON.DE ORDER', 24.9, '2026-05-22'),
      txn('AMAZON PRIME*3P8', 8.99, '2026-06-05'),
    ])
    expect(result).toHaveLength(1)
    const prime = result[0]
    expect(prime.name).toBe('Amazon Prime')
    expect(prime.amount).toBeCloseTo(8.99, 2)
    expect(prime.frequency).toBe('monthly')
    expect(prime.occurrences).toBe(3)
    expect(prime.confidence).toBe('high')
  })

  it('follows a price change once the new price has recurred', () => {
    const result = detect([
      txn('SPOTIFY', 10.99, '2026-01-03'),
      txn('SPOTIFY', 10.99, '2026-02-03'),
      txn('SPOTIFY', 10.99, '2026-03-03'),
      txn('SPOTIFY', 11.99, '2026-04-03'),
      txn('SPOTIFY', 11.99, '2026-05-03'),
    ])
    expect(result).toHaveLength(1)
    expect(result[0].amount).toBeCloseTo(11.99, 2)
    expect(result[0].name).toBe('Spotify')
  })

  it('detects weekly and yearly cadences', () => {
    const result = detect([
      txn('STRAVA MEMBERSHIP', 11.99, '2025-07-10'),
      txn('STRAVA MEMBERSHIP', 11.99, '2026-07-10'),
      txn('PELOTON APP', 3.0, '2026-06-24'),
      txn('PELOTON APP', 3.0, '2026-07-01'),
      txn('PELOTON APP', 3.0, '2026-07-08'),
    ])
    const strava = result.find((r) => r.name === 'Strava')
    const peloton = result.find((r) => r.name === 'Peloton')
    expect(strava?.frequency).toBe('yearly')
    expect(peloton?.frequency).toBe('weekly')
  })

  it('rolls the suggested due date forward to today or later', () => {
    const result = detect([
      txn('NETFLIX.COM', 13.99, '2026-03-10'),
      txn('NETFLIX.COM', 13.99, '2026-04-10'),
    ])
    // Last charge 2026-04-10 monthly -> 05-10, 06-10, 07-10 all before TODAY (07-16)
    expect(result[0].suggestedDueDate).toBe('2026-08-10')
  })

  it('marks identities that already have a bill/subscription as tracked and sorts them last', () => {
    const result = detect(
      [
        txn('NETFLIX.COM', 13.99, '2026-05-14'),
        txn('NETFLIX.COM', 13.99, '2026-06-14'),
        txn('SPOTIFY', 11.99, '2026-06-01'),
        txn('SPOTIFY', 11.99, '2026-07-01'),
      ],
      [{ name: 'Netflix Premium' }]
    )
    const netflix = result.find((r) => r.name === 'Netflix')
    const spotify = result.find((r) => r.name === 'Spotify')
    expect(netflix?.alreadyTracked).toBe(true)
    expect(spotify?.alreadyTracked).toBe(false)
    expect(result[result.length - 1].name).toBe('Netflix')
  })

  it('only considers expenses (type field or negative amount)', () => {
    const result = detect([
      txn('NETFLIX REFUND', 13.99, '2026-06-20', { type: 'income' }),
      txn('NETFLIX.COM', -13.99, '2026-06-14', { type: null }),
      txn('NETFLIX.COM', 13.99, '2026-05-14', { type: undefined, amount: -13.99 }),
    ])
    expect(result).toHaveLength(1)
    expect(result[0].occurrences).toBe(2)
    expect(result[0].amount).toBeCloseTo(13.99, 2)
  })

  it('reads merchant text from beneficiary/payor fields too', () => {
    const result = detect([
      txn('Card payment', 12.99, '2026-06-03', { beneficiary: 'YouTube Premium' }),
      txn('Card payment', 12.99, '2026-07-03', { beneficiary: 'YouTube Premium' }),
    ])
    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('YouTube Premium')
    expect(result[0].confidence).toBe('high') // 2 stable occurrences + exact plan price
  })

  it('picks the dominant currency and surfaces sample descriptions', () => {
    const result = detect([
      txn('SPOTIFY', 11.99, '2026-05-01', { currency: 'USD' }),
      txn('SPOTIFY', 11.99, '2026-06-01', { currency: 'EUR' }),
      txn('SPOTIFY', 11.99, '2026-07-01', { currency: 'EUR' }),
    ])
    expect(result[0].currency).toBe('EUR')
    expect(result[0].sampleDescriptions).toContain('SPOTIFY')
  })

  it('requires recurrence for generic catalogue aliases like gym', () => {
    expect(detect([txn('FITLIFE GYM ZAGREB', 29.99, '2026-06-04')])).toEqual([])
    const recurring = detect([
      txn('FITLIFE GYM ZAGREB', 29.99, '2026-05-04'),
      txn('FITLIFE GYM ZAGREB', 29.99, '2026-06-04'),
      txn('FITLIFE GYM ZAGREB', 29.99, '2026-07-04'),
    ])
    expect(recurring).toHaveLength(1)
    expect(recurring[0].name).toBe('Gym membership')
    expect(recurring[0].confidence).toBe('high')
  })

  it('handles the statement wordings from the bank import pipeline', () => {
    // Revolut-style "To <merchant>" descriptions
    const result = detect([
      txn('To Netflix', 13.99, '2026-05-14'),
      txn('To Netflix', 13.99, '2026-06-14'),
      txn('To Google One', 1.99, '2026-06-20'),
    ])
    expect(result.map((r) => r.name).sort()).toEqual(['Google One', 'Netflix'])
    const gone = result.find((r) => r.name === 'Google One')
    expect(gone?.matchedPlan?.label).toBe('Basic')
    expect(gone?.confidence).toBe('medium') // single charge but exact plan price
  })

  it('returns an empty list for empty input', () => {
    expect(detect([])).toEqual([])
  })
})

describe('detectSubscriptions without a today', () => {
  const hostZone = process.env.TZ
  afterEach(() => {
    vi.useRealTimers()
    if (hostZone === undefined) delete process.env.TZ
    else process.env.TZ = hostZone
  })

  it('rolls the next charge past the person’s today, not the UTC one', () => {
    // 00:30 on 8 October in Zagreb; UTC is still on the 7th.
    process.env.TZ = 'Europe/Zagreb'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-07T22:30:00Z'))
    const [netflix] = detectSubscriptions([
      txn('NETFLIX.COM', 15.99, '2026-08-07'),
      txn('NETFLIX.COM', 15.99, '2026-09-07'),
    ])
    // Due on 7 October, which is yesterday here.
    expect(netflix?.suggestedDueDate).toBe('2026-11-07')
  })
})

describe('what a scan reads, and what it ticks', () => {
  it('reads the transactions dated inside the 750 days up to now', () => {
    expect(SCAN_WINDOW_DAYS).toBe(750)
    const now = Date.parse('2026-07-16T12:00:00Z')
    const list = [
      txn('NETFLIX.COM', 13.99, '2024-06-26'),
      txn('NETFLIX.COM', 13.99, '2024-06-27'),
      txn('NETFLIX.COM', 13.99, '2026-07-16T08:00:00'),
      txn('NETFLIX.COM', 13.99, ''),
      txn('NETFLIX.COM', 13.99, 'yesterday'),
    ]
    expect(recentForScan(list, now).map((t) => t.date)).toEqual([
      '2024-06-27',
      '2026-07-16T08:00:00',
    ])
  })

  it('ticks what is not a bill yet and is more than a guess', () => {
    const found = detect(
      [
        // Three stable monthly charges: high.
        txn('NETFLIX.COM', 13.99, '2026-04-14'),
        txn('NETFLIX.COM', 13.99, '2026-05-14'),
        txn('NETFLIX.COM', 13.99, '2026-06-14'),
        // One charge at a catalogue price: medium.
        txn('CLAUDE.AI SUBSCRIPTION ANTHROPIC', 18.0, '2026-07-02'),
        // One charge at no known price: low.
        txn('SPOTIFY', 4.21, '2026-07-01'),
        // Already a bill.
        txn('DISNEY PLUS', 8.99, '2026-05-03'),
        txn('DISNEY PLUS', 8.99, '2026-06-03'),
        txn('DISNEY PLUS', 8.99, '2026-07-03'),
      ],
      [{ name: 'Disney+' }]
    )
    const byName = Object.fromEntries(found.map((d) => [d.name, d]))
    expect(byName.Spotify?.confidence).toBe('low')
    expect(byName['Disney+']?.alreadyTracked).toBe(true)
    expect(found.filter(worthTracking).map((d) => d.name)).toEqual(['Netflix', 'Claude'])
  })
})

describe('near-miss words are not brand names', () => {
  // A typo budget is for a statement that drops or swaps a letter of the name ("NETFLX"). It used
  // to take everyday words two letters away for a name: a monthly interest charge became "Internet".
  const cases: [string, string | null][] = [
    ['Account interest', null], // "interest" is two edits from the "internet" alias
    ['Hallway motion sensor', null], // "motion" is one edit from "notion"
    ['Example Cloud storage', null], // "cloud" is one edit from "icloud"
    ['Mobilee top-up', null], // a common word is never matched by its typo
    ['NOTION LABS', 'Notion'],
    ['Home internet', 'Internet'],
  ]
  for (const [text, expected] of cases) {
    it(`resolves "${text}" -> ${expected}`, () => {
      expect(matchMerchant(text)?.name ?? null).toBe(expected)
    })
  }

  it('proposes nothing from three monthly interest charges', () => {
    const found = detect([
      txn('Account interest', 212.4, '2026-04-05'),
      txn('Account interest', 211.65, '2026-05-05'),
      txn('Account interest', 210.9, '2026-06-05'),
    ])
    expect(found.find((d) => d.name === 'Internet')).toBeUndefined()
  })
})

describe('how sure a find is', () => {
  it('keeps two one-off orders at a similar price from a retailer out of the list', () => {
    const found = detect([
      txn('AMAZON MKTPLACE 1A', 58.2, '2026-02-09'),
      txn('AMAZON MKTPLACE 2B', 61.4, '2026-03-11'),
      txn('AMAZON MKTPLACE 3C', 23.1, '2026-06-02'),
    ])
    expect(found).toEqual([])
  })

  it('is not high with gaps that keep no cadence', () => {
    // Monthly three times, then a four-month pause: the median says monthly, the gaps do not agree.
    const [found] = detect([
      txn('NETFLIX.COM', 13.99, '2026-01-14'),
      txn('NETFLIX.COM', 13.99, '2026-02-14'),
      txn('NETFLIX.COM', 13.99, '2026-03-14'),
      txn('NETFLIX.COM', 13.99, '2026-07-14'),
    ])
    expect(found.frequency).toBe('monthly')
    expect(found.confidence).toBe('medium')
  })

  it('is low, not monthly at medium, for two charges a day apart', () => {
    const [found] = detect([
      txn('SPOTIFY', 11.99, '2026-06-01'),
      txn('SPOTIFY', 11.99, '2026-06-02'),
    ])
    expect(found.confidence).toBe('low')
  })

  it('is not high off two charges at a plan price with no cadence between them', () => {
    const [found] = detect([
      txn('YOUTUBE PREMIUM', 12.99, '2026-01-03'),
      txn('YOUTUBE PREMIUM', 12.99, '2026-06-20'),
    ])
    expect(found.confidence).not.toBe('high')
  })

  it('never puts charges in two currencies in one run', () => {
    // 60.28 in kuna is about 8 euros: the same number, not the same price.
    const [found] = detect([
      txn('SPOTIFY', 60.28, '2026-03-01', { currency: 'HRK' }),
      txn('SPOTIFY', 60.28, '2026-04-01', { currency: 'EUR' }),
      txn('SPOTIFY', 60.28, '2026-05-01', { currency: 'HRK' }),
      txn('SPOTIFY', 60.28, '2026-06-01', { currency: 'EUR' }),
    ])
    expect(found.confidence).not.toBe('high')
    expect(found.evidence.charges.every((c) => c.currency === found.currency)).toBe(true)
  })
})

describe('the evidence behind a find', () => {
  it('lists the charges a find was built from, with the spread of its gaps and amounts', () => {
    const [found] = detect([
      txn('MIDJOURNEY INC', 21.37, '2026-04-03', { id: 11, account_id: 7 }),
      txn('MIDJOURNEY INC', 21.12, '2026-05-04', { id: 12, account_id: 7 }),
      txn('MIDJOURNEY INC', 21.84, '2026-06-03', { id: 13, account_id: 7 }),
      txn('MIDJOURNEY INC', 120, '2026-06-10', { id: 14, account_id: 7 }),
    ])
    expect(found.evidence.charges).toEqual([
      {
        id: 11,
        date: '2026-04-03',
        amount: 21.37,
        currency: 'EUR',
        accountId: 7,
        description: 'MIDJOURNEY INC',
      },
      {
        id: 12,
        date: '2026-05-04',
        amount: 21.12,
        currency: 'EUR',
        accountId: 7,
        description: 'MIDJOURNEY INC',
      },
      {
        id: 13,
        date: '2026-06-03',
        amount: 21.84,
        currency: 'EUR',
        accountId: 7,
        description: 'MIDJOURNEY INC',
      },
    ])
    expect(found.evidence.gaps).toEqual({ fewest: 30, median: 30.5, most: 31, steady: 2, count: 2 })
    expect(found.evidence.amounts).toEqual({ lowest: 21.12, highest: 21.84 })
    expect(found.evidence.leftOut).toBe(1)
  })
})

describe('one plan, one find', () => {
  it('merges a brand-name run into the catalogue plan it continues at the same price', () => {
    // The statement said "YOUTUBE PREMIUM" for months, then only "YOUTUBE", at the same price.
    const found = detect([
      ...['2026-01-08', '2026-02-08', '2026-03-08'].map((d) => txn('YOUTUBE PREMIUM', 12.99, d)),
      ...['2026-04-08', '2026-05-08', '2026-06-08'].map((d) => txn('YOUTUBE', 12.99, d)),
    ])
    expect(found.map((d) => d.name)).toEqual(['YouTube Premium'])
    expect(found[0].occurrences).toBe(6)
    expect(found[0].lastDate).toBe('2026-06-08')
    expect(found[0].confidence).toBe('high')
  })

  it('keeps a brand-name run apart from a catalogue plan at another price', () => {
    const found = detect([
      ...['2026-01-08', '2026-02-08', '2026-03-08'].map((d) => txn('YOUTUBE PREMIUM', 12.99, d)),
      ...['2026-04-20', '2026-05-20', '2026-06-20'].map((d) => txn('YOUTUBE', 3.49, d)),
    ])
    expect(found.map((d) => d.name).sort()).toEqual(['YouTube', 'YouTube Premium'])
  })
})

describe('the steady run wins', () => {
  it('finds a small monthly charge behind card purchases that share its name', () => {
    // A store charge every month, and card payments through the same wallet on other days, the
    // latest two at a similar price.
    const found = detect([
      ...['2026-02-04', '2026-03-04', '2026-04-04', '2026-05-04', '2026-06-04'].map((d) =>
        txn('APPLE', 1.49, d)
      ),
      txn('SHOP EXAMPLE - APPLE PAY', 61.2, '2026-03-17'),
      txn('SHOP EXAMPLE - APPLE PAY', 18.4, '2026-05-21'),
      txn('SHOP EXAMPLE - APPLE PAY', 42.3, '2026-06-28'),
      txn('SHOP EXAMPLE - APPLE PAY', 43.1, '2026-07-09'),
    ])
    expect(found).toHaveLength(1)
    expect(found[0].name).toBe('Apple')
    expect(found[0].amount).toBeCloseTo(1.49, 2)
    expect(found[0].frequency).toBe('monthly')
    expect(found[0].occurrences).toBe(5)
  })
})

describe('an old steady price does not win', () => {
  it('follows the current charges when the steady run stopped months before them', () => {
    const [found] = detect([
      ...['2026-01-03', '2026-02-03', '2026-03-03'].map((d) => txn('SPOTIFY', 10.99, d)),
      txn('SPOTIFY', 15.99, '2026-05-02'),
      txn('SPOTIFY', 15.99, '2026-07-10'),
    ])
    expect(found.amount).toBeCloseTo(15.99, 2)
  })
})

// The audit's yearly row: the scan put a yearly renewal, store purchases and a small monthly charge
// under one brand, guessed monthly, and worked the date out from the latest charge. Set to yearly
// at the renewal's price, the row still added the monthly guess's date, 25 days out.
describe('the date a row adds with', () => {
  const renewal = txn('DROPBOX RENEWAL', 119.88, '2026-05-20')
  const found = detect([
    renewal,
    txn('DROPBOX', 3.5, '2026-06-19'),
    txn('DROPBOX', 7.25, '2026-07-10'),
  ])[0]!
  const today = Date.parse(`${TODAY}T00:00:00Z`)

  it('is the one the scan worked out while the price and period are as found', () => {
    expect(found).toMatchObject({
      frequency: 'monthly',
      amount: 7.25,
      suggestedDueDate: '2026-08-10',
    })
    expect(dueDateForRow(found, 7.25, 'monthly', today)).toBe('2026-08-10')
  })

  it('follows the charge closest to the price, a period of the row on', () => {
    expect(dueDateForRow(found, 119.88, 'yearly', today)).toBe('2027-05-20')
    // A price between two charges goes by the nearer one, and a period changed alone by the price.
    expect(dueDateForRow(found, 4, 'monthly', today)).toBe('2026-07-19')
    expect(dueDateForRow(found, 7.25, 'weekly', today)).toBe('2026-07-17')
  })

  it('is never before today', () => {
    // The renewal plus a month is long past: whole months on, to the first date from today.
    expect(dueDateForRow(found, 119.88, 'monthly', today)).toBe('2026-07-20')
  })

  it('goes by the latest of two charges at the same distance from the price', () => {
    const twice = detect([txn('DROPBOX', 10, '2026-05-10'), txn('DROPBOX', 14, '2026-06-12')])[0]!
    expect(dueDateForRow(twice, 12, 'yearly', today)).toBe('2027-06-12')
  })
})
