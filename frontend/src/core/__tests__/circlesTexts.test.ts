/**
 * What the circles say in another language: every line of the ledger, the checks, the numbers behind
 * them, the drawing and the next step, for many invented people. A plain word that is left was written
 * into the code, or handed to a sentence in English.
 *
 * The sentences themselves are held, in English, by the guidance tests beside this one.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { placeCircle } from '../../../../shared/guidance/circles'
import {
  checkRows,
  checksLine,
  circleNumbers,
  stepCheck,
} from '../../../../shared/guidance/circleView'
import { ledgerRows, ledgerStatus } from '../../../../shared/guidance/ledger'
import { nextStepOf, stepCircleName } from '../../../../shared/guidance/nextStep'
import { pacePhrase, paceToNext, pathCircles } from '../../../../shared/guidance/path'
import { nextSteps } from '../../../../shared/orientation'
import { unmovedTexts } from '../../__tests__/unmovedTexts'
import { openLanguage } from '../language'
import { BASE_FACTS } from './guidanceFixtures'
import type { Debt, GuidanceFacts } from '../../../../shared/guidance/facts'

afterEach(() => openLanguage('en'))

/** The same draws on every run. */
function draws(seed: number) {
  const next = () => {
    seed = (seed * 48271) % 2147483647
    return seed / 2147483647
  }
  return <T>(...of: readonly T[]): T => of[Math.floor(next() * of.length)]
}
type Pick = ReturnType<typeof draws>

/** Names a person gave, and money: neither is a text of the app. */
const THEIRS = ['Visa', 'Snacks', 'Travel', 'Groceries', 'EUR']
const words = { money: (amount: number) => `${amount} EUR` }

const debtOf = (pick: Pick): Debt => {
  const rate = pick(null, 4, 12.5)
  return {
    kind: pick('loan', 'card', 'overdraft'),
    id: pick(null, 3),
    name: pick(null, 'Visa'),
    owed: pick(0, 900, 12000),
    rate,
    payment: null,
    carried: pick(true, null),
    expensive: pick(true, false, null),
    since: pick(null, '2026-08-03'),
  }
}

function personOf(pick: Pick): GuidanceFacts {
  const finished = pick(0, 1, 2, 3, 12, 12, 12)
  const averaged = finished >= 3
  const spending = averaged ? pick(0, 2500, 2500) : null
  const income = averaged ? pick(null, 2000, 2500, 3000, 3000) : null
  const essentials = averaged ? pick(0, 2000, 2000, 2000) : null
  const accountsKnown = pick(true, true, true, false)
  const liquid = accountsKnown ? pick(null, 20, 70, 1000, 2000, 5000, 9000, 40000) : null
  const enoughPerYear = pick(null, 45000)
  return {
    ...BASE_FACTS,
    region: pick('HR', 'US', 'EU27'),
    months: BASE_FACTS.months.slice(0, finished),
    monthsInYear: finished,
    firm: finished === 12,
    averaged,
    sortedShare: pick(null, 41, 96, 100),
    income,
    ownIncome: income === null ? null : income - pick(0, 0, 400),
    spending,
    annualSpending: spending === null ? null : spending * 12,
    essentials,
    unsure: { categories: pick(0, 1, 4), uncategorised: 0, all: pick(false, false, true) },
    catchAlls: pick(
      [],
      [{ name: 'Snacks', share: 41, unsure: 0 }],
      [
        { name: 'Snacks', share: 20, unsure: 0 },
        { name: 'Travel', share: 5, unsure: 0 },
      ]
    ),
    liquid,
    cushionMonths:
      liquid === null || essentials === null ? null : essentials ? liquid / essentials : Infinity,
    invested: pick(0, 45000, 800000, 2000000),
    debts: pick([], [debtOf(pick)], [debtOf(pick), debtOf(pick)]),
    accountsKnown,
    holdingsKnown: pick(true, true, true, false),
    enoughPerYear,
    freeMoney: pick(null, 'taken', 'not-taken', 'not-sure'),
    yearlyBills: pick(
      null,
      { count: 1, perYear: 300, perMonth: 25 },
      { count: 3, perYear: 900, perMonth: 75 }
    ),
    setsAsideYearly: pick(null, true, false),
    liquidParts: pick(null, {
      savings: pick(0, 500),
      current: pick(0, 800),
      cash: pick(0, 200),
    }),
    uncategorisedEntries: pick(0, 1, 7),
  }
}

/** All that is said to one person. */
function saidTo(facts: GuidanceFacts, pick: Pick) {
  const placement = placeCircle(facts, { freeMoney: pick(true, false) })
  const rows = ledgerRows(placement, facts, words)
  const orientation = nextSteps({
    today: facts.today,
    trackedMonthsInYear: facts.monthsInYear,
    subscriptionsSpotted: pick(0, 1, 4),
    billsSpotted: 0,
    entries: 200,
    uncategorised: pick(0, 1, 60),
    topUnbudgeted: pick(null, { categoryId: 3, name: 'Groceries' }),
    heavyMonth: pick(null, '2026-09'),
    loans: pick(0, 1),
    cushionMonths: facts.cushionMonths,
    cushionAgainst: pick('needs', 'spending'),
  })
  const next = nextStepOf({ placement, facts, orientation: pick(null, orientation), words })
  const pace = paceToNext(placement, facts)
  const texts: (string | null | undefined)[] = [
    ...rows.flatMap((row) => [row.name, row.line, row.key, row.detail, row.label]),
    ...Object.values(ledgerStatus(placement, facts, words)),
    ...[next.title, next.why, next.whyHere, next.then, next.thenSteps, next.fine],
    ...[stepCircleName(next), next.meter?.left, next.meter?.right],
    next.action && 'label' in next.action ? next.action.label : null,
    ...pathCircles(placement, facts, rows, words).flatMap((circle) => [
      ...[circle.took, circle.tookShort, circle.at, circle.under],
      ...[circle.shared?.share, circle.shared?.of],
    ]),
    pace && pacePhrase(pace.months),
  ]
  for (const place of placement.circles) {
    texts.push(checksLine(place))
    for (const step of [null, stepCheck(next, place)])
      for (const row of checkRows(place, facts, words, placement.current, step))
        texts.push(row.title, row.detail, row.waiting, row.needed, row.note)
    const numbers = circleNumbers(place.circle, facts, words, {
      holdings: pick(null, 0, 3),
      kindsAsked: pick(true, false),
    })
    texts.push(numbers?.lead)
    for (const row of numbers?.rows ?? [])
      texts.push(row.label, row.value, row.note, row.link?.label)
  }
  return texts
}

describe('in another language, the circles', () => {
  it('leave no plain word, whoever they are about', async () => {
    await openLanguage('en-XA')
    const pick = draws(20)
    const said = new Set<string>()
    for (let person = 0; person < 1500; person++)
      for (const text of saidTo(personOf(pick), pick)) if (text) said.add(text)
    const page = document.createElement('div')
    page.append(
      ...[...said].map((textContent) => Object.assign(document.createElement('p'), { textContent }))
    )
    // Enough people that every circle, check and step has its turn.
    expect(said.size).toBeGreaterThan(1000)
    expect(unmovedTexts(page, THEIRS)).toEqual([])
  })
})
