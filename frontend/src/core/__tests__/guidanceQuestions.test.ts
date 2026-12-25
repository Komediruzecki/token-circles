/**
 * The questions the circles ask (shared/guidance/questions.ts): each region's free-money question in
 * its own words, with the answer each chip stands for, and who can say they rent social housing.
 */
import { describe, expect, it } from 'vitest'
import {
  freeMoneyQuestion,
  SAVED_ELSEWHERE_OPTIONS,
  tenureHint,
  tenureOptions,
  tenureQuestion,
  YEARLY_BILLS_OPTIONS,
} from '../../../../shared/guidance/questions'
import type { Choice } from '../../../../shared/guidance/questions'

const chips = (options: readonly Choice<unknown>[]) =>
  options.map(({ label, answer }) => [label, answer])

describe('the free money each region adds', () => {
  it.each([
    [
      'DE',
      'Check your employer pension top-up',
      'Employer pension top-up',
      'Does your employer offer a company pension via salary conversion? Where it saves social contributions, employers add a 15% top-up to what you put in.',
      [
        ['I use it', 'taken'],
        ['Offered, not using it', 'not-taken'],
        ['Not offered', 'not-offered'],
        ['Not sure', 'not-sure'],
      ],
    ],
    [
      'HR',
      'Check the 3rd pillar pension bonus',
      '3rd pillar state bonus',
      'Do you contribute to a voluntary 3rd pillar pension fund? Croatia adds a 15% state bonus each year on up to EUR 663.61 you put in (up to EUR 99.54 extra).',
      [
        ['Yes', 'taken'],
        ['No', 'not-taken'],
        ['Not sure', 'not-sure'],
      ],
    ],
    [
      'UK',
      'Check your workplace pension',
      'Workplace pension match',
      'Are you enrolled in your workplace pension? While you stay in, your employer adds at least 3% of your qualifying earnings on top of your pay.',
      [
        ['Yes', 'taken'],
        ['I opted out', 'not-taken'],
        ['Not sure', 'not-sure'],
      ],
    ],
    [
      'US',
      'Check your employer retirement match',
      'Employer retirement match',
      'Does your employer match your 401(k) or retirement plan contributions? Putting in enough for the full match is free money worth claiming before extra debt payoff.',
      [
        ['Yes, all of it', 'taken'],
        ['Some of it', 'partly'],
        ['No match', 'not-offered'],
        ['Not sure', 'not-sure'],
      ],
    ],
  ])('%s', (region, title, check, question, options) => {
    const asked = freeMoneyQuestion(region)!
    expect([asked.title, asked.check, asked.question]).toEqual([title, check, question])
    expect(chips(asked.options)).toEqual(options)
  })

  it.each(['EU27', 'elsewhere', ''])('is not asked about in %j', (region) => {
    expect(freeMoneyQuestion(region)).toBeNull()
  })
})

describe('how a home is lived in', () => {
  const OWN_OR_FAMILY = [
    ['Own with a mortgage', 'mortgage'],
    ['Own outright', 'outright'],
    ['Live with family', 'family'],
  ]

  it('is asked with why', () => {
    expect(tenureQuestion()).toBe('How do you live?')
    expect(tenureHint()).toBe('Renting and owning are compared with different figures.')
  })

  it.each(['DE', 'HR', 'EU27', 'US'])(
    'has one answer for a home that is rented in %s',
    (region) => {
      expect(chips(tenureOptions(region))).toEqual([['Rent', 'rentPrivate'], ...OWN_OR_FAMILY])
    }
  )

  it('tells social housing apart in the UK, and wherever it is the answer', () => {
    const apart = [
      ['Rent privately', 'rentPrivate'],
      ['Rent social housing', 'rentSocial'],
      ...OWN_OR_FAMILY,
    ]
    expect(chips(tenureOptions('UK'))).toEqual(apart)
    expect(chips(tenureOptions('DE', 'rentSocial'))).toEqual(apart)
  })
})

it('asks about yearly bills and savings elsewhere with the answer on the chip', () => {
  expect(chips(YEARLY_BILLS_OPTIONS)).toEqual([
    ['Yes', true],
    ['Not yet', false],
  ])
  expect(chips(SAVED_ELSEWHERE_OPTIONS)).toEqual([
    ['No', false],
    ['Yes', true],
  ])
})
