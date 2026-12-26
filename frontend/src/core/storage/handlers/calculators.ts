/**
 * Calculators handlers — IndexedDB-backed implementations
 *
 * The retirement arithmetic is not implemented here: it comes from shared/retirement.ts,
 * the same module the Worker runs, so browser mode and server mode cannot drift into
 * giving different answers to the same question.
 */
import { isMoneyAccount } from '../../../../../shared/accountKinds'
import { addCalendarMonths } from '../../../../../shared/calendarMonths'
import { emergencyFundAnswer } from '../../../../../shared/emergencyFund'
import { ENTRY_ANSWERS } from '../../../../../shared/entryAnswers.messages'
import { projectRetirement } from '../../../../../shared/retirement'
import {
  checkRetirementGoalCreate,
  checkRetirementGoalEdit,
} from '../../../../../shared/retirementGoalSchema'
import { checkPlanChange, checkRetirementPlan } from '../../../../../shared/retirementPlanSchema'
import {
  buildFacts,
  changePlan,
  deriveSettings,
  settingsToInput,
} from '../../../../../shared/retirementSettings'
import { localMonth, localToday } from '../../../utils/period'
import { getDB } from '../idb'
import {
  adapter,
  currentProfileRecord,
  getAmount,
  idParam,
  json,
  notFound,
  ok,
  profileGone,
  refuse,
  rowWriteProfileId,
} from './helpers'
import type { CashflowRow } from '../../../../../shared/retirementSettings'

/**
 * The retirement assumptions are per profile, and the settings store has no profile
 * column — it is keyed by `key` alone — so the profile goes in the key.
 *
 * Without it every profile shared one row: opening a second profile showed the first
 * one's plan, and saving there overwrote it. Both server runtimes have always scoped
 * these by profile (`PRIMARY KEY (key, profile_id)`), so this is browser mode catching
 * up rather than a new convention.
 */
const RETIREMENT_SETTINGS_KEY = 'retirement_settings'
const settingsKeyFor = (profileId: unknown) => `${RETIREMENT_SETTINGS_KEY}:${String(profileId)}`

// Twelve months is enough to average out a bonus and a holiday without reaching back into
// a job the user has since left.
const FACT_WINDOW_MONTHS = 12

/** Browser mode stores the object; the Worker stores JSON. Accept either, so a profile
 *  restored from a server backup opens rather than silently resetting to defaults. */
function asSavedSettings(value: unknown): Record<string, unknown> {
  const asObject = (v: unknown): Record<string, unknown> =>
    v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  if (typeof value === 'string') {
    try {
      return asObject(JSON.parse(value))
    } catch {
      return {}
    }
  }
  return asObject(value)
}

/**
 * The stored assumptions exactly as written, without defaults applied — deriveSettings
 * fills from which keys are present, and normalising here would claim every field was
 * already set. Same contract as the Worker's loadSavedSettings.
 *
 * A row saved before the key carried a profile is adopted by whichever profile opens the
 * page first, and the old row is removed. Leaving it in place would hand the same plan to
 * every profile that has not saved one yet, which is the behaviour being fixed.
 */
async function loadSavedRetirementSettings(profileId?: number): Promise<Record<string, unknown>> {
  const db = await getDB()
  const pid = profileId ?? (await adapter.getCurrentProfileId())
  const key = settingsKeyFor(pid)
  const rows = await db.getAll('settings')
  const row = rows.find((r: Record<string, unknown>) => r.key === key)
  if (row) return asSavedSettings(row.value)

  const legacy = rows.find((r: Record<string, unknown>) => r.key === RETIREMENT_SETTINGS_KEY)
  if (!legacy) return {}
  await db.put('settings', { key, value: legacy.value })
  await db.delete('settings', RETIREMENT_SETTINGS_KEY)
  return asSavedSettings(legacy.value)
}

/** SQL's `created_at DESC`: a row without one sorts last, and a worker row restored from a
 *  backup ('2026-05-01 10:00:00') compares with one written here ('2026-05-01T10:00:00.000Z'). */
