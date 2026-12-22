/**
 * WebAuthn glue: the base64url <-> ArrayBuffer conversions between the worker's JSON options
 * and the browser's credential API, plus the three ceremonies as single calls: adding a passkey,
 * signing in with one, and proving with one who is signed in (core/reauth.ts).
 *
 * Conversions are hand-rolled rather than PublicKeyCredential.parseCreationOptionsFromJSON
 * because that static only reached Safari recently, and this must not break sign-in there.
 */
import { REAUTH_WORDS } from '../../../shared/reauth'
import { isCancelled } from './apiError'
import { apiFetch } from './apiFetch'
import { passkeysSupported } from './passkeyNudge'
import { beforeSignIn, rememberSession, sessionNamedBy } from './pendingSignOut'

// The checks the first screen makes, in a module of their own (passkeyNudge.ts) so the ceremonies
// below stay out of the entry chunk. Re-exported for the screens that import them from here.
export { consumePasskeyNudge, markPasskeyNudgeAfterLogin, passkeysSupported } from './passkeyNudge'

export function bufToB64url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function b64urlToBuf(s: string): ArrayBuffer {
  const b64 = s
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(s.length / 4) * 4, '=')
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer
}

interface ServerOptions {
  challenge: string
  user?: { id: string; name?: string; displayName?: string }
  excludeCredentials?: { id: string; type?: string; transports?: string[] }[]
  allowCredentials?: { id: string; type?: string; transports?: string[] }[]
  [key: string]: unknown
}

async function postJson(
  url: string,
  body?: unknown
): Promise<{ ok: boolean; data: unknown; cancelled?: boolean }> {
  // A network-layer failure (offline, DNS, a blocked CORS preflight) rejects rather than
  // returning a Response. Every caller reads `ok`, and the login screen's conditional-mediation
  // autofill runs as a floating `.then()` with nothing to catch a rejection — so letting one
  // escape here crashed the whole app behind a login screen that still worked. Report it as a
  // failed call instead.
  let res: Response
  try {
    res = await apiFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    })
  } catch (error) {
    return {
      ok: false,
      data: { error: 'Could not reach the server' },
      cancelled: isCancelled(error),
    }
  }
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as unknown }
}

const errorOf = (data: unknown, fallback: string) => (data as { error?: string })?.error || fallback

/**
 * A request this code called off itself (the explicit button aborts the pending autofill one).
 * Genuinely nothing to report — no human ever saw a prompt.
 */
function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
}

/**
 * The platform reports "you cancelled", "no credential matches this site" and "the prompt timed
 * out" as one indistinguishable `NotAllowedError` — deliberately, so a site cannot probe which
 * passkeys you hold. We cannot tell them apart, so we must not guess "cancelled" and stay silent:
 * someone whose only passkey belongs to another domain then pressed the button and saw nothing
 * happen. Name the cause they can act on, and stay true for the ones they already know about.
 */
function isNotAllowed(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'NotAllowedError'
}

const NO_PASSKEY_MESSAGE =
  'No passkey was used. If yours is saved for a different site or device, it cannot be used here — try another way to sign in.'

/** The options of a ceremony whose answer broke on the way. */
const NO_OPTIONS_MESSAGE = "Token Circles didn't finish answering. Try again."

export type WebauthnResult =
  | { ok: true }
  | {
      ok: false
      error: string
      /** Called off, by this code or by the person: nothing to say. */
      aborted?: boolean
      /** The prompt closed with no passkey used (isNotAllowed). */
      notUsed?: boolean
    }

/** Whether the browser can surface passkeys in the username field's autofill (conditional UI). */
export async function conditionalMediationAvailable(): Promise<boolean> {
  if (!passkeysSupported()) return false
  const pkc = window.PublicKeyCredential as unknown as {
    isConditionalMediationAvailable?: () => Promise<boolean>
  }
  try {
    return (await pkc.isConditionalMediationAvailable?.()) ?? false
  } catch {
    return false
  }
}

export async function registerPasskey(name?: string): Promise<WebauthnResult> {
  const { ok, data, cancelled } = await postJson('/api/auth/passkeys/register/options')
  if (!ok) {
    return {
      ok: false,
      error: errorOf(data, 'Could not start passkey setup'),
      aborted: cancelled,
    }
  }
  const options = data as ServerOptions
  // Options whose answer broke on the way hold no challenge: nothing was made yet, so try again.
  if (typeof options.challenge !== 'string') return { ok: false, error: NO_OPTIONS_MESSAGE }
  const publicKey = {
    ...options,
    challenge: b64urlToBuf(options.challenge),
    user: options.user ? { ...options.user, id: b64urlToBuf(options.user.id) } : undefined,
    excludeCredentials: options.excludeCredentials?.map((c) => ({
      ...c,
      type: 'public-key',
      id: b64urlToBuf(c.id),
    })),
  } as unknown as PublicKeyCredentialCreationOptions

  let credential: PublicKeyCredential
  try {
    const created = await window.navigator.credentials.create({ publicKey })
    if (!created) return { ok: false, error: 'The browser returned no passkey' }
    credential = created as PublicKeyCredential
  } catch (err) {
    // Browsers blur cancel/no-credential/config-mismatch into NotAllowedError on purpose;
    // the raw error in the console is the only diagnostic a misconfigured deployment gets.
    console.warn('[webauthn] create failed:', err)
    // Registration has no "belongs to another site" case — it is making a NEW credential — so
    // here NotAllowedError really is the person declining the prompt, and stays quiet.
    if (isAbort(err) || isNotAllowed(err)) {
      return { ok: false, error: 'Passkey setup was cancelled', aborted: true }
    }
    return { ok: false, error: 'This device could not create a passkey' }
  }

  const response = credential.response as AuthenticatorAttestationResponse
  const rawId = bufToB64url(credential.rawId)
  const verify = await postJson('/api/auth/passkeys/register/verify', {
    name,
    response: {
      id: rawId,
      rawId,
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: bufToB64url(response.clientDataJSON),
        attestationObject: bufToB64url(response.attestationObject),
        transports: typeof response.getTransports === 'function' ? response.getTransports() : [],
      },
    },
  })
  if (!verify.ok)
    return {
      ok: false,
      error: errorOf(verify.data, 'That passkey could not be verified'),
      aborted: verify.cancelled,
    }
  return { ok: true }
}

