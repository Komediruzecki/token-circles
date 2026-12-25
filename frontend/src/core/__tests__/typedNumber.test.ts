/**
 * The one reader for typed numbers: how "1.150", "1,150", "1 150" and "1.150,50" come out in an
 * amount and in a quantity, what is refused, and the writers a form opens a stored value with.
 */
/* eslint-disable sonarjs/no-floating-point-equality -- a typed decimal must read as exactly the
   double its digits name ("1,15" is 1.15, not a float a hair off it), so these compare exactly. */
import { describe, expect, it } from 'vitest'
import { withLanguage } from '../../../../shared/i18n/testing'
import {
  amountAtRest,
  belowZero,
  quantityAtRest,
  readAmount,
  readQuantity,
  readTyped,
  sentAmount,
  turnedAmount,
  typedAmount,
  typedQuantity,
  unitPriceAtRest,
  writeAmount,
  writeHolding,
  writeNumber,
  writeQuantity,
} from '../typedNumber'

describe('an amount as people type one', () => {
  it.each([
    ['1150', 1150],
    ['1.150', 1150],
    ['1,150', 1150],
    ['1 150', 1150],
    ['1\u00a0150', 1150],
    ['1\u202f150', 1150],
    ['1\u2009150', 1150],
    ["1'150", 1150],
    ['1’150', 1150],
    ['230.000', 230000],
    ['12.000', 12000],
    ['999,999', 999999],
    ['1.250.000', 1250000],
    ['1,250,000', 1250000],
    ['1 250 000', 1250000],
    ['1.150,50', 1150.5],
    ['1,150.50', 1150.5],
    ['1 150,50', 1150.5],
    ["1'150.50", 1150.5],
    ['1.250.000,50', 1250000.5],
    ['1,250,000.50', 1250000.5],
    ['1.234,5', 1234.5],
    ['9,5', 9.5],
    ['9.5', 9.5],
    ['9,50', 9.5],
    ['0,5', 0.5],
    ['0.500', 0.5],
    ['0,125', 0.125],
    ['012.345', 12.345],
    ['1234.567', 1234.567],
    ['1.1500', 1.15],
    ['12.3456', 12.3456],
    ['.5', 0.5],
    [',50', 0.5],
    ['12.', 12],
    ['12,', 12],
    ['007', 7],
    ['0', 0],
    ['-0', 0],
    ['-12', -12],
    ['+12', 12],
    ['−12', -12],
    ['-1.150', -1150],
    ['−1.150,50', -1150.5],
    ['€1,234.50', 1234.5],
    ['1.234,50 €', 1234.5],
    ['-€12', -12],
    ['€-12', -12],
    ['$ 1,150', 1150],
    ['EUR 1.150', 1150],
    ['1150 kn', 1150],
    ['12,000 km', 12000],
    ['5.4%', 5.4],
    ['  1.150  ', 1150],
  ])('reads %s as %s', (text, value) => {
    expect(readAmount(text)).toBe(value)
  })

  it.each([
    '',
    '   ',
    'abc',
    '€',
    '%',
    '.',
    ',',
    '-',
    '−',
    '.,',
    '12.34.56',
    '1,2,3.50',
    '1.23.456',
    '1.2345.678',
    '1234.567.890',
    '0.250.000',
    '1.234,56,7',
    '1,234.567.89',
    '1.234.5',
    '12,34.5',
    '1..5',
    '1,,5',
    '12-5',
    '--12',
    '12a5',
    '1e5',
    '1.2.3e4',
    'Infinity',
    'NaN',
    '0x10',
    '+-12',
    'about 900',
    '900 or so',
    '12abc',
    'abc12',
    'eur 12',
    '-+12',
  ])('refuses %j', (text) => {
    expect(readAmount(text)).toBeNull()
  })
})

describe('a quantity as people type one', () => {
  it.each([
    ['1.150', 1.15],
    ['1,150', 1.15],
    ['1,559', 1.559],
    ['7,5345', 7.5345],
    ['1 150', 1150],
    ['1.150,50', 1150.5],
    ['1,150.50', 1150.5],
    ['1.250.000', 1250000],
    ['9,5', 9.5],
    ['0.500', 0.5],
    ['3.875%', 3.875],
    ['-0,25', -0.25],
    ['12.000', 12],
  ])('reads %s as %s', (text, value) => {
    expect(readQuantity(text)).toBe(value)
  })

  it.each(['abc', '', '12.34.56', '1,2,3.50', '1.23.456'])('refuses %j', (text) => {
    expect(readQuantity(text)).toBeNull()
  })
})

