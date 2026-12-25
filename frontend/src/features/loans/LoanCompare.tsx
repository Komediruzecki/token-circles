/**
 * Compare: the loan as planned (A) beside a what-if (B), with the presets already worked out from
 * the loan. One click picks a template with its first preset; a select changes the preset; the
 * mode says what the extra payments do. "Compare both modes" sets the same what-if side by side
 * as finishing sooner and paying less each month, and "Use as A" pins B to compare against.
 *
 * Nothing here is stored: the picks live in the address (decision R7), so the page only reports
 * them upward and renders whatever the address says.
 */
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js'
import { formatNumber } from '../../../../shared/i18n/format'
import {
  applyWhatIf,
  buildWhatIf,
  runScenario,
  stepAmount,
  templateTakesMode,
} from '../../../../shared/loanScenarios'
import { addCalendarMonths, rateStretches } from '../../../../shared/loanSchedule'
import NumberField from '../../components/NumberField'
import LoanBalanceChart from './LoanBalanceChart'
import { LOAN_COMPARE } from './loanCompare.messages'
import {
  bothModesSentence,
  choiceTitle,
  compareSentence,
  differenceLine,
  inMonthsLabel,
  modeName,
  monthLong,
  monthOfYearName,
  monthShort,
  movedBy,
  pointsLabel,
  roundUpAddsNothing,
  templateName,
  yearsEarlierLabel,
} from './loanCopy'
import styles from './Loans.module.css'
import type {
  ScenarioFacts,
  TemplateId,
  TemplateOption,
  WhatIfChoice,
} from '../../../../shared/loanScenarios'
import type { LoanInput } from '../../../../shared/loanSchedule'
import type { ChartSeries } from './LoanBalanceChart'
import type { Formats } from './loanCopy'
import type { ScenarioMode, ScenarioPick } from './loanRoute'

/** How many frames the pick's scroll waits for the strip to be in the page before it gives up. */
const STRIP_ATTACH_FRAMES = 30

interface Props {
  loan: LoanInput
  /** The month of the next payment; null once the loan is repaid. */
  from: number | null
  options: TemplateOption[]
  b: ScenarioPick | null
  a: ScenarioPick | null
  onPick: (b: ScenarioPick | null, a: ScenarioPick | null) => void
  formats: Formats
  axisMoney: (amount: number) => string
}

/** A field of a template's choice: how its control is labelled and how each value reads. */
interface FieldSpec {
  key: string
  label: string
  text: (value: number) => string
  /** An amount of money: typed, or moved a step at a time, as well as picked from the presets. */
  money?: boolean
}

/** The most an amount can be and still be read back from the address (loanRoute's FIELDS). */
const MOST = 1e12

function fieldsOf(template: TemplateId, f: Formats): FieldSpec[] {
  const money = (v: number) => f.wholeMoney(v)
  switch (template) {
    case 'more-each-month':
      return [{ key: 'amount', label: LOAN_COMPARE.moreEachMonth, text: money, money: true }]
    case 'round-up':
      return [{ key: 'target', label: LOAN_COMPARE.payEachMonth, text: money, money: true }]
    case 'one-payment':
      return [
        { key: 'amount', label: LOAN_COMPARE.amount, text: money, money: true },
        { key: 'inMonths', label: LOAN_COMPARE.when, text: inMonthsLabel },
      ]
    case 'yearly-bonus':
      return [
        { key: 'amount', label: LOAN_COMPARE.amount, text: money, money: true },
        { key: 'monthOfYear', label: LOAN_COMPARE.every, text: monthOfYearName },
      ]
    case 'extra-installment':
      return [{ key: 'monthOfYear', label: LOAN_COMPARE.every, text: monthOfYearName }]
    case 'done-by':
      return [{ key: 'yearsEarlier', label: LOAN_COMPARE.done, text: yearsEarlierLabel }]
    case 'rate-change':
      return [{ key: 'points', label: LOAN_COMPARE.rateFromNext, text: pointsLabel }]
  }
}

const MODE_ORDER: ScenarioMode[] = ['shorten', 'lower', 'both']

/** One side of the comparison. `base` is what B is measured against; none for A itself. */
interface Side {
  key: string
  swatch: 'a' | 'b'
  /** "A" or "B"; empty when both sides are B, set as the two modes. */
  letter: string
  title: string
  mode: string
  facts: ScenarioFacts
  base: ScenarioFacts | null
  /** What the pick adds to every payment from the next one, if anything. */
  monthlyExtra: number
}

