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
import { activeProfileId } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { signalPageReady } from '../../core/pageTransition'
import { usePageActive } from '../../core/pageVisibility'
import { usePagePalette } from '../../core/palette'
import styles from './GrossNet.module.css'
import { useLocalYear } from './localYear'
import {
  amountNote,
  euro,
  MAX_AMOUNT,
  MAX_CHILDREN,
  olderYearNote,
  parseAmount,
  payAnswer,
  readSettings,
  saveSettings,
  shownAmount,
  yearChoices,
} from './payForm'
import PaySlip from './PaySlip'
import { costTip, ratePair, townName, YEAR_TIP } from './payWords'
import SourcesSheet from './SourcesSheet'
import TownPicker from './TownPicker'
import type { PaySettings } from './payForm'

/** How long after the last key the amount counts as finished: said aloud, and judged. */
const SETTLE_MS = 900

export default function GrossNet() {
  const palette = usePagePalette('grossNet')
  const active = usePageActive('grossNet')
  const thisYear = useLocalYear(active)
  const state = useAppState()
  /** Whose pay is on screen. Saved under this one, also while another profile is being opened. */
  let profile = activeProfileId()
  const [settings, setSettings] = createSignal<PaySettings>(readSettings(profile))
  const [sheet, setSheet] = createSignal<'towns' | 'sources' | null>(null)
  const [fall, setFall] = createSignal(0)
  let input!: HTMLInputElement

  const year = () => settings().year ?? thisYear()
  const answer = createMemo(() => payAnswer(settings(), year()))
  const month = () => answer().month
  const fromGross = () => settings().from === 'gross'
  const main = () => {
    const m = month()
    return m ? (fromGross() ? m.net : m.gross) : 0
  }
  const answerName = () => (fromGross() ? 'Net a month' : 'Gross a month')

  // A finished amount is judged by the line under the field, and read out once. While someone
  // types, "3" on the way to 3,500 is not a pay under the minimum.
  const [typing, setTyping] = createSignal(false)
  const [said, setSaid] = createSignal('')
  const tooMuch = () => (settings().amount ?? 0) > MAX_AMOUNT
  const note = createMemo<string>(
    (last) => (typing() && !tooMuch() ? last : amountNote(settings(), answer())),
    ''
  )
  let settling: ReturnType<typeof setTimeout> | undefined
  const settle = () => {
    clearTimeout(settling)
    setTyping(false)
    setSaid(`${answerName()} ${euro(main())}. ${note()}`.trim())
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

  createEffect(() => {
    saveSettings(profile, settings())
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
        const now = activeProfileId()
        if (now === profile) return
        profile = now
        clearTimeout(settling)
        setTyping(false)
        setSaid('')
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

  const older = () => olderYearNote(year(), answer().rules.year, answer().townYear)

  return (
    <div class={styles.page} data-palette={palette} data-test-id="gross-net-page">
      <header class={styles.header} data-test-id="gross-net-header">
        <PageTitle data-tour="calc-grossnet">Gross to Net</PageTitle>
        <div class={styles.when}>
          <InfoTip text={YEAR_TIP} leading testId="gross-net-year-tip" />
          <span>
            Croatia<span class={styles.paidIn}>, paid in</span>
          </span>
          <span class={styles.year}>
            <select
              aria-label="Year the pay arrives"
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

      <div class={styles.columns}>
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
              {fromGross() ? 'Gross a month (bruto)' : 'Net a month (neto)'}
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
              {fromGross() ? 'From net' : 'From gross'}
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
                setTyping(true)
                change({ amount: parseAmount(e.currentTarget.value) })
                clearTimeout(settling)
                settling = setTimeout(settle, SETTLE_MS)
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
            <span>Town you live in</span>
            <span class={styles.value}>
              <b data-test-id="gross-net-town-name">{townName(answer().town)}</b>
              <span class={styles.soft}>{ratePair(townRates(answer().town, year()).rates)}</span>
              <svg viewBox="0 0 24 24" class={styles.icon} aria-hidden="true">
                <path d="M9 5l7 7-7 7" />
              </svg>
            </span>
          </button>

          <div class={styles.row}>
            <span id="gross-net-children">Children</span>
            <span class={styles.stepper} role="group" aria-labelledby="gross-net-children">
              <button
                type="button"
                aria-label="Fewer children"
                disabled={settings().children === 0}
                data-test-id="gross-net-children-less"
                onClick={() => {
                  pick({ children: settings().children - 1 }, false)
                }}
              >
                <svg viewBox="0 0 24 24" class={styles.icon} aria-hidden="true">
                  <path d="M6 12h12" />
                </svg>
              </button>
              <span class={styles.count} data-test-id="gross-net-children">
                {settings().children}
              </span>
              <button
                type="button"
                aria-label="More children"
                disabled={settings().children === MAX_CHILDREN}
                data-test-id="gross-net-children-more"
                onClick={() => {
                  pick({ children: settings().children + 1 }, false)
                }}
              >
                <svg viewBox="0 0 24 24" class={styles.icon} aria-hidden="true">
                  <path d="M6 12h12M12 6v12" />
                </svg>
              </button>
            </span>
          </div>
        </form>

        <section class={styles.result} aria-label="Answer">
          <div class={styles.answer}>
            <h2>
              {answerName()} ({fromGross() ? 'neto' : 'bruto'})
            </h2>
            <p
              class={styles.big}
              classList={{ [styles.kept!]: fromGross() }}
              data-test-id="gross-net-answer"
            >
              {euro(main())}
            </p>
            <p class={styles.aside} data-test-id="gross-net-year-total">
              {euro(main() * 12)} a year
            </p>
          </div>
          <p class={styles.aloud} role="status" data-test-id="gross-net-said">
            {said()}
          </p>

          <PaySlip answer={answer()} fall={fall()} />

          <div class={styles.row}>
            <span class={styles.what}>
              <span class={styles.name}>
                Costs your employer
                <Show when={costTip(answer())}>
                  {(tip) => <InfoTip text={tip()} overhang class={styles.tip} />}
                </Show>
              </span>
              <small>bruto 2</small>
            </span>
            <b data-test-id="gross-net-cost">{euro(month()?.cost ?? 0)}</b>
          </div>

          <p class={styles.foot}>
            Rates for {townName(answer().town)}, {answer().townYear}. For information, not tax
            advice.{' '}
            <button
              type="button"
              data-test-id="gross-net-sources-open"
              onClick={() => setSheet('sources')}
            >
              Rules and sources
            </button>
          </p>
        </section>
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
        <SourcesSheet answer={answer()} onClose={() => setSheet(null)} />
      </Show>
    </div>
  )
}