describe('what a form check is handed', () => {
  it('is null for a blank field, the number, or the text for the check to refuse', () => {
    expect(typedAmount('')).toBeNull()
    expect(typedAmount('  ')).toBeNull()
    expect(typedAmount('1.150')).toBe(1150)
    expect(typedAmount(' 12.34.56 ')).toBe('12.34.56')
    expect(typedAmount('abc')).toBe('abc')
    expect(typedQuantity('1,150')).toBe(1.15)
    expect(typedQuantity('x')).toBe('x')
    // A text the runtimes' Number() would still read is no number to them either.
    for (const text of ['1e5', '0x10', '1E3']) {
      expect(typedAmount(text)).toBe('NaN')
      expect(Number.isFinite(Number(typedAmount(text)))).toBe(false)
    }
  })

  it('reads Car Costs as its fields ask, keeping a text that is no number for the check', () => {
    expect(readTyped('1,559', 'quantity')).toBeCloseTo(1.559, 10)
    expect(readTyped('1,559', 'amount')).toBe(1559)
    expect(readTyped('12.000 km', 'amount')).toBe(12000)
    expect(readTyped('3,875%', 'quantity')).toBe(3.875)
    expect(readTyped('', 'amount')).toBeNull()
    expect(readTyped('12.34.56', 'amount')).toBe('12.34.56')
  })
})

/** A small seeded generator, so a failure names an amount that can be run again. */
function amounts(seed: number, count: number): number[] {
  let state = seed
  const next = () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    // Every size from cents to a billion, evenly by the number of digits.
    const digits = 1 + Math.floor(next() * 12)
    const cents = Math.floor(next() * 10 ** digits)
    out.push((next() < 0.15 ? -cents : cents) / 100 || 0)
  }
  return out
}

/** The ways an amount is written: English, German, French (two kinds of space) and Swiss. */
const WAYS: [string, (value: number) => string][] = [
  ['English', (v) => v.toLocaleString('en-US', { maximumFractionDigits: 2 })],
  ['German', (v) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 })],
  ['French', (v) => v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })],
  ['French with a plain space', (v) => v.toLocaleString('fr-FR').replace(/\s/g, ' ')],
  ['Swiss', (v) => v.toLocaleString('de-CH', { maximumFractionDigits: 2 })],
  [
    "Swiss with '",
    (v) => v.toLocaleString('de-CH', { maximumFractionDigits: 2 }).replace(/’/g, "'"),
  ],
  ['English with its cents', (v) => v.toLocaleString('en-US', { minimumFractionDigits: 2 })],
  ['German with its cents', (v) => v.toLocaleString('de-DE', { minimumFractionDigits: 2 })],
  ['as the form writes it', (v) => writeAmount(v)],
]

describe('any amount to the cent, written any of the ways people write one', () => {
  const values = [...amounts(20261223, 4000), 0, 0.01, 0.1, 1, 999, 1000, 1000.01, 1150.5, -1150.5]
  it.each(WAYS)('reads back as itself, written the %s way', (_way, write) => {
    const wrong = values
      .map((value) => ({ value, text: write(value) }))
      .filter(({ value, text }) => !Object.is(readAmount(text), value))
    expect(wrong).toEqual([])
  })
})

describe('the writers a form opens a stored value with', () => {
  it.each([
    [1234.567, '1234.57'],
    [0.125, '0.13'],
    [1000, '1000'],
    [1234567.891, '1234567.89'],
    [1e-7, '0'],
    [-1234.567, '-1234.57'],
    [-0.001, '0'],
    [12.5, '12.5'],
  ])('writes the amount %s as %s', (value, text) => {
    expect(writeAmount(value)).toBe(text)
  })

  it.each([1234.567, 0.125, 1000, 1234567.891, 1e-7, -1234.567, 12.5])(
    'writes an amount of %s that reads back as itself to the cent, never a thousand times it',
    (value) => {
      expect(readAmount(writeAmount(value))).toBe(Math.round(value * 100) / 100 || 0)
    }
  )

  it.each([
    [1234.567, '1234.567'],
    [0.125, '0.125'],
    [1000, '1000'],
    [1234567.891, '1234567.891'],
    [1e-7, '0.0000001'],
    [-3.875, '-3.875'],
    [7.53450001, '7.53450001'],
    [1e21, '1000000000000000000000'],
  ])('writes the quantity %s as %s, with every decimal it has', (value, text) => {
    expect(writeQuantity(value)).toBe(text)
    expect(readQuantity(writeQuantity(value))).toBe(value)
  })

  it('writes a number for the eye with its thousands and no decimals it does not have', () => {
    expect(writeNumber(12000)).toBe('12,000')
    expect(writeNumber(6.5, 2)).toBe('6.5')
  })
})

describe('a stored number in a field, in every language', () => {
  const amounts = [0, 0.5, 12, 12.3, 999.99, 1150, 1234.56, -45.1, 1234567.89]
  const quantities = [0, 0.125, 1.15, 1.125, 12, 1234.567, 0.00000012, -3.75, 98765.4321]

  it.each(['en', 'hr', 'en-XA'] as const)('is taken back as it was, in %s', (language) => {
    withLanguage(language, () => {
      expect(amounts.map((value) => readAmount(writeAmount(value)))).toEqual(amounts)
      expect(quantities.map((value) => readQuantity(writeQuantity(value)))).toEqual(quantities)
      expect(quantities.map((value) => readQuantity(writeHolding(value)))).toEqual(quantities)
    })
  })

  it('has the language’s own mark before its decimals', () => {
    expect(withLanguage('hr', () => [writeAmount(1234.5), writeQuantity(0.125)])).toEqual([
      '1234,5',
      '0,125',
    ])
    expect(withLanguage('hr', () => [writeHolding(1.15), writeNumber(1234567)])).toEqual([
      '1,15',
      '1.234.567',
    ])
  })
})

