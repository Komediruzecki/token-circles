/**
 * Dashboard's savings gauge: its ring, the goal and the form that sets it. The rate in words is in
 * shared/guidance/savings.messages.ts. A share goes in written, "12.5%", and so does an amount.
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Savings rate',
  details: 'Details',

  // Three finished months give a rate, so these count three or more.
  noIncome: plural({
    other: "No income in your last {n} finished months, so there's no rate to show.",
  }),
  waiting: 'Your savings rate shows once 3 finished months are tracked.',
  // Under the rate, in the ring.
  months: plural({ other: '{n} months' }),

  // The ring for a screen reader: this, the typical range where there is one, and the goal.
  ring: plural({ other: 'Savings rate {share} over the last {n} finished months' }),
  ringGoal: 'goal {goal}',

  // What each colour on the ring stands for.
  you: 'You, {share}',
  goal: 'Goal, {goal}',
  yourGoal: 'Your goal, {goal}',

  // The goal, and how far off it is.
  noGoal: 'No goal of your own yet.',
  goalIs: 'Goal: {goal} until you set your own.',
  yourGoalIs: 'Your goal: {goal}.',
  reached: 'Reached.',
  reachedBy: plural({
    one: 'Reached, with {n} point to spare.',
    other: 'Reached, with {n} points to spare.',
  }),
  toGo: plural({
    one: '{n} point to go, about {amount} a month.',
    other: '{n} points to go, about {amount} a month.',
  }),

  setGoal: 'Set a goal',
  changeGoal: 'Change goal',
  // Beside whose figures the rate is compared with: opens Settings.
  changeRegion: 'Change',
  field: 'Savings goal, in percent of income',
  outOfRange: 'Enter a goal from 0 to 100%.',
  notSaved: "Couldn't save your goal. Try again.",
} as const

export type SavingsGaugeMessages = typeof EN
export const GAUGE = /* @__PURE__ */ defineCopy('i18n:savings-gauge', EN)
