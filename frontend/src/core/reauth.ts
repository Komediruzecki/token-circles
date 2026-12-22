/**
 * "Is it you?": the question the Worker has before it changes how an account is reached, and
 * where every request that meets it waits.
 *
 * A change to the account (its address, its passkeys, two-step, an API token, signing out
 * everywhere, deleting it) needs a proof of who it is that is at most ten minutes old
 * (worker/src/reauth.ts). Without one the Worker answers 403 REAUTH_REQUIRED, and apiFetch, which
 * every request goes through, asks here. The dialog (components/ReauthDialog.tsx, drawn by App)
 * takes the proof; the request then goes out once more, as it was. So no screen asks for itself,
 * and none can forget to.
 *
 * Local-first has no session, so nothing there ever gets this answer.
 */
import { createRoot, createSignal } from 'solid-js'
import { reauthMethods } from '../../../shared/reauth'
import { ApiError } from './apiError'
import { passkeysSupported } from './passkeyNudge'
import type { ReauthFacts, ReauthMethod } from '../../../shared/reauth'

/** The question on screen: what the account can answer with, and where the answer goes. */
export interface ReauthQuestion {
  /** The account's address: its name to a password manager, and where a code goes. */
  email: string
  /** The first one is offered first. Never empty. */
  methods: ReauthMethod[]
  /** Two-step is on: a password, or a code by email, needs the authenticator's code beside it. */
  twoStep: boolean
  /** Answer it: proved, or cancelled. Only the first answer counts. */
  settle: (proved: boolean) => void
}

/**
 * What came of asking. `unavailable`: there was nothing to ask with (the account could not be read,
 * the dialog could not load, this browser has none of the account's ways), so the caller gets the
 * Worker's own answer, which says to sign in again.
 */
export type Proof = 'proved' | 'cancelled' | 'unavailable'

const [reauthQuestion, setReauthQuestion] = createRoot(() =>
  createSignal<ReauthQuestion | null>(null)
)
export { reauthQuestion }

let asking: Promise<Proof> | null = null

/** Ask, or wait for the answer to the question already on screen: one proof is enough for both. */
export function askWhoItIs(readAccount: () => Promise<Response>): Promise<Proof> {
  asking ??= ask(readAccount).finally(() => {
    asking = null
  })
  return asking
}

/**
 * What the account can answer with, or null when it cannot be read. A read that met a failure of
 * the moment is tried once more: without it the person would be told to sign in again.
 */
async function factsFrom(readAccount: () => Promise<Response>): Promise<ReauthFacts | null> {
  for (let tries = 0; tries < 2; tries++) {
    const response = await readAccount().catch(() => null)
    if (response?.ok) return (await response.json()) as ReauthFacts
    if (response !== null && response.status < 500) return null
  }
  return null
}

async function ask(readAccount: () => Promise<Response>): Promise<Proof> {
  // What had the focus: the button that sent the request, disabled by now on some screens.
  const opener = document.activeElement
  let facts: ReauthFacts | null
  try {
    // The dialog's code comes first: a question App could not draw would never be answered.
    ;[facts] = await Promise.all([factsFrom(readAccount), import('../components/ReauthDialog')])
  } catch {
    return 'unavailable'
  }
  if (facts === null) return 'unavailable'
  const methods = reauthMethods(facts).filter((m) => m !== 'passkey' || passkeysSupported())
  if (methods.length === 0) return 'unavailable'
  return new Promise<Proof>((resolve) => {
    const question: ReauthQuestion = {
      email: facts.email ?? '',
      methods,
      twoStep: !!facts.has_two_factor,
      settle: (proved) => {
        if (reauthQuestion() !== question) return
        setReauthQuestion(null)
        resolve(proved ? 'proved' : 'cancelled')
        if (!proved) focusAgain(opener)
      },
    }
    setReauthQuestion(question)
  })
}

/**
 * After Cancel, back to what the person pressed, once its screen has enabled it again: unless the
 * focus is somewhere by then (the dialog gave it back itself, or the person moved on).
 */
function focusAgain(opener: Element | null): void {
  setTimeout(() => {
    const active = document.activeElement
    if (active !== null && active !== document.body) return
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
  })
}

/**
 * What a request rejects with when the person cancelled the question: nothing went out and nothing
 * changed, so its screen says nothing and keeps what they typed (isCancelled, core/apiError.ts).
 */
export function cancelledByPerson(): ApiError {
  const error = new ApiError(403, 'Nothing changed.')
  error.cancelled = true
  error.__handled = true
  return error
}
