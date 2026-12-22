import { describe, expect, it } from 'vitest'
import { HR_PAY_YEARS } from '../../../../shared/pay/hr'
import { HR_TOWN_ROWS, HR_TOWN_TABLES } from '../../../../shared/pay/hrTownRows'
import {
  findTowns,
  HR_TOWN_YEARS,
  HR_TOWNS,
  townByCode,
  townRates,
  ZAGREB,
} from '../../../../shared/pay/hrTowns'

const names = (text: string) => findTowns(text).map((t) => `${t.name}, ${t.county}`)

describe('the town rates', () => {
  it('has all 556 towns and municipalities, each code once', () => {
    expect(HR_TOWNS).toHaveLength(556)
    expect(new Set(HR_TOWNS.map((t) => t.code)).size).toBe(556)
    expect(HR_TOWNS.filter((t) => t.half)).toHaveLength(73)
  })

  it('covers every year the pay rules do, each with the date of its table', () => {
    expect(HR_TOWN_YEARS).toEqual(HR_PAY_YEARS)
    expect(Object.keys(HR_TOWN_TABLES).map(Number)).toEqual(HR_TOWN_YEARS)
  })

  it('keeps every rate inside the act (article 19.a), Zagreb highest', () => {
    const outside = HR_TOWNS.flatMap((town) =>
      HR_TOWN_YEARS.filter((year) => {
        const [low, high] = town.rates[year].rates
        const top = town.code === ZAGREB ? [2300, 3300] : [2200, 3200]
        return low < 1500 || low > top[0] || high < 2500 || high > top[1]
      }).map((year) => `${town.name} ${year}`)
    )
    expect(outside).toEqual([])
  })

  it('names a decision of the gazette for every rate', () => {
    for (const town of HR_TOWNS)
      for (const year of HR_TOWN_YEARS)
        expect(town.rates[year].decision, town.name).toMatch(/^NN \d+\/\d\d[\d/, ]*$/)
  })

  it("leaves out the table's payment accounts", () => {
    expect(HR_TOWN_ROWS).not.toMatch(/HR\d|\d{7,}/)
  })

  it('has what changes on 1 January 2027, Kutina with its late decision', () => {
    const changed = HR_TOWNS.filter(
      (t) => String(t.rates[2026].rates) !== String(t.rates[2027].rates)
    ).map((t) => `${t.name} ${t.rates[2027].rates.map((r) => r / 100).join('/')}`)
    expect(changed).toEqual([
      'Jastrebarsko 21/31',
      'Kutina 21/31',
      'Petrijanec 20/30',
      'Pićan 18/28',
      'Sinj 15/30',
      'Vinkovci 21/30',
    ])
  })

  it('says which year the rates are from when the year asked for is not there', () => {
    const zagreb = townByCode(ZAGREB)!
    const last = HR_TOWN_YEARS.at(-1)!
    expect(townRates(zagreb, last).year).toBe(last)
    expect(townRates(zagreb, last + 1)).toEqual({ ...townRates(zagreb, last), year: last })
  })
})

describe('finding a town', () => {
  it('tells the names that occur twice apart by county', () => {
    expect(names('otok')).toEqual(['Otok, Splitsko-dalmatinska', 'Otok, Vukovarsko-srijemska'])
    expect(names('sveta nedelja')).toEqual(['Sveta Nedelja, Istarska', 'Sveta Nedelja, Zagrebačka'])
    const all = HR_TOWNS.map((t) => `${t.name}, ${t.county}`)
    expect(new Set(all).size).toBe(all.length)
  })

  it.each([
    ['cakovec', 'Čakovec'],
    ['ČAKOVEC', 'Čakovec'],
    ['djakovo', 'Đakovo'],
    ['dakovo', 'Đakovo'],
    ['  zagreb ', 'Zagreb'],
    ['sibenik', 'Šibenik'],
  ])('%s finds %s', (typed, found) => {
    expect(findTowns(typed)[0].name).toBe(found)
  })

  it('puts names that start with the text before those that hold it later', () => {
    expect(findTowns('grad').map((t) => t.name)).toEqual([
      'Gradac',
      'Gradec',
      'Gradina',
      'Gradište',
      'Ivanić-Grad',
      'Nova Gradiška',
      'Stara Gradiška',
      'Stari Grad',
    ])
  })

  it('finds nothing for a name that is not there, and lists all for no text', () => {
    expect(findTowns('atlantis')).toEqual([])
    expect(findTowns('')).toHaveLength(556)
  })
})