function newestFirst(a: Record<string, unknown>, b: Record<string, unknown>): number {
  const created = (row: Record<string, unknown>) =>
    typeof row.created_at === 'string' ? row.created_at.replace(' ', 'T') : ''
  return created(b).localeCompare(created(a)) || Number(b.id) - Number(a.id)
}

/** The profiles' retirement goals, in the worker's order. */
async function listRetirementGoals(profileIds: number[]): Promise<Record<string, unknown>[]> {
  const db = await getDB()
  const rows: Record<string, unknown>[] = []
  for (const pid of profileIds) {
    rows.push(...(await db.getAllFromIndex('retirement_goals', 'by_profile', pid)))
  }
  return rows.sort(newestFirst)
}

/** What the app can observe: account balances, recent cashflow, and the age on the newest
 *  retirement goal, which the worker reads the same way. */
async function loadRetirementFacts(profileId?: number) {
  const db = await getDB()
  const pid = profileId ?? (await adapter.getCurrentProfileId())

  // Twelve months back from today on the person's calendar, which in the browser is the local one,
  // on the last day of a shorter month: 29 February 2028 reads from 28 February 2027, where
  // setMonth() overflowed to 1 March and left the 28th out.
  const sinceStr = addCalendarMonths(localToday(), -FACT_WINDOW_MONTHS)

  const accounts = await db.getAllFromIndex('accounts', 'by_profile', pid)
  const txns = await db.getAllFromIndex('transactions', 'by_profile', pid)
  const goals = await listRetirementGoals([pid])

  const cashflow: CashflowRow[] = txns
    .filter((t: Record<string, unknown>) => (t.date as string) >= sinceStr)
    .map((t: Record<string, unknown>) => ({
      date: t.date as string,
      amount: getAmount(t),
      type: t.type as string,
    }))

  const withAge = goals.find((g: Record<string, unknown>) => Number(g.current_age) > 0)

  return buildFacts({
    // Savings and investments: the money accounts, never a home or a car (shared/netWorth.ts).
    accountBalances: accounts
      .filter((a: Record<string, unknown>) => isMoneyAccount(a.type))
      .map((a: Record<string, unknown>) => (a.balance as number) || 0),
    cashflow,
    currentAge: withAge ? Number(withAge.current_age) : null,
  })
}

