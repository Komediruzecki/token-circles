/**
 * An invented person for the circles' tests: a year on file, in Solid ground, with 2 months of
 * essentials put by against 2,000 needed a month and no debts. Round values, none of them anyone's.
 */
import { placeCircle } from '../../../../shared/guidance/circles'
import { ledgerRows, ledgerStatus } from '../../../../shared/guidance/ledger'
import { nextStepOf, nextStepOnceHidden } from '../../../../shared/guidance/nextStep'
import type { Answers } from '../../../../shared/guidance/answers'
import type { GuidanceFacts } from '../../../../shared/guidance/facts'
import type { GuidanceView } from '../guidance'

/** Whole euros, as the app writes them. */
export const words = {
  money: (n: number): string =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(n),
}

export const BASE_FACTS: GuidanceFacts = {
  today: '2026-10-15',
  region: 'EU27',
  months: Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`),
  monthsInYear: 12,
  firm: true,
  averaged: true,
  sortedShare: 96,
  income: 3000,
  ownIncome: 3000,
  spending: 2500,
  annualSpending: 30000,
  essentials: 2000,
  unsure: { categories: 0, uncategorised: 0, all: false },
  catchAlls: [],
  liquid: 4000,
  cushionMonths: 2,
  invested: 0,
  debts: [],
  accountsKnown: true,
  holdingsKnown: true,
  principalRepaid: 0,
  savings: { rate: 16.7, cash: 16.7, withPrincipal: 16.7 },
  withdrawalRatePct: 4,
  enoughPerYear: null,
  freeMoney: null,
}

/** The person above, with `over` changed. */
export const facts = (over: Partial<GuidanceFacts> = {}): GuidanceFacts => ({
  ...BASE_FACTS,
  ...over,
})

/** The view the store would answer for `f`. */
export function viewOf(f: GuidanceFacts, gate = false, answers: Answers = {}): GuidanceView {
  const placement = placeCircle(f, { freeMoney: gate })
  // The stored categories behind the window's, as the snapshot holds them.
  const categories = (f.windowCategories ?? []).map(({ id, name, type }) => ({ id, name, type }))
  return {
    profileId: 1,
    snapshot: { categories } as never,
    inputs: { profileId: 1, answers, withdrawalRatePct: 4, currency: 'EUR', holdings: 0 },
    gate,
    language: 'en',
    region: { region: f.region as 'EU27', reason: 'fallback', via: null },
    facts: f,
    placement,
    rows: ledgerRows(placement, f, words),
    status: ledgerStatus(placement, f, words),
    next: nextStepOf({ placement, facts: f, orientation: null, words }),
    nextOnceHidden: nextStepOnceHidden({ placement, facts: f, orientation: null, words }),
    words,
  }
}
