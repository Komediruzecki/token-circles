/**
 * Gross to net: what a Croatian pay leaves of its gross, and what gross a net takes, to the cent.
 *
 * The rules and rates are shared/pay/, the page only asks and shows. It counts in euro whatever
 * the app's currency is, and says so with every amount. The year follows the person's calendar
 * until they pick one; a year counted with older rules or older town rates says it on screen.
 */
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show } from 'solid-js'
import { townRates } from '../../../../shared/pay/hrTowns'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip from '../../components/InfoTip'
import PageTitle from '../../components/PageTitle'
import { useAppState } from '../../core/appStore'
import { deviceOwner } from '../../core/deviceOwner'
import { PAGES } from '../../core/pages.messages'
import { signalPageReady } from '../../core/pageTransition'
import { usePageActive } from '../../core/pageVisibility'
import { useLocalDay } from '../../utils/localDay'
import { createFlowMarks } from '../redesignShell/flowMarks'
import AdvancedRows from './AdvancedRows'
import { AnswerBar, YearRows } from './AnswerParts'
import { Chevron, Pick, Stepper, stepTo } from './controls'
import { GROSS_NET } from './grossNet.messages'
import styles from './GrossNet.module.css'
import InApp from './InApp'
import { MAX_AMOUNT, monthsPaid } from './payAdvanced'
import {
  amountNote,
  euro,
  MAX_CHILDREN,
  olderYearNote,
  parseAmount,
  payAnswer,
  payYear,
  readSettings,
  saveSettings,
  shownAmount,
  yearChoices,
} from './payForm'
import PaySlip from './PaySlip'
import { PAY_TIPS } from './payTips.messages'
import { countedFromAdvanced, yearTotals } from './payTotals'
import { costTip, ratePair, townName } from './payWords'
import SourcesSheet from './SourcesSheet'
import TownPicker from './TownPicker'
import type { Cents } from '../../../../shared/pay/types'
import type { PaySettings } from './payForm'
import type { AdvancedGroup } from './payTotals'
import type { NetName } from './payWords'

/** How long after the last key the amount counts as finished: said aloud, and judged. */
const SETTLE_MS = 900

const MODES = ['simple', 'advanced'] as const

/** The answer as one figure. Wider than the screen (larger text), it breaks before its cents. */
function Figure(props: { text: string }) {
  const cents = () => /[.,]\d{2}\D*$/.exec(props.text)?.[0] ?? ''
  return (
    <>
      {props.text.slice(0, props.text.length - cents().length)}
      <wbr />
      {cents()}
    </>
  )
}

