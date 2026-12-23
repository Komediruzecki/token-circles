import { describe, expect, it } from 'vitest'
import { HR_PAY_YEARS } from '../../../../shared/pay/hr'
import { HR_TOWN_ROWS, HR_TOWN_TABLES } from '../../../../shared/pay/hrTownRows'
import {
  countyName,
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

  it('puts the county seats first, then the other names in alphabetical order', () => {
    const first = (text: string, count: number) =>
      findTowns(text)
        .slice(0, count)
        .map((t) => t.name)
    expect(first('zag', 3)).toEqual(['Zagreb', 'Zagorska Sela', 'Zagvozd'])
    expect(first('s', 6)).toEqual([
      'Sisak',
      'Slavonski Brod',
      'Split',
      'Šibenik',
      'Saborsko',
      'Sali',
    ])
    expect(first('ri', 3)).toEqual(['Rijeka', 'Ribnik', 'Gornja Rijeka'])
  })

  it('knows the seat of every county', () => {
    const seats = HR_TOWNS.filter((t) => t.seat)
    expect(seats).toHaveLength(20)
    // Zagreb is the seat of the county around it too, so that one has none of its own.
    const counties = new Set(HR_TOWNS.map((t) => t.county))
    expect([...counties].filter((c) => !seats.some((t) => t.county === c))).toEqual(['Zagrebačka'])
  })

  it('names every county in English, by the towns that show which is which', () => {
    const named = (town: string) => countyName(HR_TOWNS.find((t) => t.name === town)!)
    const counties = {
      Bjelovar: 'Bjelovar-Bilogora County',
      Čakovec: 'Međimurje County',
      Dubrovnik: 'Dubrovnik-Neretva County',
      Gospić: 'Lika-Senj County',
      Karlovac: 'Karlovac County',
      Koprivnica: 'Koprivnica-Križevci County',
      Krapina: 'Krapina-Zagorje County',
      Osijek: 'Osijek-Baranja County',
      Pazin: 'Istria County',
      Požega: 'Požega-Slavonia County',
      Rijeka: 'Primorje-Gorski Kotar County',
      Samobor: 'Zagreb County',
      Sisak: 'Sisak-Moslavina County',
      'Slavonski Brod': 'Brod-Posavina County',
      Split: 'Split-Dalmatia County',
      Šibenik: 'Šibenik-Knin County',
      Varaždin: 'Varaždin County',
      Virovitica: 'Virovitica-Podravina County',
      Vukovar: 'Vukovar-Srijem County',
      Zadar: 'Zadar County',
      Zagreb: 'City of Zagreb',
    }
    expect(Object.fromEntries(Object.keys(counties).map((town) => [town, named(town)]))).toEqual(
      counties
    )
    expect(new Set(HR_TOWNS.map(countyName))).toEqual(new Set(Object.values(counties)))
  })

  it('finds every town first by its whole name: Vir is not Virovitica', () => {
    const missed = HR_TOWNS.filter((t) => findTowns(t.name)[0].name !== t.name)
    expect(missed.map((t) => t.name)).toEqual([])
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