export default function LoanCompare(props: Props) {
  const f = () => props.formats
  const from = () => props.from ?? 1

  const run = (pick: ScenarioPick | null, mode: 'shorten' | 'lower') =>
    pick ? applyWhatIf(props.loan, buildWhatIf(props.loan, from(), pick.choice, mode)) : props.loan

  const aMode = () => (props.a?.mode === 'lower' ? 'lower' : 'shorten')
  const bMode = (): ScenarioMode =>
    props.b && templateTakesMode(props.b.choice.template) ? props.b.mode : 'shorten'

  const aLoan = createMemo(() => run(props.a, aMode()))
  const A = createMemo(() => runScenario(aLoan(), from()))
  const bLoan = createMemo(() =>
    props.b && bMode() !== 'both' ? run(props.b, bMode() as 'shorten' | 'lower') : null
  )
  const B = createMemo(() => {
    const loan = bLoan()
    return loan ? runScenario(loan, from()) : null
  })
  const both = createMemo(() =>
    props.b && bMode() === 'both'
      ? {
          sooner: runScenario(run(props.b, 'shorten'), from()),
          lower: runScenario(run(props.b, 'lower'), from()),
        }
      : null
  )

  const installmentNow = () => A().installmentNow
  const titleOf = (choice: WhatIfChoice) => choiceTitle(choice, f(), installmentNow())
  const aTitle = () => (props.a ? titleOf(props.a.choice) : LOAN_COMPARE.asPlanned)
  const bTitle = () => (props.b ? titleOf(props.b.choice) : '')
  const savedCount = () => props.loan.prepayments?.length ?? 0
  const modeLine = (pick: ScenarioPick | null, mode: ScenarioMode) => {
    if (!pick) {
      const n = savedCount()
      return n === 0 ? LOAN_COMPARE.asItStands : LOAN_COMPARE.withSaved(n)
    }
    if (pick.choice.template === 'done-by') return LOAN_COMPARE.soonerByMore
    if (pick.choice.template === 'rate-change') return LOAN_COMPARE.movesWithRate
    return modeName(mode)
  }

  /** The extra a pick adds to every payment from the next one: a monthly rule, or done-by's. */
  const monthlyExtra = (pick: ScenarioPick | null, mode: 'shorten' | 'lower') =>
    pick
      ? buildWhatIf(props.loan, from(), pick.choice, mode)
          .every.filter((rule) => rule.every_months === 1 && rule.from_month <= from())
          .reduce((sum, rule) => sum + rule.amount, 0)
      : 0

  const sides = createMemo<Side[]>(() => {
    const aSide: Side = {
      key: 'a',
      swatch: 'a',
      letter: 'A',
      title: aTitle(),
      mode: modeLine(props.a, aMode()),
      facts: A(),
      base: null,
      monthlyExtra: monthlyExtra(props.a, aMode()),
    }
    const pair = both()
    if (pair) {
      // The same what-if twice: the mode is what tells the two apart, so it heads each side.
      return [
        {
          key: 'shorten',
          swatch: 'a',
          letter: '',
          title: modeName('shorten'),
          mode: bTitle(),
          facts: pair.sooner,
          base: A(),
          monthlyExtra: monthlyExtra(props.b, 'shorten'),
        },
        {
          key: 'lower',
          swatch: 'b',
          letter: '',
          title: modeName('lower'),
          mode: bTitle(),
          facts: pair.lower,
          base: A(),
          monthlyExtra: monthlyExtra(props.b, 'lower'),
        },
      ]
    }
    const b = B()
    if (!b) return [aSide]
    const mode = bMode() === 'lower' ? 'lower' : 'shorten'
    return [
      aSide,
      {
        key: 'b',
        swatch: 'b',
        letter: 'B',
        title: bTitle(),
        mode: modeLine(props.b, bMode()),
        facts: b,
        base: A(),
        monthlyExtra: monthlyExtra(props.b, mode),
      },
    ]
  })

  /** The rate and date of the month B stops being repaid in, for the sentence. */
  const never = () => {
    const b = B()
    const loan = bLoan()
    if (!b || !loan || b.neverPaysOffFrom === null) return null
    return {
      rate: rateStretches(loan, b.neverPaysOffFrom)[0]?.rate ?? null,
      date: addCalendarMonths(props.loan.start_date, b.neverPaysOffFrom - 1) || null,
    }
  }

  const sentence = createMemo(() => {
    const pair = both()
    if (pair) return bothModesSentence(A(), pair.sooner, pair.lower, from(), f())
    const b = B()
    if (b) {
      const nothing = props.b ? roundUpAddsNothing(props.b.choice, installmentNow(), f()) : null
      if (nothing) return nothing
      return compareSentence({ a: A(), b, from: from(), aIsPlan: !props.a, never: never() }, f())
    }
    const a = A()
    if (a.payoffMonth === null) return LOAN_COMPARE.plannedNever
    return LOAN_COMPARE.plannedDone({
      when: monthLong(a.payoffDate, a.payoffMonth),
      interest: f().wholeMoney(a.totalInterest),
    })
  })

  const diff = createMemo(() => {
    const pair = both()
    if (pair) {
      return [
        LOAN_COMPARE.modeDifference({
          mode: modeName('shorten'),
          difference: differenceLine(A(), pair.sooner, from(), f()),
        }),
        LOAN_COMPARE.modeDifference({
          mode: modeName('lower'),
          difference: differenceLine(A(), pair.lower, from(), f()),
        }),
      ]
    }
    const b = B()
    return b ? [differenceLine(A(), b, from(), f())] : []
  })

  const startBalance = () => {
    const rows = A().rows
    return from() <= 1 ? props.loan.principal : (rows[from() - 2]?.balance ?? 0)
  }

  const chartSeries = createMemo<ChartSeries[]>(() =>
    sides().map((s) => ({
      key: s.swatch,
      label: both() ? s.title : s.letter,
      rows: s.facts.rows,
      payoffMonth: s.facts.payoffMonth,
    }))
  )

  const chartCaption = () => {
    if (both()) return LOAN_COMPARE.owedModes
    if (!B()) return LOAN_COMPARE.owedPlanned
    return props.a
      ? LOAN_COMPARE.owedAgainstA({ a: aTitle(), b: bTitle() })
      : LOAN_COMPARE.owedAgainstPlan({ b: bTitle() })
  }

  const chartDescription = () =>
    sides()
      .map((s) => {
        const name = both() ? s.title : LOAN_COMPARE.lettered({ letter: s.letter, title: s.title })
        return s.facts.payoffMonth === null
          ? LOAN_COMPARE.lineNever({ name })
          : LOAN_COMPARE.lineRepaid({
              name,
              when: monthLong(s.facts.payoffDate, s.facts.payoffMonth),
            })
      })
      .join(' ')

  // ── Picking ─────────────────────────────────────────────────────────────

  const pickTemplate = (option: TemplateOption) => {
    const mode = templateTakesMode(option.template) ? (props.b ? bMode() : 'shorten') : 'shorten'
    props.onPick({ choice: option.first, mode }, props.a)
  }

  // On a phone the chips scroll sideways and the strip starts at its left end, so a pick past the
  // edge, Rate change after a reload, would sit out of sight. The picked chip is brought into view
  // when the strip appears and whenever another template is picked; another preset of the same
  // template leaves the strip where it is, and so does anything else, so it never undoes a scroll
  // of the person's own. At once when the strip appears or motion is turned down, gliding
  // otherwise.
  //
  // After a reload the strip can exist before it is in the document, and a detached element does
  // not scroll: the one call landed there and the strip stayed at its left end. So the scroll
  // waits, a frame at a time, until the strip is in the page.
  const [strip, setStrip] = createSignal<HTMLDivElement>()
  const pickedTemplate = createMemo(() => props.b?.choice.template)
  createEffect(
    on([strip, pickedTemplate], ([el], before) => {
      if (!el) return
      const glide =
        before?.[0] === el && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      let frame = 0
      let framesLeft = STRIP_ATTACH_FRAMES
      const bringIntoView = () => {
        if (!el.isConnected) {
          if (framesLeft-- > 0) frame = requestAnimationFrame(bringIntoView)
          return
        }
        el.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({
          block: 'nearest',
          inline: 'center',
          behavior: glide ? 'smooth' : 'auto',
        })
      }
      bringIntoView()
      onCleanup(() => {
        cancelAnimationFrame(frame)
      })
    })
  )

  const setField = (key: string, value: number) => {
    if (!props.b) return
    props.onPick(
      { ...props.b, choice: { ...props.b.choice, [key]: value } as WhatIfChoice },
      props.a
    )
  }

  const setMode = (mode: ScenarioMode) => {
    if (props.b) props.onPick({ ...props.b, mode }, props.a)
  }

  const onModeKey = (e: KeyboardEvent) => {
    const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }
    const step = keys[e.key]
    if (!step) return
    e.preventDefault()
    const i = MODE_ORDER.indexOf(bMode())
    const next = MODE_ORDER[(i + step + MODE_ORDER.length) % MODE_ORDER.length]
    setMode(next)
    const group = e.currentTarget as HTMLElement
    queueMicrotask(() => group.querySelector<HTMLElement>(`[data-mode="${next}"]`)?.focus())
  }

  const optionOf = (template: TemplateId) => props.options.find((o) => o.template === template)
  const presetsFor = (template: TemplateId) =>
    (optionOf(template)?.presets ?? {}) as Record<string, number[]>
  const stepFor = (template: TemplateId, key: string) =>
    ((optionOf(template)?.steps ?? {}) as Record<string, number | undefined>)[key] ?? 1
  /** The lowest amount − goes to: one step, or for round up the first target that pays more. */
  const floorFor = (template: TemplateId, key: string) =>
    key === 'target'
      ? (presetsFor(template).target?.[0] ?? stepFor(template, key))
      : stepFor(template, key)

  /** A typed amount, kept whole. An emptied box, or one under 1, keeps the amount it had. */
  const setAmount = (key: string, value: number | null) => {
    if (value === null || value < 1) return
    setField(key, Math.min(MOST, Math.round(value)))
  }

  // Built again only when the template changes. Built from the pick itself, every amount typed
  // would hand <For> new fields, and it would rebuild the box under the caret on each keystroke.
  const fields = createMemo(() => {
    const template = pickedTemplate()
    return template ? fieldsOf(template, f()) : []
  })

  /**
   * An amount: one step down, the box to type in, the suggested amounts, one step up. The step
   * comes with the presets (templateOptions), so a monthly extra moves by tens and a one-off
   * payment on a large loan by thousands.
   */
  const amountField = (template: TemplateId, field: FieldSpec) => {
    const id = `loans-amount-${field.key}`
    const current = () =>
      (props.b?.choice as unknown as Record<string, number> | undefined)?.[field.key] ?? 0
    const step = () => stepFor(template, field.key)
    const floor = () => floorFor(template, field.key)
    const presets = () => presetsFor(template)[field.key] ?? []
    const presetValue = () => (presets().includes(current()) ? String(current()) : '')
    return (
      <div class={styles.field}>
        <label for={id}>{field.label}</label>
        <div class={styles.amount} role="group" aria-label={field.label}>
          <button
            type="button"
            class={styles.amountStep}
            data-test-id={`loans-step-down-${field.key}`}
            aria-label={LOAN_COMPARE.lowerBy({ amount: f().wholeMoney(step()) })}
            disabled={current() <= floor()}
            onClick={() => {
              setField(field.key, stepAmount(current(), step(), -1, floor()))
            }}
          >
            −{formatNumber(step(), { maximumFractionDigits: 0 })}
          </button>
          <NumberField<null>
            id={id}
            class={styles.amountInput}
            testId={id}
            amount
            step="1"
            min="1"
            value={current()}
            emptyValue={null}
            onChange={(value) => {
              setAmount(field.key, value)
            }}
          />
          <span class={styles.amountPresets}>
            <svg
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
            <select
              data-test-id={`loans-preset-${field.key}`}
              aria-label={LOAN_COMPARE.suggested}
              value={presetValue()}
              onChange={(e) => {
                setField(field.key, Number(e.currentTarget.value))
              }}
            >
              <option value="" disabled>
                {LOAN_COMPARE.suggested}
              </option>
              <For each={presets()}>
                {(value) => <option value={String(value)}>{field.text(value)}</option>}
              </For>
            </select>
          </span>
          <button
            type="button"
            class={styles.amountStep}
            data-test-id={`loans-step-up-${field.key}`}
            aria-label={LOAN_COMPARE.raiseBy({ amount: f().wholeMoney(step()) })}
            disabled={current() >= MOST}
            onClick={() => {
              setField(field.key, Math.min(MOST, stepAmount(current(), step(), 1, floor())))
            }}
          >
            +{formatNumber(step(), { maximumFractionDigits: 0 })}
          </button>
        </div>
      </div>
    )
  }

  const valuesFor = (key: string): number[] => {
    if (!props.b) return []
    const current = (props.b.choice as unknown as Record<string, number>)[key]
    const offered = presetsFor(props.b.choice.template)[key] ?? []
    return offered.includes(current) ? offered : [...offered, current].sort((x, y) => x - y)
  }

  // ── Rendering ───────────────────────────────────────────────────────────

  const money = (n: number | null) => (n === null ? '–' : f().money(n))

  const installmentNote = (facts: ScenarioFacts): string | null => {
    const changes = facts.installmentChanges
    if (changes.length === 0) return null
    const first = changes[0]
    if (changes.length > 3) {
      const last = changes[changes.length - 1]
      const way = last.installment < (facts.installmentNow ?? 0) ? 'falls' : 'rises'
      return LOAN_COMPARE.installmentMoves(way, {
        amount: f().money(last.installment),
        when: monthShort(last.date, last.month),
      })
    }
    return LOAN_COMPARE.installmentThen({
      amount: f().money(first.installment),
      when: monthShort(first.date, first.month),
    })
  }

  const endNote = (side: Side): string | null => {
    if (!side.base || side.facts.payoffMonth === null || side.base.payoffMonth === null) return null
    const months = side.base.payoffMonth - side.facts.payoffMonth
    if (months === 0) return LOAN_COMPARE.sameEnd
    return movedBy(months)
  }

  /** Interest saved against A, or the interest added when B costs more (a rate rise). */
  const saved = (side: Side): { label: string; text: string } => {
    if (!side.base || side.facts.payoffMonth === null || side.base.payoffMonth === null)
      return { label: LOAN_COMPARE.interestSaved, text: '–' }
    const value = side.base.totalInterest - side.facts.totalInterest
    return value < 0
      ? { label: LOAN_COMPARE.extraInterest, text: f().money(-value) }
      : { label: LOAN_COMPARE.interestSaved, text: f().money(value) }
  }

  return (
    <div class={styles.panel} data-test-id="loans-compare">
      <Show
        when={props.from !== null && props.options.length > 0}
        fallback={
          <p class={styles.prompt} data-test-id="loans-compare-done">
            {props.from === null ? LOAN_COMPARE.paidOff : LOAN_COMPARE.onePaymentLeft}
          </p>
        }
      >
        <div
          ref={setStrip}
          class={styles.chips}
          role="group"
          aria-label={LOAN_COMPARE.whatIf}
          data-test-id="loans-templates"
        >
          <For each={props.options}>
            {(option) => (
              <button
                type="button"
                class={styles.chip}
                aria-pressed={props.b?.choice.template === option.template}
                data-test-id={`loans-template-${option.template}`}
                onClick={() => {
                  pickTemplate(option)
                }}
              >
                {templateName(option.template)}
              </button>
            )}
          </For>
        </div>

        <Show when={props.b}>
          {(b) => (
            <div class={styles.controls} data-test-id="loans-compare-controls">
              <For each={fields()}>
                {(field) =>
                  field.money ? (
                    amountField(b().choice.template, field)
                  ) : (
                    <label class={styles.field}>
                      {field.label}
                      <select
                        class={styles.select}
                        data-test-id={`loans-preset-${field.key}`}
                        value={String((b().choice as unknown as Record<string, number>)[field.key])}
                        onChange={(e) => {
                          setField(field.key, Number(e.currentTarget.value))
                        }}
                      >
                        <For each={valuesFor(field.key)}>
                          {(value) => <option value={String(value)}>{field.text(value)}</option>}
                        </For>
                      </select>
                    </label>
                  )
                }
              </For>

              <Show when={templateTakesMode(b().choice.template)}>
                <div
                  class={styles.segments}
                  role="radiogroup"
                  aria-label={LOAN_COMPARE.extrasDo}
                  onKeyDown={onModeKey}
                >
                  <For each={MODE_ORDER}>
                    {(mode) => (
                      <button
                        type="button"
                        role="radio"
                        class={styles.segment}
                        aria-checked={bMode() === mode}
                        tabIndex={bMode() === mode ? 0 : -1}
                        data-mode={mode}
                        data-test-id={`loans-mode-${mode}`}
                        onClick={() => {
                          setMode(mode)
                        }}
                      >
                        {modeName(mode)}
                      </button>
                    )}
                  </For>
                </div>
              </Show>

              <Show when={bMode() !== 'both'}>
                <button
                  type="button"
                  class={styles.button}
                  data-test-id="loans-use-as-a"
                  onClick={() => {
                    props.onPick(null, { choice: b().choice, mode: bMode() })
                  }}
                >
                  {LOAN_COMPARE.useAsA}
                </button>
              </Show>
              <Show when={props.a}>
                <button
                  type="button"
                  class={styles.buttonQuiet}
                  data-test-id="loans-reset-a"
                  onClick={() => {
                    props.onPick(props.b, null)
                  }}
                >
                  {LOAN_COMPARE.backToPlan}
                </button>
              </Show>
            </div>
          )}
        </Show>

        <p class={styles.sentence} data-test-id="loans-compare-sentence" aria-live="polite">
          {sentence()}
        </p>

        <div class={styles.sides}>
          <For each={sides()}>
            {(side) => (
              <section
                class={styles.side}
                data-test-id={`loans-compare-side-${side.key}`}
                aria-label={
                  side.letter
                    ? LOAN_COMPARE.sideLettered({
                        letter: side.letter,
                        title: side.title,
                        mode: side.mode,
                      })
                    : LOAN_COMPARE.side({ title: side.title, mode: side.mode })
                }
              >
                <div class={styles.sideHead}>
                  <span
                    class={`${styles.swatch} ${side.swatch === 'a' ? styles.swatchA : styles.swatchB}`}
                    aria-hidden="true"
                  />
                  <span class={styles.sideLetter}>{side.letter}</span>
                  <h3 class={styles.sideTitle} data-test-id={`loans-compare-${side.key}-title`}>
                    {side.title}
                  </h3>
                  <p class={styles.sideMode}>{side.mode}</p>
                </div>
                <dl class={styles.rows}>
                  <div>
                    <dt>{LOAN_COMPARE.doneIn}</dt>
                    <dd data-test-id={`loans-compare-${side.key}-payoff`}>
                      {side.facts.payoffMonth === null
                        ? LOAN_COMPARE.never
                        : monthShort(side.facts.payoffDate, side.facts.payoffMonth)}
                      <Show when={endNote(side)}>{(note) => <small>{note()}</small>}</Show>
                    </dd>
                  </div>
                  <div>
                    <dt>{LOAN_COMPARE.installmentNow}</dt>
                    <dd data-test-id={`loans-compare-${side.key}-installment`}>
                      {money(side.facts.installmentNow)}
                      <Show when={side.monthlyExtra > 0}>
                        <small>
                          {LOAN_COMPARE.plusExtra({ amount: f().money(side.monthlyExtra) })}
                        </small>
                      </Show>
                      <Show when={installmentNote(side.facts)}>
                        {(note) => <small>{note()}</small>}
                      </Show>
                    </dd>
                  </div>
                  <div>
                    <dt>{LOAN_COMPARE.totalInterest}</dt>
                    <dd data-test-id={`loans-compare-${side.key}-interest`}>
                      {side.facts.payoffMonth === null ? '–' : f().money(side.facts.totalInterest)}
                    </dd>
                  </div>
                  <div>
                    <dt>{saved(side).label}</dt>
                    <dd data-test-id={`loans-compare-${side.key}-saved`}>{saved(side).text}</dd>
                  </div>
                  <div>
                    <dt>{LOAN_COMPARE.paidExtra}</dt>
                    <dd data-test-id={`loans-compare-${side.key}-extra`}>
                      {f().money(side.facts.totalExtra)}
                    </dd>
                  </div>
                </dl>
              </section>
            )}
          </For>
          <Show when={!props.b}>
            <p class={styles.prompt} data-test-id="loans-compare-prompt">
              {props.a ? LOAN_COMPARE.pickAgainstA : LOAN_COMPARE.pickAgainstPlan}
            </p>
          </Show>
        </div>

        <figure class={styles.chartCard} style={{ margin: 0 }}>
          <figcaption class={styles.chartCaption}>{chartCaption()}</figcaption>
          <LoanBalanceChart
            series={chartSeries()}
            from={from()}
            startBalance={startBalance()}
            axisMoney={props.axisMoney}
            description={chartDescription()}
          />
        </figure>

        <Show when={diff().length > 0}>
          <div class={styles.diffBar} data-test-id="loans-compare-diff" aria-hidden="true">
            <For each={diff()}>{(line) => <div>{line}</div>}</For>
          </div>
        </Show>
      </Show>
    </div>
  )
}
