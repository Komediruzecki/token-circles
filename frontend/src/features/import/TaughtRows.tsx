/**
 * What an import's review taught, on the card after it (shared/filing/teach.ts): the rows moved
 * from Other and the words and payees remembered, each with Undo; or, when writing them failed
 * while the import stood, what was not remembered, with Try again.
 */
import { createSignal, Show } from 'solid-js'
import { formatList, formatNumber } from '../../../../shared/i18n/format'
import { apiPost } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { WORDS } from '../../core/words.messages'
import pageStyles from '../Import.module.css'
import { IMPORT_AFTER } from './importAfter.messages'
import styles from './ImportNotices.module.css'
import type { Taught, TeachBody } from '../../../../shared/rememberedSchema'

/** The entries as one line names them: “konoba”, Konoba Rent and 2 more. */
export function taughtNames(entries: readonly { match: string; text: string }[]): string {
  const names = entries.map(({ match, text }) =>
    match === 'word' ? IMPORT_AFTER.word({ word: text }) : text
  )
  return names.length <= 2
    ? formatList(names)
    : IMPORT_AFTER.andMore(names.length - 2, {
        names: names.slice(0, 2).join(', '),
        n: formatNumber(names.length - 2),
      })
}

/** The categories the rows moved from. */
const fromText = (names: readonly string[]) =>
  names.length > 0 ? formatList(names) : IMPORT_AFTER.other

/** "“konoba” wasn’t remembered", for a teach whose write failed. */
export function notRemembered(body: TeachBody): string {
  const named =
    body.entries.length > 0
      ? body.entries
      : body.moves.map(({ word }) => ({ match: 'word', text: word }))
  return IMPORT_AFTER.notRemembered(named.length, { names: taughtNames(named) })
}

export function TaughtRows(props: { taught: Taught | null; failed: TeachBody | null }) {
  const [taught, setTaught] = createSignal<Taught | null>(props.taught)
  const [failed, setFailed] = createSignal<TeachBody | null>(props.failed)
  const [movedBack, setMovedBack] = createSignal(false)
  const [forgot, setForgot] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  // Kept as what says it, so it is worded where it is drawn.
  const [problem, setProblem] = createSignal<(() => string) | null>(null)

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setProblem(null)
    try {
      await work()
    } catch (error) {
      setProblem(() => () => plainMessage(error, IMPORT_AFTER.teachUnreached))
    } finally {
      setBusy(false)
    }
  }
  const undoMoved = () =>
    run(async () => {
      await apiPost('/api/remembered/teach/undo', { moved: taught()!.moved })
      setMovedBack(true)
    })
  const undoEntries = () =>
    run(async () => {
      await apiPost('/api/remembered/teach/undo', { entries: taught()!.entries })
      setForgot(true)
    })
  const tryAgain = () =>
    run(async () => {
      const answer = await apiPost<{ taught: Taught }>('/api/remembered/teach', failed())
      setTaught(answer.taught)
      setFailed(null)
    })

  const moved = () => taught()?.moved ?? null
  const entries = () => taught()?.entries ?? []

  return (
    <>
      <Show when={failed()}>
        {(body) => (
          <div class={styles.afterRow} data-test-id="import-after-teach-failed">
            <div class={styles.text}>
              <h3 class={styles.rowLabel}>{notRemembered(body())}</h3>
            </div>
            <button
              type="button"
              class={`${pageStyles.btn} ${pageStyles.btnSecondary} ${styles.action} ${styles.fingertip}`}
              disabled={busy()}
              data-test-id="import-after-teach-again"
              onClick={() => void tryAgain()}
            >
              {WORDS.tryAgain}
            </button>
          </div>
        )}
      </Show>
      <Show when={moved()}>
        {(rows) => (
          <div class={styles.afterRow} data-test-id="import-after-moved">
            <div class={styles.text}>
              <h3 class={styles.rowLabel} role="status">
                {(movedBack() ? IMPORT_AFTER.movedBack : IMPORT_AFTER.moved)(rows().rows.length, {
                  n: formatNumber(rows().rows.length),
                  names: fromText(rows().from),
                })}
              </h3>
            </div>
            <Show when={!movedBack()}>
              <button
                type="button"
                class={`${pageStyles.btn} ${pageStyles.btnSecondary} ${styles.action} ${styles.fingertip}`}
                disabled={busy()}
                aria-label={IMPORT_AFTER.undoMoving(rows().rows.length, {
                  n: formatNumber(rows().rows.length),
                })}
                data-test-id="import-after-moved-undo"
                onClick={() => void undoMoved()}
              >
                {IMPORT_AFTER.undo}
              </button>
            </Show>
          </div>
        )}
      </Show>
      <Show when={entries().length > 0}>
        <div class={styles.afterRow} data-test-id="import-after-remembered">
          <div class={styles.text}>
            <h3 class={styles.rowLabel} role="status">
              {(forgot() ? IMPORT_AFTER.forgot : IMPORT_AFTER.remembered)({
                names: taughtNames(entries()),
              })}
            </h3>
          </div>
          <Show when={!forgot()}>
            <button
              type="button"
              class={`${pageStyles.btn} ${pageStyles.btnSecondary} ${styles.action} ${styles.fingertip}`}
              disabled={busy()}
              aria-label={IMPORT_AFTER.undoRemembering({ names: taughtNames(entries()) })}
              data-test-id="import-after-remembered-undo"
              onClick={() => void undoEntries()}
            >
              {IMPORT_AFTER.undo}
            </button>
          </Show>
        </div>
      </Show>
      <Show when={problem()}>
        {(text) => (
          <p class={styles.sub} role="alert" data-test-id="import-after-teach-problem">
            {text()()}
          </p>
        )}
      </Show>
    </>
  )
}
