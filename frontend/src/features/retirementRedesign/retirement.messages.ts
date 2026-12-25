/**
 * Retirement: the plan, its projection and the goals (RetirementRedesign.tsx, retirementMath.ts,
 * projectionLayout.ts, features/retirementGoalForm.ts). Why a figure is refused is in
 * shared/retirement.messages.ts. {lifestyle} is the name a person gave one.
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  retry: 'Retry',

  complexity: 'Retirement planner complexity',
  simple: 'Simple',
  advanced: 'Advanced',
  addGoal: 'Add goal',
  resetDefaults: 'Reset defaults',
  // How the plan stands, at the top. The first is on its button too.
  saved: 'Saved',
  justSaved: 'Saved · just now',
  unsaved: 'Unsaved changes',
  // {why} is a sentence.
  planNotRead: "Your retirement assumptions didn't load. {why}",
  planSaved: 'Saved your retirement assumptions.',
  planNotSaved: "Couldn't save your retirement plan. Try again.",
  wasReset: 'Reset retirement assumptions to defaults.',

  assumptions: 'Plan assumptions',
  derived: 'Derived from {worth} in your accounts and {saving} in monthly savings.',
  birthMonth: 'Birth month',
  contribution: 'Monthly contribution',
  contributionSlider: 'Monthly contribution slider',
  expectedReturn: 'Expected return',
  horizon: 'Plan horizon',
  // {n} is the years until then.
  horizonAge: plural({ one: 'Age {age} ({n} yr)', other: 'Age {age} ({n} yrs)' }),
  noBirthMonth: 'Add your birth month',
  withdrawalRate: 'Safe withdrawal rate',
  worthToday: 'Savings and investments today',
  inflation: 'Inflation (%)',
  income: 'Monthly income',
  expenses: 'Monthly expenses',
  withdrawal: 'Withdrawal rate (%)',
  untilAge: 'Plan until age',
  untilAgeHint: 'Add your birth month to plan to an age.',
  savePlan: 'Save assumptions',

  // A lifestyle: what it costs a month, and the savings it takes.
  perMonth: '{amount} / mo',
  pot: '{amount} pot',
  lifestyles: 'Retirement lifestyles',
  lifestyleName: 'Lifestyle name',
  lifestyleSpend: "Monthly spending in today's money",
  removeLifestyle: 'Remove lifestyle',
  addLifestyle: 'Add a lifestyle',
  newLifestyle: 'New lifestyle',

  projection: 'Net worth projection',
  noLifestyles: 'Adjust your assumptions to project your retirement timeline.',
  // {lifestyles} is one of the two after it, or a list of them.
  reaches: 'Your net worth reaches the target for {lifestyles}.',
  reachedIn: '{lifestyle} in {month}',
  reachedAt: '{lifestyle} in {month} (age {age})',
  outOfReach: plural({
    one: '{lifestyles} stays out of reach through {year}.',
    other: '{lifestyles} stay out of reach through {year}.',
  }),

  // The chart, and what it shows.
  toggles: 'Projection display toggles',
  todaysMoney: "Today's money",
  // {percent} is 3%.
  range: 'Return range ±{percent}',
  milestones: 'Milestones',
  chart: plural({
    one: 'Projected net worth over {n} year',
    other: 'Projected net worth over {n} years',
  }),
  // The end of its line, on a phone and with more room.
  end: 'End',
  projected: 'Projected',
  // Where a lifestyle is reached, and the same under the chart when it does not fit on it.
  age: 'Age {age}',
  ageOf: 'Age {age} · {lifestyle}',
  monthOf: '{month} · {lifestyle}',
  reached: '{lifestyle} reached: {when}',
  // One year of it.
  year: '{year}: {amount}',
  yearAge: '{year} (Age {age}): {amount}',
  tooltipAge: '{year} · Age {age}',
  // {percent} is +3% or -3%.
  atReturn: '{percent} return',
  // Beside its axis: €12k, €1.25M.
  thousands: '{symbol}{n}k',
  millions: '{symbol}{n}M',

  paidIn: 'Paid in',
  growth: 'Investment growth',
  realReturn: 'Real return',
  runway: 'Runway',
  runwayAt: '{amount}/mo at {percent}',

  goals: 'Retirement goals',
  allocated: plural({
    one: '{amount} allocated across {n} pot',
    other: '{amount} allocated across {n} pots',
  }),
  goalsUnread: "Retirement goals didn't load",
  goalsNotRead: "Your retirement goals didn't load. {why}",
  noGoals: 'No separate retirement pots added yet',
  firstGoal: 'Add your first retirement goal',
  firstGoalLead:
    'Track dedicated pots such as an early retirement fund, pension bridge, or healthcare reserve alongside your overall projection.',
  addRetirementGoal: 'Add retirement goal',
  // {saved} is written bold.
  goalStands: '{saved} of {target} ({percent})',
  goalMonthly: '{amount}/mo',
  goalPlain: 'Target pot',
  editGoalOf: 'Edit {goal}',
  deleteGoalOf: 'Delete {goal}',
  goalDeleted: 'Deleted "{goal}".',
  goalNotDeleted: "Couldn't delete that retirement goal.",

  // The dialog a goal is added or changed in.
  editRetirementGoal: 'Edit retirement goal',
  closeGoal: 'Close retirement goal dialog',
  goalName: 'Goal name',
  goalNameExample: 'Early retirement pot',
  target: 'Target amount',
  savedSoFar: 'Saved so far',
  currentAge: 'Current age',
  retirementAge: 'Retirement age',
  returnRate: 'Expected return (%)',
  targetDate: 'Target date (optional)',
  saveGoal: 'Save changes',
  createGoal: 'Create goal',
  goalSaved: 'Saved your changes to "{goal}".',
  goalAdded: 'Added "{goal}" to your retirement goals.',
  goalNotSaved: "Couldn't save the retirement goal. Try again.",
} as const

export type RetirementMessages = typeof EN
export const RETIREMENT = /* @__PURE__ */ defineCopy('i18n:retirement', EN)
