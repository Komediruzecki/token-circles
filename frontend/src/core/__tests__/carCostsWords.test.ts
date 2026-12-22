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
    ['INA', 'energy'],
    ['INA d.d. Example', 'energy'],
    ['INA PLIN Example', 'energy'],
    ['EV charging', 'energy'],
    ['Parking', 'parking'],
    ['Parkiralište Example', 'parking'],
    ['Cestarina', 'tolls'],
    ['Autocesta Example d.o.o.', 'tolls'],
    ['ENC nadoplata', 'tolls'],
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
    expect(whatItPays('Insurance', true)).toBe('insurance')
    expect(whatItPays('Repairs', true)).toBe('service')
    expect(whatItPays('Groceries', true)).toBeNull()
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
  ])('%s is getting around without the car', (name) => {
    expect(whatItPays(name)).toBe('transit')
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
