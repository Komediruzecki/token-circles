/**
 * connectivity — can Token Circles reach its server right now? One answer, for every screen.
 *
 * Two things feed it:
 *
 *   the browser    `navigator.onLine` and its `online` / `offline` events. Offline is reliable.
 *                  Online only means a network is up: wifi with no internet behind it says online.
 *   the requests   a request to Token Circles that got no answer at all (apiFetch, and anything
 *                  else that calls `noteNoAnswer`) while the browser says online. That alone is no
 *                  verdict, since one dropped request is common; it starts a probe, and the state
 *                  turns `unreachable` only when the probe gets no answer either. Any answer, an
 *                  error status included, turns it back (`noteAnswer`).
 *
 * `whenReachable()` resolves once the origin answers again: the 'online' event, a page shown again
 * and a probe every few seconds (doubling to 30 s) each check. One loop serves every caller: the
 * crash screen's retry, a reload held back until the connection is back, the update overlay and
 * the notice that says "back online".
 *
 * It says nothing about the data. A page that failed to load while offline reloads by itself
 * because the 'online' event bumps every data version (dataRevalidation.ts), not from here.
 */
import { probeOrigin } from '@pwa-kit'
import { createSignal } from 'solid-js'

export type Connection = 'online' | 'offline' | 'unreachable'

/** The first wait between probes while the origin does not answer; it doubles up to the next. */
export const FIRST_RETRY_MS = 2_000
export const MAX_RETRY_MS = 30_000

function browserSaysOnline(): boolean {
  try {
    return window.navigator.onLine
  } catch {
    return true
  }
}

let readOnline: () => boolean = browserSaysOnline
/** HEAD on the origin, past every cache: any status means it answered. */
let probe: () => Promise<boolean> = async () => probeOrigin('/')

/** The probe, never rejecting: a probe that throws got no answer. */
async function asked(): Promise<boolean> {
  try {
    return await probe()
  } catch {
    return false
  }
}

const [browserOnline, setBrowserOnline] = createSignal(browserSaysOnline())
const [answering, setAnswering] = createSignal(true)

/**
 * Set while the Worker answers the sign-in check with an error of its own (a 500, a 503): the
 * connection works, Token Circles does not. App's start-up sets and clears it.
 */
const [serverTrouble, setServerTrouble] = createSignal(false)

/** Whether the Worker is failing the questions it is asked (see above). Reactive. */
export function serverIsFailing(): boolean {
  return serverTrouble()
}

/** The Worker failed the sign-in check (true), or answered it again (false). */
export function noteServerTrouble(failing: boolean): void {
  setServerTrouble(failing)
}

/** What the app can reach now. Reactive. */
export function connection(): Connection {
  if (!browserOnline()) return 'offline'
  return answering() ? 'online' : 'unreachable'
}

let waiter: Promise<void> | null = null
/** Stops the loop behind `waiter` without resolving it (tests only). */
let stopLoop: (() => void) | null = null

/**
 * Resolves once the origin answers. Shared: every caller waits on the same loop, and a new loop
 * starts only after the last one resolved.
 */
export function whenReachable(): Promise<void> {
  if (waiter !== null) return waiter
  waiter = new Promise<void>((resolve) => {
    let delay = FIRST_RETRY_MS
    let timer: ReturnType<typeof setTimeout> | undefined
    let checking = false
    let again = false
    const stop = () => {
      clearTimeout(timer)
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
      waiter = null
      stopLoop = null
    }
    const finish = () => {
      stop()
      setBrowserOnline(true)
      setAnswering(true)
      resolve()
    }
    const check = async (): Promise<void> => {
      if (checking) {
        // The probe on its way started before this news; ask again as soon as it fails.
        again = true
        return
      }
      checking = true
      clearTimeout(timer)
      const answered = readOnline() && (await asked())
      checking = false
      if (answered) {
        finish()
        return
      }
      if (again) {
        again = false
        void check()
        return
      }
      timer = setTimeout(() => {
        void check()
      }, delay)
      delay = Math.min(delay * 2, MAX_RETRY_MS)
    }
    const onOnline = () => {
      delay = FIRST_RETRY_MS
      void check()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check()
    }
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    stopLoop = stop
    void check()
  })
  return waiter
}

/**
 * Whether the origin answers right now: false at once when the browser says offline, else one
 * bounded probe. Keeps the shared state in step with what it found.
 */
export async function reachableNow(): Promise<boolean> {
  if (!readOnline()) {
    setBrowserOnline(false)
    return false
  }
  setBrowserOnline(true)
  const answered = await asked()
  if (answered) {
    setAnswering(true)
  } else {
    setAnswering(false)
    void whenReachable()
  }
  return answered
}

let confirming = false

/**
 * A request to Token Circles got no answer at all. Offline already says why; online, a probe
 * decides between a dropped request and a server that cannot be reached.
 */
export function noteNoAnswer(): void {
  if (!readOnline()) {
    setBrowserOnline(false)
    return
  }
  if (confirming || !answering()) return
  confirming = true
  void reachableNow().finally(() => {
    confirming = false
  })
}

/** A request to Token Circles got an answer, whatever its status. */
export function noteAnswer(): void {
  setBrowserOnline(true)
  setAnswering(true)
}

let teardown: (() => void) | null = null

/** Follow the browser's online and offline events. Call once, before the app renders. */
export function installConnectivity(): void {
  if (teardown !== null) return
  setBrowserOnline(readOnline())
  const onOnline = () => {
    setBrowserOnline(true)
    // Online only means a network is up. The probe says whether anything answers.
    void reachableNow()
  }
  const onOffline = () => {
    setBrowserOnline(false)
  }
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  teardown = () => {
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
  }
}

/** Tests only: stand-ins for the browser's flag and the probe. */
export function __setConnectivityForTest(seams: {
  online?: () => boolean
  probe?: () => Promise<boolean>
}): void {
  if (seams.online) readOnline = seams.online
  if (seams.probe) probe = seams.probe
}

/** Tests only: forget every listener, loop and state. */
export function __resetConnectivityForTest(): void {
  teardown?.()
  teardown = null
  stopLoop?.()
  waiter = null
  confirming = false
  readOnline = browserSaysOnline
  probe = async () => probeOrigin('/')
  setBrowserOnline(true)
  setAnswering(true)
  setServerTrouble(false)
}
