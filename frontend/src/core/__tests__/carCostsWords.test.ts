/** What a category, a payee, a bill or a loan is called, and what that suggests about a car. */
import { describe, expect, it } from 'vitest'
import {
  broadCategory,
  namesACarLoan,
  namesAnInstallment,
  whatItPays,
} from '../../../../shared/carCosts/words'

describe('a name that says what it pays', () => {
  it.each([
    ['Fuel', 'energy'],
    ['Gorivo', 'energy'],
    ['Car (Gas)', 'energy'],
    ['Tidemark Petrol', 'energy'],
    ['BENZINSKA POSTAJA 0042', 'energy'],
    ['Autoplin', 'energy'],
    ['Diesel', 'energy'],
    ['INA d.d.', 'energy'],
    ['INA d.d. Example', 'energy'],
    ['INA BP 0512', 'energy'],
    ['INA 0512 EXAMPLE', 'energy'],
    ['INA benzinska', 'energy'],
    ['INA PLIN Example', 'energy'],
    ['Kupovina INA BP Example', 'energy'],
    ['Kupovina INA-0512', 'energy'],
    ['EV charging', 'energy'],
    ['Parking', 'parking'],
    ['Parkiralište Example', 'parking'],
    ['Cestarina', 'tolls'],
    ['Autocesta Example d.o.o.', 'tolls'],
    ['ENC nadoplata', 'tolls'],
    ['HAC', 'tolls'],
    ['HAC ONC', 'tolls'],
    ['BINA ISTRA', 'tolls'],
    ['Vulkanizer Example', 'tyres'],
    ['Zimske gume', 'tyres'],
    ['Autoservis Example', 'service'],
    ['Alderbrook Auto Service', 'service'],
    ['Car wash', 'service'],
    ['Car Insurance', 'insurance'],
    ['Kasko', 'insurance'],
    ['Osiguranje automobila', 'insurance'],
    ['Car registration', 'registration'],
    ['Tehnički pregled', 'registration'],
    ['Registracija vozila', 'registration'],
    ['CVH Example', 'registration'],
  ])('%s is %s', (name, part) => {
    expect(whatItPays(name)).toBe(part)
  })

  it.each([
    ['Insurance'],
    ['Health insurance'],
    ['Domain registration'],
    ['Phone repairs'],
    ['Groceries'],
    ['Autumn clothes'],
    ['Frequency'],
    ['Agencija Example'],
    ['Trgovina Ina Example'],
    ['Inara Example'],
    ['Ina, birthday present'],
    ['Ina 30. birthday'],
    ['Ina 2025, birthday'],
    ['Ina 500 back'],
    ['Ina Example'],
    ['Libertas Example'],
    ['Promet Example'],
    ['Liburnija Example'],
    ['Chac Example'],
    ['Car Loan'],
    ['Auto kredit'],
    ['Carpets Example'],
    ['Uber Eats'],
    ['City Gas Supply Example'],
    [''],
  ])('%s says nothing about a car', (name) => {
    expect(whatItPays(name)).toBeNull()
  })

  it('takes the car from the category it stands in', () => {
    const aboutCars = { aboutCars: true }
    expect(whatItPays('Insurance', aboutCars)).toBe('insurance')
    expect(whatItPays('Repairs', aboutCars)).toBe('service')
    expect(whatItPays('Groceries', aboutCars)).toBeNull()
  })

  it.each([
    ['Gas', 'gas'],
    ['Plin', 'gas'],
    ['Gas bill', 'gas'],
    ['Old Mill Garage', 'garage'],
    ['Garaža Example', 'garage'],
  ])('%s is asked about', (name, doubt) => {
    expect(whatItPays(name)).toBe(doubt)
  })

  it.each([
    ['ZET'],
    ['City Transit Pass'],
    ['Transport pass'],
    ['Public transport'],
    ['Javni prijevoz'],
    ['UBER TRIP'],
    ['Taxi Example'],
    ['FlixBus'],
    ['FLIX BUS Example'],
    ['Rent a car'],
    ['Rent-a-car Example'],
    ['Car rental'],
    ['Example Car Hire'],
    ['Autobusni kolodvor Example'],
    ['Autotrolej'],
    ['KD Autotrolej d.o.o.'],
    ['Libertas Dubrovnik'],
    ['Libertas d.o.o. Dubrovnik'],
    ['Promet Split'],
    ['PROMET d.o.o. SPLIT'],
    ['Liburnija Zadar'],
    ['GPP Osijek'],
    ['Pulapromet'],
  ])('%s is getting around without the car', (name) => {
    expect(whatItPays(name)).toBe('transit')
  })
})

// A first name as well as the oil company's.
describe('Ina', () => {
  it.each([
    ['INA', 'energy'],
    ['INA EXAMPLE SJEVER', 'energy'],
    ['INA BP 0512', 'energy'],
    // One word more can be a town or a surname, and "Ina" alone is how a person is written.
    ['Ina', 'station'],
    ['ina', 'station'],
    ['INA EXAMPLE', 'station'],
    ['Ina Example Sjever', 'station'],
    ['INA PRIMJERIĆ GRAD', 'station'],
    // A surname as most are here, and nothing else.
    ['Ina Primjerić', null],
    ['INA PRIMJERIC', null],
    ['Inara', null],
  ])('as a payee, %s is %s', (name, seen) => {
    expect(whatItPays(name, { payee: true })).toBe(seen)
  })

  it.each([
    ['INA', 'station'],
    ['Ina', 'station'],
    // Some banks write who was paid here, in capitals.
    ['INA EXAMPLE SJEVER', 'station'],
    ['INA 12', 'station'],
    ['INA 2025', 'station'],
    ['Ina i ja, večera', null],
  ])('in a description, %s is %s', (name, seen) => {
    expect(whatItPays(name)).toBe(seen)
  })
})

describe('a category that says only what it is about', () => {
  it.each([
    ['Car', 'car'],
    ['Auto', 'car'],
    ['Transportation', 'transport'],
    ['Prijevoz', 'transport'],
    ['Fuel', null],
    ['Car Loan', null],
    ['Public transport', null],
    ['Rent a car', null],
    ['Housing', null],
  ])('%s: %s', (name, broad) => {
    expect(broadCategory(name)).toBe(broad)
  })
})

it.each([
  ['Rata kredita auto', true],
  ['RATA 14/60', true],
  ['Otplata kredita', true],
  ['Otplatna rata', true],
  ['Leasing Example', true],
  ['Monthly installment', true],
  ['Instalment 3', true],
  ['Car loan', true],
  ['First rate garage', false],
  ['Release Example', false],
  ['Strata Example', false],
  ['', false],
])('%s names an installment: %s', (name, does) => {
  expect(namesAnInstallment(name)).toBe(does)
})

it('knows a car loan by its name', () => {
  for (const name of ['Car Loan', 'Auto kredit', 'Leasing Example']) {
    expect(namesACarLoan(name), name).toBe(true)
  }
  for (const name of ['Mortgage', 'Personal loan', 'Release payment']) {
    expect(namesACarLoan(name), name).toBe(false)
  }
})
