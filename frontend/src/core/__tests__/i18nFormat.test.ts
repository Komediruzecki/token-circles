/**
 * Numbers, money, lists and the order of names (shared/i18n/format.ts), and dates
 * (shared/dateFormat.ts). English is held to what the app wrote when each page spelled its own.
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  formatDate,
  formatMoment,
  monthName,
  monthNames,
  weekdayName,
} from '../../../../shared/dateFormat'
import {
  compareText,
  currencyDigits,
  currencySymbol,
  formatAmount,
  formatFixed,
  formatInField,
  formatList,
  formatMoney,
  formatNumber,
  formatPercent,
  shortSymbol,
} from '../../../../shared/i18n/format'
import { resetLanguageForTests, withLanguage } from '../../../../shared/i18n/testing'

const VALUES = [0, -0, 1, -1, 0.004, -0.004, 0.5, 999.995, 1234.5, -1234.567, 1e6, 1e15, NaN]
const OPTIONS: Intl.NumberFormatOptions[] = [
  {},
  { maximumFractionDigits: 0 },
  { maximumFractionDigits: 6 },
  { minimumFractionDigits: 2, maximumFractionDigits: 2 },
  { useGrouping: false, maximumSignificantDigits: 15 },
]
const CURRENCIES = ['EUR', 'USD', 'CAD', 'CHF', 'JPY', 'CZK']

/** What a page reads, with the no-break spaces of `Intl` made plain. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ')

afterEach(resetLanguageForTests)

describe('in English', () => {
  it('a number is what en-US writes, letter for letter', () => {
    for (const options of OPTIONS) {
      for (const value of VALUES) {
        expect(formatNumber(value, options)).toBe(value.toLocaleString('en-US', options))
      }
    }
    expect(formatAmount(1234.5)).toBe('1,234.50')
  })

  it('money too, in every currency, and compact on an axis', () => {
    const compact = { notation: 'compact', maximumFractionDigits: 1 } as const
    for (const currency of CURRENCIES) {
      for (const options of [{}, { maximumFractionDigits: 0, minimumFractionDigits: 0 }, compact]) {
        const before = new Intl.NumberFormat('en-US', { style: 'currency', currency, ...options })
        for (const value of VALUES) {
          expect(formatMoney(value, currency, options)).toBe(before.format(value))
        }
      }
    }
  })

  it('a code nobody uses is refused, as it was', () => {
    expect(() => formatMoney(1, 'nope')).toThrow(RangeError)
    expect(currencySymbol('nope')).toBe('nope')
  })

  it('a symbol, the decimals of a currency, a percentage and a list', () => {
    expect(['EUR', 'USD', 'CAD', 'CHF'].map(currencySymbol)).toEqual(['€', '$', 'CA$', 'CHF'])
    // The West African franc's is "F CFA": in one piece where it stands right before a number.
    expect(['EUR', 'CHF', 'XOF'].map(shortSymbol)).toEqual(['€', 'CHF', 'FCFA'])
    expect(['EUR', 'JPY', 'KWD'].map(currencyDigits)).toEqual([2, 0, 3])
    expect([
      formatPercent(11.5, { maximumFractionDigits: 1 }),
      formatPercent(12, { maximumFractionDigits: 1 }),
      formatPercent(-3.25),
    ]).toEqual(['11.5%', '12%', '-3%'])
    expect([[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map(formatList)).toEqual([
      '',
      'a',
      'a and b',
      'a, b and c',
    ])
  })

  it('a number cut to its decimals is what toFixed writes, 1.005 too', () => {
    const odd = [1.005, 8.345, 0.5, 1.5, 2.5, -1.005, 1234.56789, 1e-9, -0.004, 99.995, NaN]
    for (const decimals of [0, 1, 2, 4]) {
      for (const value of [...VALUES, ...odd]) {
        expect(formatFixed(value, decimals)).toBe(value.toFixed(decimals))
      }
    }
  })

  it('names keep the order the device gives them', () => {
    const names = ['Zagreb', 'Čakovec', 'cavtat', 'Đakovo', 'Dubrovnik']
    expect([...names].sort(compareText)).toEqual([...names].sort((a, b) => a.localeCompare(b)))
  })
})

describe('in Croatian', () => {
  it('numbers and money have a comma for the decimals and the sign behind', () => {
    withLanguage('hr', () => {
      expect(formatNumber(1234567.5)).toBe('1.234.567,5')
      expect(formatAmount(1234.5)).toBe('1.234,50')
      expect(formatFixed(1.005, 2)).toBe('1,00')
      expect(plain(formatMoney(1234.56, 'EUR'))).toBe('1.234,56 €')
      expect(plain(formatPercent(11.5, { maximumFractionDigits: 1 }))).toBe('11,5 %')
      expect(currencySymbol('EUR')).toBe('€')
      expect(formatList(['najam', 'struja', 'voda'])).toBe('najam, struja i voda')
    })
  })

  it('a minus is the one the pages write themselves', () => {
    withLanguage('hr', () => {
      expect(formatNumber(-12.5)).toBe('-12,5')
      expect(plain(formatMoney(-12.5, 'EUR'))).toBe('-12,50 €')
    })
  })

  it('Č comes after every C, and Đ after every D', () => {
    const names = [
      'Zagreb',
      'Čakovec',
      'Cavtat',
      'Đakovo',
      'Dubrovnik',
      'Šibenik',
      'Split',
      'Crikvenica',
    ]
    expect(withLanguage('hr', () => [...names].sort(compareText)).join(' ')).toBe(
      'Cavtat Crikvenica Čakovec Dubrovnik Đakovo Split Šibenik Zagreb'
    )
  })

  it('a month changes its form inside a date', () => {
    withLanguage('hr', () => {
      expect(formatDate('2026-11-04')).toBe('4. stu 2026.')
      expect(formatDate('2026-11-04', 'dayLong')).toBe('4. studenoga 2026.')
      expect(formatDate('2026-11-04', 'dayMonth')).toBe('4. stu')
      expect(formatDate('2026-11-04', 'dayMonthLong')).toBe('4. studenoga')
      expect(formatDate('2026-11', 'month')).toBe('stu 2026.')
      expect(formatDate('2026-11', 'monthLong')).toBe('studeni 2026.')
      expect(formatMoment(new Date(2026, 10, 4, 15, 30))).toBe('4. stu 2026. 15:30')
      expect([monthName('2026-11-04'), monthName(9, 'long')]).toEqual(['stu', 'rujan'])
      expect(monthNames('long')[0]).toBe('siječanj')
      expect([weekdayName(0), weekdayName(3, 'long')]).toEqual(['ned', 'srijeda'])
      expect(formatDate('soon')).toBe('soon')
    })
  })
})

describe('in the test language', () => {
  it('each is marked as written here, and what a person wrote is not', () => {
    withLanguage('en-XA', () => {
      expect(formatMoney(1234.5, 'EUR')).toBe('€1٬234٫50')
      expect(formatInField(1234.5)).toBe('1,234.5')
      expect(formatPercent(11.5, { maximumFractionDigits: 1 })).toBe('11٫5٪')
      expect(formatDate('2026-11-04')).toBe('⟦4 Ñöṽ 2026⟧')
      expect(monthName(11, 'long')).toBe('⟦Ñöṽéɱƀéŕ⟧')
      expect(formatList(['Rent', 'Power', 'Water'])).toBe('Rent⟦, ⟧Power⟦ àñď ⟧Water')
    })
  })
})

describe('the months and the days, in English', () => {
  it('are the names the app always wrote: September is Sep', () => {
    expect(monthNames().join(' ')).toBe('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec')
    expect(monthNames('long')[8]).toBe('September')
    expect([monthName(9), monthName('2026-09-30', 'long'), monthName(13)]).toEqual([
      'Sep',
      'September',
      '',
    ])
    expect([0, 1, 2, 3, 4, 5, 6].map((day) => weekdayName(day))).toEqual(
      'Sun Mon Tue Wed Thu Fri Sat'.split(' ')
    )
    expect(weekdayName(3, 'long')).toBe('Wednesday')
  })
})