describe('an amount once nobody types in it', () => {
  it.each([
    ['', ''],
    ['0', '0'],
    ['45', '45'],
    ['4500', '4,500'],
    // What it was read as, so a mark that was meant for the decimals shows.
    ['1.150', '1,150'],
    ['1.150,5', '1,150.50'],
    ['12,5', '12.50'],
    ['12.50', '12.50'],
    ['12.00', '12.00'],
    ['1 234 567', '1,234,567'],
    ['€ 4500', '4,500'],
    ['-20', '-20'],
    // No amount to the cent, or none at all: as it was typed, for the check to say what is wrong.
    ['1234.567', '1234.567'],
    ['about 900', 'about 900'],
    ['12.34.56', '12.34.56'],
  ])('%j is %j', (typed, shown) => {
    expect(amountAtRest(typed)).toBe(shown)
    // Read again it is the same amount.
    expect(readAmount(shown)).toBe(readAmount(typed))
  })

  it('has the marks of the language, and those are read back', () => {
    withLanguage('hr', () => {
      expect(amountAtRest('4500')).toBe('4.500')
      expect(amountAtRest('1234.5')).toBe('1.234,50')
      expect(readAmount('4.500')).toBe(4500)
      expect(readAmount('1.234,50')).toBe(1234.5)
    })
    // The test language's marks could not be read back, so a field never has them.
    withLanguage('en-XA', () => {
      expect(readAmount(amountAtRest('1234.5'))).toBe(1234.5)
    })
  })
})

describe('a rate or a count once nobody types in it', () => {
  it.each([
    ['', ''],
    ['15,9', '15.9'],
    ['3.875', '3.875'],
    ['3,875', '3.875'],
    ['15.9 %', '15.9'],
    ['360', '360'],
    ['high', 'high'],
  ])('%j is %j', (typed, shown) => {
    expect(quantityAtRest(typed)).toBe(shown)
    expect(readQuantity(shown)).toBe(readQuantity(typed))
  })
})

describe("a price per share's text once nobody types in it", () => {
  it.each([
    ['101', '101'],
    ['1250,5', '1,250.50'],
    // One and fifteen hundredths: a price of one share is read as a quantity.
    ['1.150', '1.15'],
    ['101.2537', '101.2537'],
    ['0.000000123456789', '0.000000123456789'],
    ['', ''],
    ['high', 'high'],
  ])('%j is %j', (typed, shown) => {
    expect(unitPriceAtRest(typed)).toBe(shown)
  })
})

describe('a holding whose row holds no number', () => {
  it('still opens, as it did', () => {
    expect(['12.5', null].map(writeHolding)).toEqual(['12.5', '0'])
  })
})

describe('an amount field opened on a stored amount', () => {
  /** Stored values with 0 to 6 decimals, from cents to millions, a few negative. */
  const stored = (seed: number, count: number): number[] => {
    let state = seed
    const next = () => {
      state = (state * 1103515245 + 12345) % 2147483648
      return state / 2147483648
    }
    return Array.from({ length: count }, () => {
      const decimals = Math.floor(next() * 7)
      const value = Math.floor(next() * 10 ** (1 + Math.floor(next() * 7)) * 10 ** decimals)
      return (next() < 0.15 ? -value : value) / 10 ** decimals || 0
    })
  }
  const values = [...stored(20261223, 3000), 12.345, 15000.555, 0.30000000000000004, 1e-7]

  it('sends the stored value while the field holds what it opened with', () => {
    expect(values.filter((value) => sentAmount(writeAmount(value), value) !== value)).toEqual([])
  })

  it('reads anything typed as typed, the shown text with a digit more included', () => {
    const wrong = values.filter((value) => {
      const typed = `${writeAmount(value)}1`
      return !Object.is(sentAmount(typed, value), typedAmount(typed))
    })
    expect(wrong).toEqual([])
  })

  it('reads a field opened on nothing as typed', () => {
    expect(sentAmount('1.150', null)).toBe(1150)
    expect(sentAmount('', undefined)).toBeNull()
  })
})

describe('a typed amount turned below zero, and back', () => {
  it.each([
    ['535.90', '-535.90', false],
    ['-535.90', '535.90', true],
    ['1.150,50', '-1.150,50', false],
    ['+20', '-20', false],
    ['−20', '20', true],
    ['€-20', '20', true],
    // Nothing yet, or what is no number: the minus alone goes on or off.
    ['', '-', false],
    ['-', '', true],
    [' − ', '', true],
    ['abc', '-abc', false],
    // Nothing is owed: zero has no other side.
    ['0', '0', false],
  ])('%s becomes %s', (text, turned, below) => {
    expect(belowZero(text)).toBe(below)
    expect(turnedAmount(text)).toBe(turned)
  })
})
