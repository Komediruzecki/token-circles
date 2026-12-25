/** What the page reads from a text, keeps on the device, and says about a year. Invented amounts. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HR_PAY_YEARS } from '../../../../../shared/pay/hr'
import { HR_TOWNS, townByCode, ZAGREB } from '../../../../../shared/pay/hrTowns'
import { deviceOwner } from '../../../core/deviceOwner'
import { forgetProfileLocalKeys } from '../../../core/storage/exampleProfiles'
import { MAX_AMOUNT } from '../payAdvanced'
import {
  amountNote,
  DEFAULT_SETTINGS,
  euro,
  olderYearNote,
  parseAmount,
  payAnswer,
  payYear,
  readSettings,
  saveSettings,
  SETTINGS_PREFIX,
  shownAmount,
  yearChoices,
} from '../payForm'
import { costTip, paySources, pillarTip, ratePair, taxTip, townName } from '../payWords'
import type { PaySettings } from '../payForm'

const ask = (part: Partial<PaySettings>): PaySettings => ({ ...DEFAULT_SETTINGS, ...part })
const parts = (settings: PaySettings, year: number) => {
  const answer = payAnswer(settings, year)
  return { answer, month: answer.month! }
}

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('an amount as people write it', () => {
  it.each([
    ['3500', 350000],
    ['3.500', 350000],
    ['3,500', 350000],
    ['3500.5', 350050],
    ['3500,5', 350050],
    ['3.500,50', 350050],
    ['3,500.50', 350050],
    ['1.234.567,89', 123456789],
    ['1,234,567', 123456700],
    ['€ 2 000', 200000],
    ['2000 kn', 200000],
    ['3500.', 350000],
    [',75', 75],
    ['0', 0],
  ])('reads %s', (text, cents) => {
    expect(parseAmount(text)).toBe(cents)
  })

  it.each(['', ' ', 'abc', '.', '€'])('finds no amount in "%s"', (text) => {
    expect(parseAmount(text)).toBeNull()
  })

  it('shows it back with its thousands, and cents only where there are some', () => {
    expect(shownAmount(350000)).toBe('3,500')
    expect(shownAmount(350050)).toBe('3,500.50')
    expect(shownAmount(null)).toBe('')
    expect(shownAmount(0)).toBe('')
    for (const cents of [1, 105, 238657, 100000000]) {
      expect(parseAmount(shownAmount(cents))).toBe(cents)
    }
  })
})

describe('what the device keeps', () => {
  it('gives back what was saved', () => {
    const settings = ask({ from: 'net', amount: 150000, year: 2027, town: 3735, children: 2 })
    saveSettings('local:7', settings)
    expect(readSettings('local:7')).toEqual(settings)
  })

  it('keeps an emptied field empty', () => {
    saveSettings('local:7', ask({ amount: null }))
    expect(readSettings('local:7').amount).toBeNull()
  })

  it('loses only the value that is spoiled', () => {
    localStorage.setItem(
      `${SETTINGS_PREFIX}local:7`,
      JSON.stringify({ from: 'up', amount: -5, year: 1999, town: 1, children: 2.5 })
    )
    expect(readSettings('local:7')).toEqual(DEFAULT_SETTINGS)
    localStorage.setItem(`${SETTINGS_PREFIX}local:7`, JSON.stringify({ amount: '7', children: 3 }))
    expect(readSettings('local:7')).toEqual(ask({ children: 3 }))
  })

  it.each(['{', 'null', '[]', '7'])('starts fresh from %s', (text) => {
    localStorage.setItem(`${SETTINGS_PREFIX}local:7`, text)
    expect(readSettings('local:7')).toEqual(DEFAULT_SETTINGS)
  })

  it('works with storage switched off', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('off')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('off')
    })
    expect(readSettings('local:7')).toEqual(DEFAULT_SETTINGS)
    expect(() => {
      saveSettings('local:7', DEFAULT_SETTINGS)
    }).not.toThrow()
  })
})

describe('whose it is', () => {
  it('keeps one profile out of the other', () => {
    saveSettings('local:1', ask({ amount: 350000 }))
    expect(readSettings('local:2')).toEqual(DEFAULT_SETTINGS)
    expect(readSettings('local:1').amount).toBe(350000)
  })

  it("keeps a local profile out of an account's with the same id", () => {
    localStorage.setItem('currentProfileId', '2')
    localStorage.setItem('finance_storage_mode', 'self-hosted')
    const account = deviceOwner()
    saveSettings(account, ask({ amount: 350000 }))
    localStorage.setItem('finance_storage_mode', 'serverless')
    expect(deviceOwner()).not.toBe(account)
    expect(readSettings(deviceOwner())).toEqual(DEFAULT_SETTINGS)
  })

  it('goes when the example profiles start over, which are local', () => {
    localStorage.setItem('currentProfileId', '7')
    localStorage.setItem('finance_storage_mode', 'serverless')
    saveSettings(deviceOwner(), ask({ amount: 350000 }))
    forgetProfileLocalKeys([7])
    expect(readSettings(deviceOwner())).toEqual(DEFAULT_SETTINGS)
  })
})

describe('the year', () => {
  it('follows the calendar, and starts at the first year with rules', () => {
    expect(payYear('2026-12-31')).toBe(2026)
    expect(payYear('2027-01-01')).toBe(2027)
    expect(payYear('2019-06-01')).toBe(HR_PAY_YEARS[0])
  })

  it('offers every year with rules, and this one before its rules are in', () => {
    expect(yearChoices(2026)).toEqual([...HR_PAY_YEARS])
    expect(yearChoices(2031)).toEqual([...HR_PAY_YEARS, 2031])
  })

  it('says nothing when the rules and the rates are the year asked for', () => {
    expect(olderYearNote(2027, 2027, 2027)).toBe('')
  })

  it('names what is older, and the year that stands in', () => {
    expect(olderYearNote(2028, 2027, 2027)).toBe(
      "No 2028 rules or town rates here yet. Counted with 2027's."
    )
    expect(olderYearNote(2028, 2028, 2027)).toBe(
      "No 2028 town rates here yet. Counted with 2027's."
    )
    expect(olderYearNote(2028, 2027, 2028)).toBe("No 2028 rules here yet. Counted with 2027's.")
    expect(olderYearNote(2029, 2028, 2027)).toBe(
      'No 2029 rules or town rates here yet. Counted with the 2028 rules and 2027 town rates.'
    )
  })

  it('answers a year past the last one with the last one, and says so', () => {
    const { answer } = parts(ask({}), 2031)
    expect([answer.year, answer.rules.year, answer.townYear]).toEqual([
      2031,
      HR_PAY_YEARS.at(-1),
      HR_PAY_YEARS.at(-1),
    ])
  })
})

describe('the answer', () => {
  it('counts from the gross', () => {
    const { month } = parts(ask({ amount: 350000, town: 3735 }), 2026)
    expect(euro(month.net)).toBe('€2,360.00')
  })

  it('finds the gross for a net, and that gross gives the net', () => {
    const { month } = parts(ask({ from: 'net', amount: 236000, town: 3735 }), 2026)
    expect(month.gross).toBe(350000)
    expect(month.net).toBe(236000)
  })

  it('has none for no amount, zero, or one over the limit', () => {
    for (const amount of [null, 0, MAX_AMOUNT + 1]) {
      expect(payAnswer(ask({ amount }), 2026).month).toBeNull()
    }
  })

  it('is in euro whatever currency the app is set to', () => {
    localStorage.setItem('localCurrency', 'USD')
    expect(euro(137000)).toBe('€1,370.00')
  })
})

describe('the line under the amount', () => {
  const note = (part: Partial<PaySettings>, year = 2026) => {
    const settings = ask(part)
    return amountNote(settings, payAnswer(settings, year))
  }

  it('is empty for an ordinary pay and for an empty field', () => {
    expect(note({ amount: 200000 })).toBe('')
    expect(note({ amount: null })).toBe('')
  })

  it('names the limit', () => {
    expect(note({ amount: MAX_AMOUNT + 1 })).toBe('Up to €1,000,000 a month.')
  })

  it('names the minimum of the year', () => {
    expect(note({ amount: 104999 })).toBe('Under the 2026 full-time minimum, €1,050 gross.')
    expect(note({ amount: 105000 })).toBe('')
    expect(note({ amount: 105000 }, 2027)).toContain('2027 full-time minimum')
  })

  it('says a cap is worked out only where it decides the answer', () => {
    expect(note({ amount: 1299600 }, 2027)).toBe('')
    expect(note({ amount: 1299601 }, 2027)).toContain('€12,996 follows from the average pay')
    expect(note({ amount: 1299601 }, 2026)).toBe('')
  })
})

describe('the words behind each i', () => {
  const pillar = (settings: PaySettings, id: string, year = 2026) => {
    const { answer, month } = parts(settings, year)
    return pillarTip(
      answer,
      month.withheld.find((p) => p.id === id)
    )
  }

  it('says what a low pay is charged on', () => {
    expect(pillar(ask({ amount: 100000 }), 'pillar1')).toBe(
      '15% for the state pension. Gross under €1,300 is charged on less: €850.00 instead of €1,000.00.'
    )
    expect(pillar(ask({ amount: 100000 }), 'pillar2')).toBe('5% into your own pension fund.')
  })

  it('says the most a high pay is charged on', () => {
    expect(pillar(ask({ amount: 2000000 }), 'pillar1')).toContain('Charged on €11,958.00 at most.')
    expect(pillar(ask({ amount: 1195800 }), 'pillar2')).not.toContain('at most')
  })

  it('walks through the tax with the numbers on screen', () => {
    expect(taxTip(payAnswer(ask({ amount: 200000 }), 2026))).toBe(
      '€1,600.00 after pensions, less the untaxed €600.00. 23% of €1,000.00 is €230.00.'
    )
    expect(taxTip(payAnswer(ask({ amount: 60000 }), 2026))).toMatch(/ Nothing is left to tax\.$/)
  })

  it('names both rates of a high pay', () => {
    const tip = taxTip(payAnswer(ask({ amount: 1000000 }), 2026))
    expect(tip).toContain('23% of €5,000.00 and 33% of €2,400.00 is €1,942.00.')
  })

  it('says where the tax is halved', () => {
    const half = HR_TOWNS.find((town) => town.half)!
    const tip = taxTip(payAnswer(ask({ amount: 200000, town: half.code }), 2026))
    expect(tip).toContain(`People who live in ${townName(half)} pay half of it.`)
  })

  it("adds up the employer's cost", () => {
    expect(costTip(payAnswer(ask({ amount: 200000 }), 2026))).toBe(
      'The gross and €330.00 for health insurance (16.5%), paid on top.'
    )
  })

  it('says nothing while there is no answer', () => {
    const empty = payAnswer(ask({ amount: null }), 2026)
    expect([pillarTip(empty, undefined), taxTip(empty), costTip(empty)]).toEqual(['', '', ''])
  })
})

describe('names and sources', () => {
  it('writes the first of two names in a line of text', () => {
    expect(townName(townByCode(3743)!)).toBe('Rovinj')
    expect(townName(townByCode(ZAGREB)!)).toBe('Zagreb')
    expect(ratePair([2300, 3300])).toBe('23% / 33%')
  })

  it.each([...HR_PAY_YEARS])('links every number of %i to where it is written', (year) => {
    const sources = paySources(payAnswer(ask({}), year))
    expect(sources).toHaveLength(9)
    for (const source of sources) {
      expect(source.href, source.name).toMatch(
        /^https:\/\/(narodne-novine\.nn|porezna-uprava\.gov)\.hr\//
      )
      expect(source.value, source.name).toMatch(/\d/)
      expect(source.link, source.name).toMatch(/^(Official Gazette \d+\/\d\d|Tax administration)$/)
    }
  })

  it('says which decision a town’s rates come from', () => {
    for (const town of HR_TOWNS) {
      const from = paySources(payAnswer(ask({ town: town.code }), 2027))[6]!.from
      expect(from, town.name).toMatch(/^Town decision, Official Gazette \d/)
    }
  })
})
