/**
 * "Show me a month" on the Dashboard: the one way back into the example month for someone who is
 * still looking at the example data. It goes for good at its ×, and by itself once there is a
 * profile of one's own.
 */
import { createEffect, createSignal, on, Show } from 'solid-js'
import { LogoMark } from '../../components/Logo'
import { toast } from '../../core/api'
import { getCurrentProfile, getProfiles } from '../../core/appStore'
import { isExampleProfileName } from '../../core/demoMode'
import { firstMonth, openFirstMonth } from '../../core/firstMonth'
import { getStorageMode } from '../../core/storage/storageFactory'
import { FIRST_MONTH as M } from './firstMonth.messages'
import styles from './MonthChip.module.css'

const HIDDEN_KEY = 'first_month_chip_hidden'

function wasHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) !== null
  } catch {
    return false
  }
}

export default function MonthChip() {
  const [hidden, setHidden] = createSignal(wasHidden())
  const [opening, setOpening] = createSignal(false)
  const wanted = () =>
    !hidden() &&
    getStorageMode() === 'serverless' &&
    isExampleProfileName(getCurrentProfile()?.name) &&
    getProfiles().every(({ name }) => isExampleProfileName(name))

  // Left again, the month gives focus back to the button that opens it.
  let button: HTMLButtonElement | undefined
  createEffect(
    on(firstMonth, (now, before) => {
      if (before && !now)
        queueMicrotask(() => {
          button?.focus({ preventScroll: true })
        })
    })
  )

  const open = async () => {
    if (opening()) return
    setOpening(true)
    try {
      await openFirstMonth()
    } catch {
      toast(M.notOpened, 'error')
    } finally {
      setOpening(false)
    }
  }
  const hide = () => {
    setHidden(true)
    try {
      localStorage.setItem(HIDDEN_KEY, '1')
    } catch {
      /* private mode: hidden until the next visit */
    }
  }

  return (
    <Show when={wanted()}>
      <div class={styles.chip} data-test-id="first-month-chip">
        <button
          ref={button}
          type="button"
          class={styles.open}
          aria-busy={opening()}
          onClick={() => void open()}
          data-test-id="first-month-open"
        >
          <LogoMark size={24} />
          {M.again}
        </button>
        <button
          type="button"
          class={`tc-close ${styles.hide}`}
          aria-label={M.hideAgain}
          onClick={hide}
          data-test-id="first-month-hide"
        >
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
            <path
              d="M4 4l8 8M12 4l-8 8"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>
    </Show>
  )
}