interface AssertionOptions {
  /** Run as a background autofill request (the username field's passkey suggestions). */
  conditional?: boolean
  signal?: AbortSignal
}

/** Ask the browser for a passkey's answer to `data`, as JSON the Worker reads. */
async function passkeyAnswer(
  data: unknown,
  opts?: AssertionOptions
): Promise<{ ok: true; response: unknown } | Extract<WebauthnResult, { ok: false }>> {
  const options = data as ServerOptions
  // Options whose answer broke on the way hold no challenge: nothing was made yet, so try again.
  if (typeof options.challenge !== 'string') return { ok: false, error: NO_OPTIONS_MESSAGE }
  const publicKey = {
    ...options,
    challenge: b64urlToBuf(options.challenge),
    allowCredentials: options.allowCredentials?.length
      ? options.allowCredentials.map((c) => ({ ...c, type: 'public-key', id: b64urlToBuf(c.id) }))
      : undefined,
  } as unknown as PublicKeyCredentialRequestOptions

  let credential: PublicKeyCredential
  try {
    const got = await window.navigator.credentials.get({
      publicKey,
      ...(opts?.conditional ? { mediation: 'conditional' as CredentialMediationRequirement } : {}),
      ...(opts?.signal ? { signal: opts.signal } : {}),
    })
    if (!got) return { ok: false, error: 'The browser returned no passkey' }
    credential = got as PublicKeyCredential
  } catch (err) {
    // See registerPasskey: the console line is the only diagnostic NotAllowedError leaves.
    if (!opts?.conditional || !isAbort(err)) console.warn('[webauthn] get failed:', err)
    if (isAbort(err)) return { ok: false, error: 'The passkey prompt was closed', aborted: true }
    if (isNotAllowed(err)) {
      // The background autofill request stays silent — nobody asked for it, and painting the
      // form on page load would be wrong. An explicit press always gets an answer.
      return opts?.conditional
        ? { ok: false, error: NO_PASSKEY_MESSAGE, aborted: true }
        : { ok: false, error: NO_PASSKEY_MESSAGE, notUsed: true }
    }
    return { ok: false, error: 'This device could not use a passkey' }
  }

  const response = credential.response as AuthenticatorAssertionResponse
  const rawId = bufToB64url(credential.rawId)
  return {
    ok: true,
    response: {
      id: rawId,
      rawId,
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: bufToB64url(response.clientDataJSON),
        authenticatorData: bufToB64url(response.authenticatorData),
        signature: bufToB64url(response.signature),
        userHandle: response.userHandle ? bufToB64url(response.userHandle) : null,
      },
    },
  }
}

export async function signInWithPasskey(opts?: AssertionOptions): Promise<WebauthnResult> {
  // As any sign-in: a cookie logout on its way stops (core/pendingSignOut.ts).
  beforeSignIn()
  const { ok, data } = await postJson('/api/auth/passkeys/login/options')
  if (!ok) return { ok: false, error: errorOf(data, 'Could not start passkey sign-in') }
  const answer = await passkeyAnswer(data, opts)
  if (!answer.ok) return answer
  const verify = await postJson('/api/auth/passkeys/login/verify', { response: answer.response })
  if (!verify.ok)
    return { ok: false, error: errorOf(verify.data, 'That passkey could not be verified') }
  // The new session's id and key: a sign-out can end it by its key later (core/pendingSignOut.ts).
  rememberSession(sessionNamedBy(verify.data))
  return { ok: true }
}

/** Prove with a passkey who is signed in (components/ReauthDialog.tsx). */
export async function provePasskey(signal: AbortSignal): Promise<WebauthnResult> {
  const { ok, data } = await postJson('/api/auth/reauth/options')
  if (signal.aborted) return { ok: false, error: '', aborted: true }
  if (!ok) return { ok: false, error: errorOf(data, "Couldn't ask for your passkey. Try again.") }
  const answer = await passkeyAnswer(data, { signal })
  if (!answer.ok) return answer
  const proof = await postJson('/api/auth/reauth', {
    method: 'passkey',
    response: answer.response,
  })
  return proof.ok ? { ok: true } : { ok: false, error: errorOf(proof.data, REAUTH_WORDS.passkey) }
}