export async function compoundInterest(body: unknown): Promise<Response> {
  try {
    if (!body || typeof body !== 'object') return json({ error: 'Invalid data' }, 400)
    const {
      principal = 0,
      monthlyContribution = 0,
      annualReturn = 7,
      years = 10,
      compoundsPerYear = 12,
    } = body as Record<string, number>

    const rate = annualReturn / 100
    const n = compoundsPerYear

    const projection = []
    let balance = principal
    let totalContributions = principal

    for (let y = 0; y <= years; y++) {
      projection.push({
        year: y,
        balance: Math.round(balance),
        contributions: Math.round(totalContributions),
        interest: Math.round(balance - totalContributions),
      })

      const yearlyContribution = monthlyContribution * 12
      for (let p = 0; p < n; p++) {
        balance = balance * (1 + rate / n) + monthlyContribution
      }
      totalContributions += yearlyContribution
    }

    const scenarios = [
      { name: 'Conservative', return: 4, color: '#6e9bff' },
      { name: 'Moderate', return: 6, color: '#59d2a2' },
      { name: 'Optimistic', return: 8, color: '#f0a860' },
    ].map((s) => {
      const r = s.return / 100
      let bal = principal
      let contrib = principal
      for (let y = 0; y <= years; y++) {
        if (y > 0) {
          for (let p = 0; p < n; p++) {
            bal = bal * (1 + r / n) + monthlyContribution
          }
          contrib += monthlyContribution * 12
        }
      }
      return {
        name: s.name,
        return: s.return,
        color: s.color,
        finalBalance: Math.round(bal),
        totalContributions: Math.round(contrib),
        interest: Math.round(bal - contrib),
      }
    })

    return json({
      projection,
      principal,
      monthlyContribution,
      annualReturn,
      years,
      finalBalance: projection[projection.length - 1].balance,
      totalContributions: projection[projection.length - 1].contributions,
      totalInterest: projection[projection.length - 1].interest,
      scenarios,
    })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

/**
 * FIRE calculator. The accumulation phase is the shared model; only the drawdown loop is
 * specific to this endpoint, because withdrawals with no contributions are a different
 * phase from saving towards a target.
 */
export async function retirementCalculate(body: unknown): Promise<Response> {
  try {
    if (!body || typeof body !== 'object') return json({ error: 'Invalid data' }, 400)
    const {
      currentAge = 30,
      retirementAge = 65,
      currentSavings = 0,
      monthlyContribution = 0,
      annualReturn = 7,
      annualExpenses = 30000,
      withdrawalRate = 4,
      inflationRate = 0,
      expensesAtRetirement = null,
      country = '',
    } = body as Record<string, any>

    const colMultipliers: Record<string, number> = {
      usa: 1.0,
      europe: 0.9,
      switzerland: 1.3,
      croatia: 0.6,
      japan: 0.85,
    }
    const colFactor = colMultipliers[country as string] || 1.0
    const adjustedExpenses =
      expensesAtRetirement !== null ? (expensesAtRetirement as number) : annualExpenses * colFactor

    const monthsToRetirement = (retirementAge - currentAge) * 12
    if (monthsToRetirement <= 0) {
      return json({ error: ENTRY_ANSWERS.retirementAge }, 400)
    }

    const today = localMonth()
    const accumulate = (returnPct: number) =>
      projectRetirement({
        startMonth: today,
        netWorth: currentSavings,
        monthlyIncome: monthlyContribution,
        monthlyExpenses: 0,
        annualReturnPct: returnPct,
        // Passed through rather than discarded: this used to accept an inflation rate and
        // then drop it on the floor, so the answer ignored what the caller asked for.
        annualInflationPct: inflationRate,
        // Twice the horizon, so a plan that misses the chosen retirement age still reports
        // the age it would have worked at rather than reporting nothing.
        horizonMonths: monthsToRetirement * 2,
        safeWithdrawalRatePct: withdrawalRate,
        lifestyles: [{ id: 'fire', label: 'FIRE', monthlySpendToday: adjustedExpenses / 12 }],
      })

    const projection = accumulate(annualReturn)
    const fireNumber = projection.lifestyles[0].targetToday
    const crossing = projection.lifestyles[0].crossing
    const fireMonth = crossing ? crossing.index : null
    const fireAge = crossing ? currentAge + crossing.index / 12 : null
    const savingsAtRetirement = projection.rows[monthsToRetirement].netWorth

    const timeline = projection.rows
      .filter((r) => r.index <= monthsToRetirement && r.index % 12 === 0)
      .map((r) => ({
        year: currentAge + r.index / 12,
        age: Math.round(currentAge + r.index / 12),
        savings: Math.round(r.netWorth),
      }))

    const withdrawalTimeline = []
    if (fireMonth !== null) {
      let remaining = savingsAtRetirement
      for (let y = 0; y < 20; y++) {
        remaining = remaining * (1 + annualReturn / 100) - adjustedExpenses
        withdrawalTimeline.push({
          year: y + 1,
          savings: Math.max(0, Math.round(remaining)),
          balance: Math.max(0, Math.round(remaining)),
        })
      }
    }

    const scenarios = [
      { name: 'Conservative', ret: 4 },
      { name: 'Moderate', ret: 6 },
      { name: 'Optimistic', ret: 8 },
    ].map((s) => {
      const run = accumulate(s.ret)
      const hit = run.lifestyles[0].crossing
      const fa = hit ? currentAge + hit.index / 12 : null
      return {
        name: s.name,
        return: s.ret,
        fireNumber: Math.round(run.lifestyles[0].targetToday),
        fireAge: fa ? Math.round(fa * 10) / 10 : null,
        reached: fa !== null,
        savingsAtFire: Math.round(run.finalNetWorth),
        shortfall: fa === null ? Math.round(run.lifestyles[0].targetToday - run.finalNetWorth) : 0,
      }
    })

    return json({
      fireNumber: Math.round(fireNumber),
      fireAge: fireAge ? Math.round(fireAge * 10) / 10 : null,
      fireMonth,
      fireYear: fireAge ? Math.floor(fireAge) : null,
      savingsAtRetirement: Math.round(savingsAtRetirement),
      monthsToFire: fireMonth,
      currentNWAtFire: Math.round(savingsAtRetirement),
      traditionalRetirementAge: 65,
      timeline: timeline.filter((t) => t.year % 5 === 0 || t.year === currentAge),
      withdrawalTimeline,
      scenarios,
      inputs: {
        currentAge,
        retirementAge,
        currentSavings,
        monthlyContribution,
        annualReturn,
        adjustedExpenses,
        withdrawalRate,
        inflationRate,
        country,
        expensesAtRetirement,
      },
    })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

/**
 * GET /api/calculator/emergency-fund: the answer the Worker gives (shared/emergencyFund.ts), from
 * the profile's entries before this month, its categories and its accounts.
 */
export async function emergencyFund(): Promise<Response> {
  try {
    const db = await getDB()
    const pid = await adapter.getCurrentProfileId()
    const today = localToday()
    const monthStart = `${today.slice(0, 7)}-01`
    const rows = (await db.getAllFromIndex('transactions', 'by_profile', pid)) as Record<
      string,
      unknown
    >[]
    const transactions = rows
      .filter((t) => typeof t.date === 'string' && t.date < monthStart)
      .map((t) => ({
        date: t.date as string,
        type: t.type as string,
        amount: Number(t.amount) || 0,
        amount_local: typeof t.amount_local === 'number' ? t.amount_local : null,
        category_id: typeof t.category_id === 'number' ? t.category_id : null,
      }))
    const categories = await db.getAllFromIndex('categories', 'by_profile', pid)
    const accounts = await db.getAllFromIndex('accounts', 'by_profile', pid)
    return json(emergencyFundAnswer({ today, transactions, categories, accounts }))
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

/**
 * The projection, from the user's saved assumptions with anything they have not set filled
 * in from their own data. Same shared model the Worker runs, and the same response.
 */
export async function retirementProjection(): Promise<Response> {
  try {
    const [saved, facts] = await Promise.all([loadSavedRetirementSettings(), loadRetirementFacts()])
    const today = localMonth()
    const { settings, filled, missing } = deriveSettings(saved, facts, today)
    const projection = projectRetirement(settingsToInput(settings, today))
    return json({ settings, filled, missing, projection })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

/** The saved assumptions, with what derivation could fill and what it could not. */
export async function retirementSettingsGet(): Promise<Response> {
  try {
    const [saved, facts] = await Promise.all([loadSavedRetirementSettings(), loadRetirementFacts()])
    const today = localMonth()
    const { settings, filled, missing } = deriveSettings(saved, facts, today)
    return json({ settings, facts, filled, missing, startMonth: today })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

export async function retirementSettingsUpdate(body: unknown): Promise<Response> {
  try {
    // Checked by the rules the Worker and the planner run too (shared/retirementPlanSchema.ts): a
    // value outside its range is refused at its field rather than moved into it, and a plan that
    // fits is stored as normalizeSettings stores it.
    const checked = checkRetirementPlan(body)
    if (!checked.ok) return refuse(checked.fields)
    const settings = checked.value
    const db = await getDB()
    const pid = await adapter.getCurrentProfileId()
    await db.put('settings', { key: settingsKeyFor(pid), value: settings })
    // Re-derive and return the provenance too. Saving is what stops a field being derived,
    // so a client that only took `settings` from here went on showing "filled in from your
    // data" against figures the user had just entered by hand.
    //
    // What is stored is the normalised object, so every key is present and `filled` comes
    // back empty by construction. `missing` does not: it reports what the user's data
    // cannot answer at all, which a save does not change.
    const facts = await loadRetirementFacts()
    const derived = deriveSettings(settings, facts, localMonth())
    return json({
      settings: derived.settings,
      filled: derived.filled,
      missing: derived.missing,
    })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

/**
 * Some of the plan's figures, by name, the others left as they are, with what they were before: the
 * Worker's PATCH. In the profile the request names, so Undo in a notice still on screen after a
 * switch puts back the plan it changed.
 */
export async function retirementSettingsChange(
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  try {
    const checked = checkPlanChange(body)
    if (!checked.ok) return refuse(checked.fields)
    const pid = await rowWriteProfileId(headers)
    if (pid === null) return profileGone()
    const { plan, before } = changePlan(await loadSavedRetirementSettings(pid), checked.value)
    const db = await getDB()
    if (Object.keys(plan).length === 0) await db.delete('settings', settingsKeyFor(pid))
    else if (Object.keys(checked.value).length > 0) {
      await db.put('settings', { key: settingsKeyFor(pid), value: plan })
    }
    const facts = await loadRetirementFacts(pid)
    const { settings, filled, missing } = deriveSettings(plan, facts, localMonth())
    return json({ settings, filled, missing, before })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

// Retirement goals have a store of their own, as they have a table of their own in the worker
// (worker/src/routes/retirement-goals.ts), and these handlers keep to that route's contract.
// They used to write the savings-goal store, so the Goals page listed retirement goals, and
// PUT and DELETE here reached any savings goal of any profile.

export async function retirementGoals(): Promise<Response> {
  try {
    const goals = await listRetirementGoals(adapter.getCurrentProfileIds())
    return json({ goals, settings: await loadSavedRetirementSettings() })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

/**
 * A new goal, checked by the rules the Worker and the goal dialog run too
 * (shared/retirementGoalSchema.ts): a refused body answers 400 at its fields.
 */
export async function retirementGoalCreate(body: unknown): Promise<Response> {
  const checked = checkRetirementGoalCreate(body)
  if (!checked.ok) return refuse(checked.fields)
  const goal = checked.value
  const pid = await adapter.getCurrentProfileId()
  const db = await getDB()
  const id = (await db.add('retirement_goals', {
    profile_id: pid,
    ...goal,
    // D1's `created_at DEFAULT CURRENT_TIMESTAMP`, which orders the list.
    created_at: new Date().toISOString(),
  })) as number
  // The Worker answers these fields of what it stored, not the whole row, and answers 200.
  return json({
    id,
    name: goal.name,
    target_amount: goal.target_amount,
    current_amount: goal.current_amount,
    deadline: goal.deadline,
    notes: goal.notes,
    profile_id: pid,
  })
}

/**
 * An edit checks and writes only the fields whose value it changes (decision 2), as the Worker's
 * does: a goal an older version stored under other rules can still be renamed, and a field the
 * body leaves out keeps its stored value. Its id, profile and creation date are never the body's.
 */
export async function retirementGoalUpdate(
  params: Record<string, string>,
  body: unknown
): Promise<Response> {
  const existing = await currentProfileRecord('retirement_goals', idParam(params))
  if (!existing) return notFound('retirementGoal')
  const checked = checkRetirementGoalEdit(body, existing)
  if (!checked.ok) return refuse(checked.fields)
  if (Object.keys(checked.value).length > 0) {
    const db = await getDB()
    await db.put('retirement_goals', { ...existing, ...checked.value })
  }
  return ok()
}

export async function retirementGoalDelete(params: Record<string, string>): Promise<Response> {
  const id = idParam(params)
  if (!(await currentProfileRecord('retirement_goals', id))) return notFound('retirementGoal')
  const db = await getDB()
  await db.delete('retirement_goals', id)
  return ok()
}