export default function GrossNet() {
  const active = usePageActive('grossNet')
  const today = useLocalDay(active)
  const thisYear = createMemo(() => payYear(today()))
  const state = useAppState()
  /** Whose page it is now; `owner` follows it once the last one's pay is put away. */
  const whose = createMemo(on(() => [state.profileVersion, active()], deviceOwner))
  /** Whose pay is on screen. Saved under this one, also while another profile is being opened. */
  let owner = deviceOwner()
  const [settings, setSettings] = createSignal<PaySettings>(readSettings(owner))
  const [sheet, setSheet] = createSignal<'towns' | 'sources' | null>(null)
  const [fall, setFall] = createSignal(0)
  /** The row to open for somebody who came from Simple's line about it. */
  const [openAt, setOpenAt] = createSignal<AdvancedGroup | null>(null)
  let input!: HTMLInputElement
  let shown!: HTMLParagraphElement

  const year = () => settings().year ?? thisYear()
  const answer = createMemo(() => payAnswer(settings(), year()))
  const answerInFlow = createFlowMarks()
  const month = () => answer().month
  const fromGross = () => settings().from === 'gross'
  const main = () => {
    const m = month()
    return m ? (fromGross() ? m.net : m.gross) : 0
  }
  const advanced = () => settings().mode === 'advanced'
  const forYear = () => advanced() && settings().per === 'year'
  /** How many months the amounts on screen are for. */
  const times = () => (forYear() ? monthsPaid(settings()) : 1)
  const answerKind = () => {
    if (fromGross()) return forYear() ? 'netYear' : 'netMonth'
    return forYear() ? 'grossYear' : 'grossMonth'
  }
  const answerName = () => GROSS_NET[answerKind()]
  const totals = createMemo(() => yearTotals(settings(), answer()))
  const counted = createMemo(() => (advanced() ? null : countedFromAdvanced(settings(), year())))

  // A finished amount is judged by the line under the field, and read out once. While someone
  // types, "3" on the way to 3,500 is not a pay under the minimum.
  const [typing, setTyping] = createSignal(false)
  /** What was read out last, with the figures it was read with. */
  const [said, setSaid] = createSignal<() => string>(() => '')
  const tooMuch = () => (settings().amount ?? 0) > MAX_AMOUNT
  const note = createMemo<string>(
    (last) => (typing() && !tooMuch() ? last : amountNote(settings(), answer())),
    ''
  )
  let settling: ReturnType<typeof setTimeout> | undefined
  const settle = () => {
    clearTimeout(settling)
    setTyping(false)
    const kind = answerKind()
    const amount = main() * times()
    const asked = settings()
    const told = answer()
    setSaid(() => () => {
      const answered = GROSS_NET.said({ name: GROSS_NET[kind], amount: euro(amount) })
      return `${answered} ${amountNote(asked, told)}`.trim()
    })
  }
  onCleanup(() => {
    clearTimeout(settling)
  })

  const change = (part: Partial<PaySettings>) => setSettings((was) => ({ ...was, ...part }))
  /** A pick, unlike a key, is finished at once. */
  const pick = (part: Partial<PaySettings>, coins = true) => {
    change(part)
    settle()
    if (coins) setFall((n) => n + 1)
  }
  /** A key in any amount: judged and read out once it is finished. */
  const type = (part: Partial<PaySettings>) => {
    setTyping(true)
    change(part)
    clearTimeout(settling)
    settling = setTimeout(settle, SETTLE_MS)
  }
  const setMode = (mode: PaySettings['mode'], group: AdvancedGroup | null = null) => {
    setOpenAt(group)
    change({ mode })
  }

  createEffect(() => {
    saveSettings(owner, settings())
  })

  // The sheets are drawn at the end of the document, so leaving the page has to shut them.
  createEffect(() => {
    if (!active()) setSheet(null)
  })
  onMount(() => {
    signalPageReady('grossNet')
  })

  // The field owns its text while it is typed in; it is written only when it is left.
  const fill = () => {
    input.value = shownAmount(settings().amount)
  }
  let finished = settings().amount

  // Another profile opens with its own pay, never with the last one's.
  createEffect(
    on(
      () => [state.profileVersion, active()],
      () => {
        const now = deviceOwner()
        if (now === owner) return
        owner = now
        setOpenAt(null)
        clearTimeout(settling)
        setTyping(false)
        setSaid(() => () => '')
        setSettings(readSettings(now))
        finished = settings().amount
        fill()
      },
      { defer: true }
    )
  )

  const turnRound = () => {
    const m = month()
    pick(
      {
        from: fromGross() ? 'net' : 'gross',
        amount: m ? (fromGross() ? m.net : m.gross) : settings().amount,
      },
      false
    )
    finished = settings().amount
    fill()
  }

  /** A pay that arrived, taken as the net to find the gross for. */
  const startFrom = (amount: Cents, withKey: boolean) => {
    pick({ from: 'net', amount })
    finished = amount
    fill()
    if (withKey) input.focus()
  }
  /** What arrives in a month, both jobs together, and how the page calls it. */
  const monthNet = () => {
    const m = month()
    return m && m.net + (totals().second?.net ?? 0)
  }
  const netName = (): NetName => {
    if (totals().second) return forYear() ? 'bothMonthly' : 'both'
    return forYear() ? 'oneMonthly' : 'one'
  }

  const older = () => olderYearNote(year(), answer().rules.year, answer().townYear)

  return (
    <div class={styles.page} data-test-id="gross-net-page">
      <header class={styles.header} data-test-id="gross-net-header">
        <PageTitle data-tour="calc-grossnet">{PAGES.grossNet}</PageTitle>
        <div class={styles.when}>
          <InfoTip text={PAY_TIPS.year} leading testId="gross-net-year-tip" />
          <span>
            {GROSS_NET.country}
            <span class={styles.paidIn}>{GROSS_NET.paidIn}</span>
          </span>
          <span class={styles.year}>
            <select
              aria-label={GROSS_NET.yearLabel}
              value={year()}
              data-test-id="gross-net-year"
              onChange={(e) => {
                pick({ year: Number(e.currentTarget.value) })
              }}
            >
              {yearChoices(thisYear()).map((choice) => (
                <option value={choice} selected={choice === year()}>
                  {choice}
                </option>
              ))}
            </select>
            <svg viewBox="0 0 24 24" class={styles.icon} aria-hidden="true">
              <path d="M5 9l7 7 7-7" />
            </svg>
          </span>
        </div>
        <div class={styles.actions}>
          <GlobalHeaderActions page="grossNet" />
        </div>
      </header>

      <Show when={older()}>
        <p class={styles.older} data-test-id="gross-net-older">
          {older()}
        </p>
      </Show>

      <div
        class={styles.tabs}
        role="tablist"
        aria-label={GROSS_NET.modes}
        onKeyDown={(e) => {
          const to = stepTo(e.key, advanced() ? 1 : 0, 2)
          if (to === null) return
          e.preventDefault()
          setMode(MODES[to]!)
          ;(e.currentTarget.children[to] as HTMLElement).focus()
        }}
      >
        {MODES.map((mode) => (
          <button
            type="button"
            role="tab"
            id={`gross-net-tab-${mode}`}
            aria-selected={settings().mode === mode}
            aria-controls="gross-net-panel"
            tabIndex={settings().mode === mode ? 0 : -1}
            data-test-id={`gross-net-tab-${mode}`}
            onClick={() => {
              if (settings().mode !== mode) setMode(mode)
            }}
          >
            {GROSS_NET[mode]}
          </button>
        ))}
      </div>

      <div
        id="gross-net-panel"
        class={styles.columns}
        role="tabpanel"
        aria-labelledby={`gross-net-tab-${settings().mode}`}
      >
        <form
          autocomplete="off"
          novalidate
          onSubmit={(e) => {
            e.preventDefault()
            input.blur()
          }}
        >
          <div class={styles.amountHead}>
            <label for="gross-net-amount">
              {fromGross() ? GROSS_NET.grossMonth : GROSS_NET.netMonth}
            </label>
            <button
              type="button"
              class={styles.turn}
              data-test-id="gross-net-turn"
              onClick={turnRound}
            >
              <svg viewBox="0 0 24 24" class={styles.icon} aria-hidden="true">
                <path d="M8 20V5M4 9l4-4 4 4M16 4v15M12 15l4 4 4-4" />
              </svg>
              {fromGross() ? GROSS_NET.fromNet : GROSS_NET.fromGross}
            </button>
          </div>
          <div class={styles.money}>
            <span aria-hidden="true">€</span>
            <input
              ref={input}
              id="gross-net-amount"
              inputmode="decimal"
              enterkeyhint="done"
              placeholder="0"
              maxLength={14}
              data-allow-large-font=""
              value={shownAmount(finished)}
              aria-describedby="gross-net-note"
              aria-invalid={tooMuch() ? 'true' : undefined}
              data-test-id="gross-net-amount"
              onInput={(e) => {
                type({ amount: parseAmount(e.currentTarget.value) })
              }}
              onBlur={() => {
                fill()
                if (settings().amount === finished) {
                  setTyping(false)
                  return
                }
                finished = settings().amount
                settle()
                setFall((n) => n + 1)
              }}
            />
          </div>
          <p
            id="gross-net-note"
            class={styles.note}
            classList={{ [styles.bad!]: tooMuch() }}
            data-test-id="gross-net-note"
          >
            {note()}
          </p>

          <button
            type="button"
            class={`${styles.row} ${styles.townRow}`}
            data-test-id="gross-net-town"
            onClick={() => setSheet('towns')}
          >
            <span>{GROSS_NET.town}</span>
            <span class={styles.value}>
              <b data-test-id="gross-net-town-name">{townName(answer().town)}</b>
              <span class={styles.soft}>{ratePair(townRates(answer().town, year()).rates)}</span>
              <Chevron />
            </span>
          </button>

          <div class={styles.row}>
            <span id="gross-net-children-name">{GROSS_NET.children}</span>
            <Show
              when={settings().kind === 'salary'}
              fallback={<span class={styles.aside}>{GROSS_NET.notCounted}</span>}
            >
              <Stepper
                labelledBy="gross-net-children-name"
                value={settings().children}
                max={MAX_CHILDREN}
                less={GROSS_NET.fewerChildren}
                more={GROSS_NET.moreChildren}
                testId="gross-net-children"
                onPick={(children) => {
                  pick({ children }, false)
                }}
              />
            </Show>
          </div>
          <Show when={counted()}>
            {(what) => (
              <button
                type="button"
                class={`${styles.row} ${styles.townRow}`}
                data-test-id="gross-net-counted"
                onClick={() => {
                  setMode('advanced', what().group)
                }}
              >
                <span>{GROSS_NET.fromAdvanced}</span>
                <span class={styles.value}>
                  <b>{what().text}</b>
                  <Chevron />
                </span>
              </button>
            )}
          </Show>
          <Show when={advanced()}>
            <AdvancedRows
              settings={settings()}
              answer={answer()}
              openAt={openAt()}
              onPick={(part) => {
                pick(part, false)
              }}
              onType={type}
              onDone={settle}
            />
          </Show>
        </form>

        <section class={styles.result} aria-label={GROSS_NET.answer}>
          <div ref={answerInFlow} class={styles.answer}>
            <h2>{answerName()}</h2>
            <p
              ref={shown}
              class={styles.big}
              classList={{ [styles.kept!]: fromGross() }}
              data-test-id="gross-net-answer"
            >
              <Figure text={euro(main() * times())} />
            </p>
            <Show
              when={advanced()}
              fallback={
                <p class={styles.aside} data-test-id="gross-net-year-total">
                  {GROSS_NET.aYear({ amount: euro(main() * totals().months) })}
                </p>
              }
            >
              <Pick
                label={GROSS_NET.shownFor}
                choices={[
                  ['month', GROSS_NET.month],
                  ['year', GROSS_NET.year],
                ]}
                value={settings().per}
                testId="gross-net-per"
                onPick={(per) => {
                  pick({ per }, false)
                }}
              />
            </Show>
          </div>
          <p class={styles.aloud} role="status" data-test-id="gross-net-said">
            {said()()}
          </p>

          <PaySlip answer={answer()} times={times()} fall={fall()} />

          <div class={styles.row}>
            <span class={styles.what}>
              <span class={styles.name}>
                {GROSS_NET.cost}
                <Show when={costTip(answer())}>
                  {(tip) => <InfoTip text={tip()} overhang class={styles.tip} />}
                </Show>
              </span>
            </span>
            <b data-test-id="gross-net-cost">{euro((month()?.cost ?? 0) * times())}</b>
          </div>
          <Show when={advanced()}>
            <YearRows totals={totals()} times={times()} />
          </Show>
          <InApp
            owner={whose()}
            today={today()}
            net={monthNet()}
            netName={netName()}
            salaried={settings().kind === 'salary'}
            onStart={startFrom}
          />

          <p class={styles.foot}>
            {GROSS_NET.foot({ town: townName(answer().town), year: answer().townYear })}{' '}
            <button
              type="button"
              data-test-id="gross-net-sources-open"
              onClick={() => setSheet('sources')}
            >
              {GROSS_NET.sources}
            </button>
          </p>
        </section>

        <Show when={advanced()}>
          <AnswerBar of={shown} name={answerName()} amount={euro(main() * times())} />
        </Show>
      </div>

      <Show when={sheet() === 'towns'}>
        <TownPicker
          year={year()}
          town={answer().town.code}
          onClose={() => setSheet(null)}
          onPick={(town) => {
            setSheet(null)
            pick({ town })
          }}
        />
      </Show>
      <Show when={sheet() === 'sources'}>
        <SourcesSheet answer={answer()} advanced={advanced()} onClose={() => setSheet(null)} />
      </Show>
    </div>
  )
}
