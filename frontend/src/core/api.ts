/**
 * API Client - Type-safe HTTP client for backend API
 */

import { readClearedKinds } from '../../../shared/accessCleared'
import { allowedReceiptType, RECEIPT_DOWNLOAD_TYPE } from '../../../shared/receiptFiles'
import { transactionPageParams } from '../../../shared/transactionPageRequest'
import { ApiError, apiErrorFrom, isAnswerLost, lostAnswer } from './apiError'
import { apiFetch } from './apiFetch'
import { profileRequestHeaders, rowProfileHeaders, rowProfileId } from './apiProfileScope'
import { logger } from './logger.js'
import {
  beforeSignIn,
  clearPendingSignOut,
  endSignedOutSession,
  forgetSession,
  rememberSession,
  sessionNamedBy,
  signedOutSession,
  trustedSinceSignOut,
} from './pendingSignOut'
import { isReadSentAsPost } from './readsSentAsPost'
import { getLocalCurrency } from './shownCurrency'
import type { ClearedKind } from '../../../shared/accessCleared'
import type {
  CurrencyOpenBalance,
  LoanRole,
  PeopleListSummary,
  PersonLedgerRow,
  PersonRecord,
} from '../../../shared/peopleLedger'
import type { TransactionPageAnswer, TransactionPageQuery } from '../../../shared/transactionPage'
import type * as ApiTypes from '../types/api.js'
import type * as Models from '../types/models.js'
import type { ApiProfileScope } from './apiProfileScope'
import type * as ApiSchemasModule from './apiSchemas'
import type { ApiSchemaName, ApiSchemaOutput } from './apiSchemas'

// API base URL. Empty/unset (local dev + client-only builds) => same-origin '/api', which the
// vite proxy forwards to the local worker. Set VITE_API_URL (e.g. https://api.dev.<domain>) for
// deployed server-mode builds where the API lives on a sibling subdomain.
const API_BASE = `${import.meta.env.VITE_API_URL ?? ''}/api`

/** The account /api/auth/me answered. */
function accountOf(
  me: {
    id?: unknown
    email?: unknown
    email_verified?: unknown
    auth_provider?: unknown
    billing_account?: unknown
  } | null
): SignedInAccount {
  return {
    id: typeof me?.id === 'number' ? me.id : null,
    email: typeof me?.email === 'string' ? me.email : '',
    // Absent is a server with no opinion, which is no reason to stop anyone.
    emailVerified:
      me?.email_verified === undefined || me?.email_verified === null
        ? true
        : Boolean(me.email_verified),
    provider: typeof me?.auth_provider === 'string' ? me.auth_provider : null,
    billingAccount: Boolean(me?.billing_account),
  }
}

/** The typed client's sign-ins: each stops a cookie logout on its way (core/pendingSignOut.ts). */
const SIGNS_IN = /^\/auth\/(?:login|register|email-code\/verify|2fa\/verify)(?:[/?]|$)/

/** Build the `?startDate=&endDate=` suffix shared by the tag summary endpoints. */
function rangeQuery(range?: { startDate?: string; endDate?: string }): string {
  const params = new URLSearchParams()
  if (range?.startDate) params.set('startDate', range.startDate)
  if (range?.endDate) params.set('endDate', range.endDate)
  const query = params.toString()
  return query ? `?${query}` : ''
}

/** Who is signed in, as GET /api/auth/me says. */
export interface SignedInAccount {
  /** The account's id, or null when the answer carried none. */
  id: number | null
  email: string
  emailVerified: boolean
  /** How the account signs in: 'password' or 'google'. */
  provider: string | null
  /** The account has a billing account, whose portal manages or cancels its subscription. */
  billingAccount: boolean
}

/**
 * Whether the account waits for its confirm link before it can use the app: a password account
 * whose address is not confirmed. The Worker answers its every other request 403
 * EMAIL_UNCONFIRMED, so the app shows the Confirm your email screen instead.
 */
export function waitsForConfirmLink(account: SignedInAccount): boolean {
  return account.provider === 'password' && !account.emailVerified
}

/**
 * API Client class for making authenticated requests
 */
/**
 * A row dated inside a checked period changes that check (L3 soft lock): the write is refused with
 * `anchor_check_changes` until it is sent again with this (core/checkChange.ts).
 */
export interface CheckChangeOptions {
  confirmCheckChange?: boolean
}

/**
 * The schema names whose checked answer is a `T`, as `z.ZodType<T>` once said of the schema itself:
 * a request typed as one shape cannot be checked against a schema for another.
 */
type SchemaFor<T> = {
  [K in ApiSchemaName]: ApiSchemaOutput<K> extends T ? K : never
}[ApiSchemaName]

/** `raw` checked against its schema, or the validation failure, logged once (marked handled). */
function checked(
  { apiSchemas }: typeof ApiSchemasModule,
  schema: ApiSchemaName,
  raw: unknown,
  endpoint: string
): unknown {
  try {
    return apiSchemas[schema].parse(raw)
  } catch (error) {
    console.error(`[ApiClient] Validation failed for ${endpoint}`, error, raw)
    const err = new Error(`API Response Validation failed for ${endpoint}`) as Error & {
      __handled?: boolean
    }
    err.__handled = true
    throw err
  }
}

export class ApiClient {
  /**
   * Make an HTTP request to the API
   */
  private async request<T>(
    endpoint: string,
    schema?: SchemaFor<T>,
    options: ApiTypes.ApiClientOptions = {}
  ): Promise<T> {
    const url = API_BASE + endpoint
    const method = options.method || 'GET'
    // The schemas live in a chunk of their own (core/apiSchemas.ts). Ask for it now, so it loads
    // while the request is out rather than after the answer. The handled copy keeps a failed
    // import from surfacing as an unhandled rejection when the answer is an error and the schema
    // is never read; the await below still sees the failure.
    const schemas = schema ? import('./apiSchemas') : undefined
    schemas?.catch(() => undefined)

    // Handle body - serialize JsonObject to string
    let body: string | undefined
    if (options.body) {
      body = JSON.stringify(options.body)
    }

    const profileScope = options.profileScope ?? 'active'
    const headers: Record<string, string> = {
      ...options.headers,
      ...profileRequestHeaders(profileScope),
      'Content-Type': 'application/json',
    }

    // Prepare request options with explicit body type
    const requestOptions: RequestInit = {
      method,
      headers,
      credentials: 'include',
    }
    if (options.signal) requestOptions.signal = options.signal

    // Attach body if exists
    if (body !== undefined) {
      requestOptions.body = body
    }

    // For DELETE without body, don't set Content-Type
    if (method === 'DELETE' && body === undefined) {
      delete headers['Content-Type']
    }

    // A sign-in stops a cookie logout still on its way, whose Set-Cookie could clear the session it
    // makes; the pending sign-out itself is ended by its session's id (core/pendingSignOut.ts).
    const signsIn = method === 'POST' && SIGNS_IN.test(endpoint)
    if (signsIn) beforeSignIn()

    try {
      const response = await apiFetch(url, requestOptions)

      if (!response.ok) {
        askToSignInAgain(response.status, method, endpoint)
        // The same ApiError the raw helpers throw (core/apiError.ts): the answer's words, its
        // per-field reasons for a form to show, and its status, so a caller can tell a refusal it
        // should act on from one it can only report (a 409 means "catch up", not "that failed").
        const err = await apiErrorFrom(response)

        // Auth/authz failures (401/403) and auth-endpoint 4xx are expected — don't spam the console.
        // A 503 is a transient "retry shortly" (e.g. D1 briefly locked by a backup export) — also
        // not worth an error line; the request will succeed on a later load. So is a status the
        // caller said it expects and handles itself.
        const expected =
          response.status === 401 ||
          response.status === 403 ||
          response.status === 503 ||
          endpoint.startsWith('/auth/') ||
          (options.expectedStatuses ?? []).includes(response.status)
        if (!expected) {
          logger.error(
            'API Error',
            { status: response.status, endpoint, message: err.message },
            'ApiClient'
          )
        }
        err.__handled = true
        throw err
      }

      // The "data changed" announcement used to live here, which meant it fired for this typed
      // client and for nothing else — the raw apiPost/apiPut/apiDelete helpers below call
      // apiFetch directly and never reach this function. It now lives in apiFetch, where both
      // surfaces pass through. See core/dataChangedEvent.ts.

      const contentType = response.headers.get('content-type')
      const isJson = contentType !== null && contentType.includes('application/json')
      // A write the Worker answered 2xx is saved, whatever becomes of its body (one that stalls or
      // breaks on a weak connection, or one that is not JSON): it is not handed back as a failure,
      // which would invite a second send. What it changed is read again (apiFetch announced it with
      // the status line), and a caller that needs the answer is told it is lost (isAnswerLost).
      // A lookup sent as POST is a read (core/readsSentAsPost.ts): its broken answer fails.
      if (method !== 'GET' && !isReadSentAsPost(`/api${endpoint}`)) {
        if (!isJson) return response.status === 204 ? ({} as T) : (lostAnswer() as T)
        const saved: unknown = await response.json().catch(() => lostAnswer())
        if (isAnswerLost(saved)) return saved as T
        // A sign-in names its session: kept, so a sign-out can end it by its key later.
        if (signsIn) rememberSession(sessionNamedBy(saved))
        return (schema && schemas ? checked(await schemas, schema, saved, endpoint) : saved) as T
      }
      if (!isJson) return {} as T
      const rawData = await response.json()

      if (schema && schemas) return checked(await schemas, schema, rawData, endpoint) as T

      return rawData
    } catch (error) {
      // Only log genuine network/unexpected errors here; HTTP + validation errors are already
      // logged (or intentionally suppressed) above and marked __handled, so we don't double-log.
      const handled = (error as { __handled?: boolean } | null)?.__handled
      if (!handled && !endpoint.startsWith('/auth/')) {
        const message = error instanceof Error ? error.message : 'Network error'
        logger.error('API Request Failed', { endpoint, method, message }, 'ApiClient')
      }
      throw error instanceof Error ? error : new Error('Network error')
    }
  }

  // ============ AUTH ============

  /**
   * The account a valid session cookie is for (worker: GET /api/auth/me), or null with no session
   * or no answer. A password account whose address is not confirmed is answered here too: the app
   * shows it the Confirm your email screen (waitsForConfirmLink).
   */
  async signedInAccount(): Promise<SignedInAccount | null> {
    const check = await this.sessionCheck()
    return check.kind === 'signed-in' ? check.account : null
  }

  /**
   * Who is signed in, telling a session that ended apart from a question that got no answer. Only
   * the Worker's own "no session" (401, or 403) is signed out. A request that got no answer at
   * all (`network`), or one the Worker failed to answer (`server`: a 500, a 503 while it starts,
   * a gateway timeout), says nothing about the session. App's start-up needs the difference:
   * reading those as signed out put a signed-in person on the sign-in screen for one dropped
   * connection or one server hiccup. A request past its deadline (RequestTimeoutError) is the
   * server not answering, with the connection up: `server`, so the notice says Token Circles isn't
   * answering rather than nothing.
   */
  async sessionCheck(): Promise<
    | { kind: 'signed-in'; account: SignedInAccount }
    | { kind: 'signed-out' }
    | { kind: 'unanswered'; why: 'network' | 'server' }
  > {
    // A sign-out this device asked for and Token Circles has not heard: its session is ended by
    // id in the background, never waited on, and is never shown; any other session is trusted
    // (core/pendingSignOut.ts). What shows is decided by the sign-out as it stood before asking.
    const pending = endSignedOutSession()
    try {
      const { account, session } = await this.readSession()
      if (pending !== null && signedOutSession(pending, session?.sessionId ?? null)) {
        return { kind: 'signed-out' }
      }
      if (session === null) forgetSession()
      else rememberSession(session)
      return { kind: 'signed-in', account }
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        forgetSession()
        if (error.status === 401) clearPendingSignOut()
        return { kind: 'signed-out' }
      }
      // No answer is no reason to open the account that signed out: only one trusted since may.
      if (pending !== null && !trustedSinceSignOut()) return { kind: 'signed-out' }
      return {
        kind: 'unanswered',
        why:
          error instanceof ApiError && error.status === 0 && error.name !== 'RequestTimeoutError'
            ? 'network'
            : 'server',
      }
    }
  }

  /** Who /api/auth/me says is signed in, with the session's id and end key when it has them. */
  private async readSession(): Promise<{
    account: SignedInAccount
    session: ReturnType<typeof sessionNamedBy>
  }> {
    const me = await this.request<{
      id?: unknown
      email?: unknown
      email_verified?: unknown
      auth_provider?: unknown
      billing_account?: unknown
      session_id?: unknown
      end_key?: unknown
    }>('/auth/me', undefined)
    return { account: accountOf(me), session: sessionNamedBy(me) }
  }

  /**
   * Begin Google sign-in. Full-page redirect to the worker, which bounces to Google and
   * returns to the worker's configured app origin (CORS_ORIGIN) with the session cookie set.
   * We deliberately don't pass returnTo: the worker's allowlist is the source of truth, so this
   * works no matter which host/origin the browser is on (fixes mobile). Server mode only.
   */
  loginWithGoogle(): void {
    // As any sign-in: a cookie logout on its way stops (core/pendingSignOut.ts).
    beforeSignIn()
    window.location.href = `${API_BASE}/auth/google/start`
  }

  /**
   * Register an email/password account (worker: POST /api/auth/register). Anti-enumeration:
   * the worker always resolves with a neutral ok and NO session cookie, whether or not the
   * email already existed. The new account signs in once its address is confirmed, so the
   * caller shows Check your inbox (CheckInbox), not the app.
   */
  async register(email: string, password: string, turnstileToken?: string): Promise<void> {
    await this.request('/auth/register', undefined, {
      method: 'POST',
      body: { email, password, turnstileToken },
    })
  }

  /**
   * Email/password login (worker: POST /api/auth/login). Sets the session cookie on success —
   * unless the account has 2FA, in which case the worker parks a challenge cookie instead and
   * answers `{ twofaRequired: true }`; the caller then shows the code step (TwofaChallenge).
   * `emailConfirmed` says this sign-in also confirmed the address, with the confirm link this
   * browser opened before signing in.
   */
  async loginWithPassword(
    email: string,
    password: string,
    turnstileToken?: string
  ): Promise<{ twofaRequired?: boolean; emailConfirmed?: boolean }> {
    return (await this.request('/auth/login', undefined, {
      method: 'POST',
      body: { email, password, turnstileToken },
    })) as { twofaRequired?: boolean; emailConfirmed?: boolean }
  }

  /**
   * Send the confirm link again, signed out (worker: POST /api/auth/verify-email/resend). Always
   * resolves for an address the worker takes: it never says whether the address has an account,
   * or one waiting for its link, which is the only kind it mails.
   */
  async resendConfirmLink(email: string, turnstileToken?: string): Promise<void> {
    await this.request('/auth/verify-email/resend', undefined, {
      method: 'POST',
      body: { email, turnstileToken },
    })
  }

  /**
   * Whether the confirm link this browser opened, signed out, still waits for its account
   * (worker: GET /api/auth/email-link), and for which address: `masked` is the address as the
   * Worker writes it, its first character, three dots and its domain (k•••@example.com). Null
   * when nothing waits. The page that finishes a sign-up (FinishSignUp) shows it and asks for the
   * address and its password.
   */
  async confirmLinkWaiting(): Promise<{ masked: string } | null> {
    const answer = await this.request<{ waiting?: unknown; email?: unknown }>(
      '/auth/email-link',
      undefined
    )
    return answer?.waiting === 'confirm' && typeof answer.email === 'string'
      ? { masked: answer.email }
      : null
  }

  /**
   * Request a password-reset email (worker: POST /api/auth/forgot-password). Always resolves
   * (the worker never reveals whether the address has an account).
   */
  async forgotPassword(email: string, turnstileToken?: string): Promise<void> {
    await this.request('/auth/forgot-password', undefined, {
      method: 'POST',
      body: { email, turnstileToken },
    })
  }

  /**
   * Whether a reset link still works, as the Worker answers it (GET /api/auth/reset-password?token=):
   * `valid: false` for a link that is unknown, spent or expired. Throws when the check fails: no
   * answer, an error, or an answer that does not say.
   */
  async validateResetToken(token: string): Promise<boolean> {
    const r = await this.request<{ valid?: unknown }>(
      `/auth/reset-password?token=${encodeURIComponent(token)}`,
      undefined
    )
    if (typeof r?.valid !== 'boolean') throw new Error('The reset link check did not say')
    return r.valid
  }

  /**
   * Set a new password from a reset token (worker: POST /api/auth/reset-password). The worker
   * deliberately does NOT set a session cookie — the caller sends the user to sign in.
   */
  async resetPassword(token: string, password: string): Promise<{ cleared: ClearedKind[] }> {
    const answer = await this.request<{ cleared?: unknown }>('/auth/reset-password', undefined, {
      method: 'POST',
      body: { token, password },
    })
    // What else the reset removed when it also confirmed the address, by kind; empty for nothing.
    return { cleared: readClearedKinds(answer?.cleared) }
  }

  /**
   * Ask for a sign-in code by email (worker: POST /api/auth/email-code/request). The answer is the
   * same whether or not the address has an account; it also sets the cookie the code is traded
   * with, so only this browser can use the code.
   */
  async requestEmailCode(email: string, turnstileToken?: string): Promise<void> {
    await this.request('/auth/email-code/request', undefined, {
      method: 'POST',
      body: { email, turnstileToken },
    })
  }

  /**
   * Trade a sign-in code for the session (worker: POST /api/auth/email-code/verify), or for the
   * second-factor step when the account has one. `cleared` names what confirming the address
   * this way also removed from the account, by kind; empty for nothing.
   */
  async verifyEmailCode(
    email: string,
    code: string
  ): Promise<{ twofaRequired: boolean; cleared: ClearedKind[] }> {
    const answer = await this.request<{ twofaRequired?: boolean; cleared?: unknown }>(
      '/auth/email-code/verify',
      undefined,
      { method: 'POST', body: { email, code } }
    )
    return {
      twofaRequired: answer?.twofaRequired === true,
      cleared: readClearedKinds(answer?.cleared),
    }
  }

  /**
   * The second sign-in step (worker: POST /api/auth/2fa/verify): an authenticator or recovery
   * code, traded with the challenge cookie the first step set for the session.
   */
  async verifySecondFactor(code: string): Promise<void> {
    await this.request('/auth/2fa/verify', undefined, { method: 'POST', body: { code } })
  }

  /**
   * Logout
   */
  async logout(): Promise<void> {
    await this.request('/auth/logout', undefined, { method: 'POST' })
  }

  // ============ PROFILES ============

  /**
   * Get all profiles, without how much each one holds: counting that reads every entry.
   */
  async getProfiles(): Promise<Models.Profile[]> {
    return this.request<Models.Profile[]>('/profiles?counts=0', 'profiles')
  }

  /**
   * Get a single profile
   */
  async getProfile(id: number): Promise<Models.Profile> {
    return this.request<Models.Profile>(`/profiles/${id}`, 'profile')
  }

  /**
   * Create a new profile
   */
  async createProfile(name: string): Promise<Models.Profile> {
    return this.request<Models.Profile>('/profiles', 'profile', {
      method: 'POST',
      body: { name },
    })
  }

  /**
   * Update a profile
   */
  async updateProfile(id: number, name: string): Promise<void> {
    await this.request(`/profiles/${id}`, undefined, {
      method: 'PUT',
      body: { name },
    })
  }

  /**
   * Delete a profile
   */
  async deleteProfile(id: number): Promise<void> {
    await this.request(`/profiles/${id}`, undefined, { method: 'DELETE' })
  }

  /**
   * Reset all data for the current profile
   */
  async resetProfileData(): Promise<{ ok: boolean; message?: string }> {
    return this.request('/profile/data', undefined, { method: 'DELETE' })
  }

  // ============ TRANSACTIONS ============

  /**
   * Get all transactions with optional filters.
   *
   * The parameter NAMES here are not cosmetic. `TransactionListParams` speaks the app's
   * vocabulary (`date_from`, `category_id`); `GET /api/transactions` reads `startDate`, `endDate`
   * and `category_ids` (worker/src/routes/transactions.ts:183-186). Those three used to be
   * forwarded verbatim, so the worker never saw a filter it recognised and simply returned
   * everything — a filter that reports success, changes nothing, and leaves the narrowing to
   * whatever the caller does client-side. `search` and `type` happened to match, which is why the
   * gap stayed invisible.
   *
   * Every other call site in the app hand-builds this URL with the worker's own names
   * (clientPdfReports, balanceToday, AnalyticsRedesign, AccountsRedesign), so this helper was the
   * odd one out. Translating in one place keeps the app's vocabulary at the call sites and the
   * worker's on the wire.
   *
   * Passing NO params deliberately returns every row, as callers that total a whole list expect
   * (and the Transactions page against a server from before keyset paging, transactionPageSource.ts).
   * The Transactions page itself reads one page at a time through `getTransactionPage`.
   */
  /**
   * One page of the Transactions list (`GET /api/transactions?keyset=1`, shared/transactionPage.ts),
   * across the household like the list. A server from before keyset paging ignores `keyset` and
   * answers its old list instead, which this passes on as it came: transactionPageSource.ts tells
   * the two apart.
   */
  async getTransactionPage(
    query: TransactionPageQuery,
    signal?: AbortSignal
  ): Promise<
    TransactionPageAnswer<Models.Transaction> | Models.Transaction[] | { rows: unknown[] }
  > {
    const answer = await this.request<unknown>(
      `/transactions?${transactionPageParams(query).toString()}`,
      'transactionPage',
      { profileScope: 'household', signal }
    )
    return answer as
      TransactionPageAnswer<Models.Transaction> | Models.Transaction[] | { rows: unknown[] }
  }

  async getTransactions(params?: ApiTypes.TransactionListParams): Promise<Models.Transaction[]> {
    const queryParams = new URLSearchParams()
    if (params?.date_from !== undefined) queryParams.append('startDate', params.date_from)
    if (params?.date_to !== undefined) queryParams.append('endDate', params.date_to)
    // Singular in the app, a comma-separated IN-list on the wire.
    if (params?.category_id !== undefined)
      queryParams.append('category_ids', params.category_id.toString())
    if (params?.search !== undefined) queryParams.append('search', params.search)
    if (params?.type !== undefined) {
      queryParams.append('type', params.type)
    }
    // The worker caps `limit` at 1000 and ignores a non-numeric one; both are its call to make.
    if (params?.limit !== undefined) queryParams.append('limit', params.limit.toString())
    if (params?.offset !== undefined) queryParams.append('offset', params.offset.toString())
    if (params?.account_id !== undefined)
      queryParams.append('account_id', params.account_id.toString())
    if (params?.person_id !== undefined)
      queryParams.append('person_id', params.person_id.toString())
    // Explicitly '1'/'0': the worker tests the string, and `String(false)` is 'false', which it
    // also accepts — but only these two are documented on both sides.
    if (params?.reconciled !== undefined)
      queryParams.append('reconciled', params.reconciled ? '1' : '0')

    const res = await this.request<any>(
      `/transactions?${queryParams.toString()}`,
      'transactionList',
      { profileScope: 'household' }
    )
    return Array.isArray(res) ? res : res.rows || []
  }

  /**
   * Get a single transaction
   */
  async getTransaction(id: number): Promise<Models.Transaction> {
    return this.request<Models.Transaction>(`/transactions/${id}`, 'transaction')
  }

  /**
   * Create a new transaction. `signal` stops it: a quick entry's add gives up after a while
   * (core/requestTimeout.ts).
   */
  async createTransaction(
    data: ApiTypes.TransactionCreateParams,
    signal?: AbortSignal
  ): Promise<Models.Transaction> {
    return this.request<Models.Transaction>('/transactions', 'transaction', {
      method: 'POST',
      body: data,
      signal,
    })
  }

  /**
   * Update a transaction
   */
  async updateTransaction(
    id: number,
    data: Partial<ApiTypes.TransactionCreateParams>,
    options: CheckChangeOptions = {}
  ): Promise<void> {
    await this.request(`/transactions/${id}`, undefined, {
      method: 'PUT',
      body: options.confirmCheckChange ? { ...data, confirmCheckChange: true } : data,
    })
  }

  /**
   * Delete a transaction
   */
  async deleteTransaction(id: number, options: CheckChangeOptions = {}): Promise<void> {
    const confirm = options.confirmCheckChange ? '?confirmCheckChange=true' : ''
    await this.request(`/transactions/${id}${confirm}`, undefined, { method: 'DELETE' })
  }

  /**
   * Bulk delete transactions
   */
  async bulkDeleteTransactions(ids: number[], options: CheckChangeOptions = {}): Promise<void> {
    if (!ids.length) return
    await this.request(`/transactions/bulk`, undefined, {
      method: 'PUT',
      body: {
        ids,
        action: 'delete',
        ...(options.confirmCheckChange ? { confirmCheckChange: true } : {}),
      },
    })
  }

  // ============ CATEGORIES ============

  /**
   * Get all categories: the household's by default. Pass 'active' for the ones an entry can be
   * filed under. Local-first answers for the household either way, so a caller that needs the
   * active profile's alone also filters on `profile_id` (core/quickEntryLists.ts does).
   */
  async getCategories(profileScope: ApiProfileScope = 'household'): Promise<Models.Category[]> {
    return this.request<Models.Category[]>('/categories', 'categories', {
      profileScope,
    })
  }

  /**
   * Get a single category
   */
  async getCategory(id: number): Promise<Models.Category> {
    return this.request<Models.Category>(`/categories/${id}`, 'category')
  }

  /**
   * Create a category
   */
  async createCategory(data: Omit<Models.Category, 'id' | 'created_at'>): Promise<Models.Category> {
    return this.request<Models.Category>('/categories', 'category', {
      method: 'POST',
      body: data,
    })
  }

  /**
   * Update a category
   */
  async updateCategory(
    id: number,
    data: Omit<Models.Category, 'id' | 'created_at'>
  ): Promise<void> {
    await this.request(`/categories/${id}`, undefined, {
      method: 'PUT',
      body: data,
    })
  }

  /**
   * Delete a category
   */
  async deleteCategory(id: number): Promise<void> {
    await this.request(`/categories/${id}`, undefined, { method: 'DELETE' })
  }

  /**
   * Get category mappings for auto-mapping
   */
  async getCategoryMappings(): Promise<Models.CategoryMapping[]> {
    return this.request<Models.CategoryMapping[]>('/categories/mappings', undefined)
  }

  /**
   * Add/update a category mapping
   */
  async upsertCategoryMapping(
    pattern: string,
    category_id: number,
    confidence?: number
  ): Promise<{ ok: boolean; id?: number; use_count?: number }> {
    return this.request('/categories/mappings', undefined, {
      method: 'POST',
      body: { pattern, category_id, confidence },
    })
  }

  /**
   * Delete a category mapping
   */
  async deleteCategoryMapping(id: number): Promise<void> {
    await this.request(`/categories/mappings/${id}`, undefined, { method: 'DELETE' })
  }

  /**
   * Auto-map uncategorized transactions
   */
  async autoMapTransactions(transactionIds: number[]): Promise<{ ok: boolean; mapped: number }> {
    return this.request<{ ok: boolean; mapped: number }>('/categories/auto-map', undefined, {
      method: 'POST',
      body: { transaction_ids: transactionIds },
    })
  }

  // ============ ACCOUNTS ============

  /**
   * Get all accounts: the household's by default, or the active profile's with 'active' (the same
   * local-first caveat as getCategories).
   */
  async getAccounts(profileScope: ApiProfileScope = 'household'): Promise<Models.Account[]> {
    return this.request<Models.Account[]>('/accounts', 'accounts', {
      profileScope,
    })
  }

  /**
   * Get a single account
   */
  async getAccount(id: number): Promise<Models.Account> {
    return this.request<Models.Account>(`/accounts/${id}`, 'account')
  }

  /**
   * Create an account
   */
  async createAccount(data: ApiTypes.AccountCreateParams): Promise<{ id: number }> {
    // POST /accounts returns { id, message }, not a full account. Validating the
    // response against AccountSchema threw *after* the row was created, surfacing a
    // false "Failed to create account" error — validate the real shape instead.
    return this.request<{ id: number }>('/accounts', 'createdId', {
      method: 'POST',
      body: data,
    })
  }

  /**
   * Update an account
   */
  async updateAccount(id: number, data: Partial<ApiTypes.AccountCreateParams>): Promise<void> {
    await this.request(`/accounts/${id}`, undefined, {
      method: 'PUT',
      body: data,
    })
  }

  /**
   * Delete an account
   */
  async deleteAccount(id: number): Promise<void> {
    await this.request(`/accounts/${id}`, undefined, { method: 'DELETE' })
  }

  /**
   * Get balance history for an account
   */
  async getBalanceHistory(id: number): Promise<Models.BalanceHistory[]> {
    return this.request<Models.BalanceHistory[]>(`/accounts/${id}/history`, undefined)
  }

  /**
   * Record a balance entry
   */
  async recordBalance(id: number, balance: number): Promise<void> {
    await this.request(`/accounts/${id}/history`, undefined, {
      method: 'POST',
      body: { balance },
    })
  }

  /**
   * Delete a balance history entry
   */
  async deleteBalanceEntry(accountId: number, entryId: number): Promise<void> {
    await this.request(`/accounts/${accountId}/history/${entryId}`, undefined, {
      method: 'DELETE',
    })
  }

  // ============ BUDGETS ============

  /**
   * Get all budgets
   */
  async getBudgets(): Promise<Models.Budget[]> {
    return this.request<Models.Budget[]>('/budgets', 'budgets', {
      profileScope: 'household',
    })
  }

  /**
   * Create a budget
   */
  async createBudget(data: ApiTypes.BudgetCreateParams): Promise<Models.Budget> {
    return this.request<Models.Budget>('/budgets', 'budget', {
      method: 'POST',
      body: data,
    })
  }

  /**
   * Update a budget
   */
  async updateBudget(id: number, data: Partial<ApiTypes.BudgetCreateParams>): Promise<void> {
    await this.request(`/budgets/${id}`, undefined, {
      method: 'PUT',
      body: data,
    })
  }

  /**
   * Delete a budget
   */
  async deleteBudget(id: number): Promise<void> {
    await this.request(`/budgets/${id}`, undefined, { method: 'DELETE' })
  }

  // ============ SAVINGS GOALS ============

  /**
   * Get all savings goals
   */
  async getGoals(): Promise<Models.SavingsGoal[]> {
    return this.request<Models.SavingsGoal[]>('/savings-goals', 'savingsGoals', {
      profileScope: 'household',
    })
  }

  /**
   * Create a savings goal
   */
  async createGoal(data: ApiTypes.GoalCreateParams): Promise<Models.SavingsGoal> {
    return this.request<Models.SavingsGoal>('/savings-goals', 'savingsGoal', {
      method: 'POST',
      body: data,
    })
  }

  /**
   * Update a savings goal
   */
  async updateGoal(id: number, data: Partial<Models.SavingsGoal>): Promise<void> {
    await this.request(`/savings-goals/${id}`, undefined, {
      method: 'PUT',
      body: data,
    })
  }

  /**
   * Delete a savings goal
   */
  async deleteGoal(id: number): Promise<void> {
    await this.request(`/savings-goals/${id}`, undefined, { method: 'DELETE' })
  }

  /**
   * Add contribution to a savings goal
   */
  async addGoalContribution(id: number, amount: number): Promise<void> {
    await this.request(`/savings-goals/${id}/contribute`, undefined, {
      method: 'POST',
      body: { amount },
    })
  }

  // ============ LOANS ============

  /**
   * Get all loans
   */
  async getLoans(): Promise<Models.Loan[]> {
    return this.request<Models.Loan[]>('/loans', 'loans', {
      profileScope: 'household',
    })
  }

  /**
   * Get a single loan. `expected` names statuses the caller handles itself, which are not logged.
   */
  async getLoan(
    id: number,
    expected?: Pick<ApiTypes.ApiClientOptions, 'expectedStatuses'>
  ): Promise<Models.Loan> {
    return this.request<Models.Loan>(`/loans/${id}`, 'loan', expected)
  }

  /**
   * Create a loan
   */
  async createLoan(data: ApiTypes.LoanCreateParams): Promise<Models.Loan> {
    return this.request<Models.Loan>('/loans', 'loan', {
      method: 'POST',
      body: data,
    })
  }

  /**
   * Update a loan
   */
  async updateLoan(id: number, data: Partial<Models.Loan>): Promise<void> {
    await this.request(`/loans/${id}`, undefined, {
      method: 'PUT',
      body: data,
    })
  }

  /**
   * Delete a loan
   */
  async deleteLoan(id: number): Promise<void> {
    await this.request(`/loans/${id}`, undefined, { method: 'DELETE' })
  }

  // ============ BILLS ============

  /**
   * Get all bills
   */
  async getBills(): Promise<Models.Bill[]> {
    return this.request<Models.Bill[]>('/bills', 'bills', {
      profileScope: 'household',
    })
  }

  /**
   * Get a single bill
   */
  async getBill(id: number): Promise<Models.Bill> {
    return this.request<Models.Bill>(`/bills/${id}`, 'bill')
  }

  /**
   * Create a bill
   */
  async createBill(data: Omit<Models.Bill, 'id' | 'created_at'>): Promise<Models.Bill> {
    return this.request<Models.Bill>('/bills', 'bill', {
      method: 'POST',
      body: data,
    })
  }

  /**
   * Update a bill
   */
  async updateBill(id: number, data: Partial<Models.Bill>): Promise<void> {
    await this.request(`/bills/${id}`, undefined, {
      method: 'PUT',
      body: data,
    })
  }

  /**
   * Delete a bill
   */
  async deleteBill(id: number): Promise<void> {
    await this.request(`/bills/${id}`, undefined, { method: 'DELETE' })
  }

  /**
   * Mark a bill as paid
   */
  async markBillPaid(id: number): Promise<void> {
    await this.request(`/bills/${id}/pay`, undefined, { method: 'POST' })
  }

  // ============ SETTINGS ============

  /**
   * Get all settings for current profile
   */
  async getSettings(): Promise<Models.Settings> {
    return this.request<Models.Settings>('/settings', 'settings')
  }

  /** Past imports, newest first (mirrors GET /api/import-logs). */
  async getImportLogs(): Promise<Array<{ id: number; created_at: string }>> {
    return this.request('/import-logs', 'importLogs')
  }

  /**
   * Update settings
   */
  async updateSettings(data: ApiTypes.SettingsUpdateParams): Promise<void> {
    await this.request('/settings', undefined, {
      method: 'PUT',
      body: data,
    })
  }

  /**
   * Update single setting
   */
  async updateSetting(key: string, value: string): Promise<void> {
    await this.request('/settings', undefined, {
      method: 'PUT',
      body: { [key]: value },
    })
  }

  // ============ ANALYTICS & DASHBOARD ============

  /**
   * Get min/max transaction years for the selected profiles.
   * Uses the analytics distinct-years endpoint.
   */
  async getTransactionYears(
    tagId?: number | null
  ): Promise<{ minYear: number; maxYear: number; years: number[] }> {
    const qs = tagId ? `?tagId=${tagId}` : ''
    const res = await this.request<{ years: number[] }>(
      `/analytics/distinct-years${qs}`,
      undefined,
      { profileScope: 'household' }
    )
    const years = res.years || []
    return {
      minYear: years.length > 0 ? Math.min(...years) : new Date().getFullYear(),
      maxYear: years.length > 0 ? Math.max(...years) : new Date().getFullYear(),
      years,
    }
  }

  /**
   * Get dashboard metrics
   */
  async getDashboard(
    month?: number,
    year?: number,
    dateFrom?: string,
    dateTo?: string,
    allTime?: boolean,
    includeExcluded?: boolean,
    tagId?: number | null
  ): Promise<Models.DashboardMetrics> {
    const qs = new URLSearchParams()
    if (allTime) {
      qs.set('all', 'true')
    } else if (dateFrom && dateTo) {
      qs.set('date_from', dateFrom)
      qs.set('date_to', dateTo)
    } else if (month && year) {
      qs.set('month', String(month))
      qs.set('year', String(year))
    }
    if (includeExcluded) qs.set('include_excluded', '1')
    if (tagId) qs.set('tagId', String(tagId))
    const params = qs.toString() ? `?${qs.toString()}` : ''
    return this.request<Models.DashboardMetrics>(`/dashboard${params}`, undefined, {
      profileScope: 'household',
    })
  }

  /**
   * Get dashboard chart data (monthly income/expense, category breakdown, cash flow)
   */
  async getDashboardCharts(
    months?: number,
    includeExcluded?: boolean,
    tagId?: number | null,
    /** The dates the monthly bars cover (chartWindow); without them, `months` up to today. */
    window?: { from: string; to: string }
  ): Promise<Models.DashboardChartsResponse> {
    const qs = new URLSearchParams()
    if (months) qs.set('months', String(months))
    if (window) {
      qs.set('from', window.from)
      qs.set('to', window.to)
    }
    if (includeExcluded) qs.set('include_excluded', '1')
    if (tagId) qs.set('tagId', String(tagId))
    const params = qs.toString() ? `?${qs.toString()}` : ''
    return this.request<Models.DashboardChartsResponse>(`/dashboard/charts${params}`, undefined, {
      profileScope: 'household',
    })
  }

  /**
   * Get net worth with the last twelve months of its timeline, which is what the Dashboard draws
   */
  async getNetWorth(): Promise<Models.NetWorthResponse> {
    return this.request<Models.NetWorthResponse>('/dashboard/net-worth?months=12', undefined, {
      profileScope: 'household',
    })
  }

  /**
   * Import transactions from CSV
   */
  async importTransactions(file: File): Promise<Models.ImportResult> {
    const formData = new FormData()
    formData.append('file', file)

    const response = await apiFetch(`${API_BASE}/import`, {
      method: 'POST',
      headers: profileRequestHeaders('active'),
      body: formData,
      credentials: 'include',
    })

    return await response.json()
  }

  // ============ EXCHANGE RATES ============

  /**
   * Get exchange rates for a base currency
   */
  async getExchangeRates(
    base?: string,
    symbols?: string
  ): Promise<{
    base: string
    rates: Record<string, number>
    timestamp: number
    last_updated: string
  }> {
    const queryParams = new URLSearchParams()
    if (base !== undefined) queryParams.append('base', base)
    if (symbols !== undefined) queryParams.append('symbols', symbols)

    return this.request<{
      base: string
      rates: Record<string, number>
      timestamp: number
      last_updated: string
    }>(`/exchange-rates?${queryParams.toString()}`)
  }

  /**
   * Get exchange rate for a specific currency pair
   */
  async getExchangeRate(base: string, target: string): Promise<{ rate: number }> {
    return this.request<{ rate: number }>(`/exchange-rates/${base}/${target}`, undefined)
  }

  // ============ HEALTH ============

  /**
   * Health check
   */
  async healthCheck(): Promise<{ status: string; timestamp: string }> {
    return this.request<{ status: string; timestamp: string }>('/health', undefined)
  }

  // ============ RECEIPTS ============

  /**
   * Upload a receipt for a transaction
   */
  async uploadReceipt(transactionId: number, file: File): Promise<Models.Receipt> {
    const formData = new FormData()
    formData.append('receipt', file)
    formData.append('transaction_id', transactionId.toString())

    const response = await apiFetch(`${API_BASE}/receipts/upload`, {
      method: 'POST',
      headers: profileRequestHeaders('active'),
      body: formData,
      credentials: 'include',
    })

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: `HTTP ${response.status}` }))
      const errorMsg = errorData.error ?? errorData.message
      throw new Error(errorMsg !== undefined ? errorMsg : 'Failed to upload receipt')
    }

    // Uploaded: an answer that broke on the way is no failure, which would invite a second copy.
    return (await response.json().catch(() => lostAnswer())) as Models.Receipt
  }

  /**
   * Get a single receipt by ID
   */
  async getReceipt(id: number): Promise<Models.Receipt> {
    return this.request<Models.Receipt>(`/receipts/${id}`, undefined)
  }

  /**
   * Get all receipts for a transaction
   */
  async getReceiptsForTransaction(transactionId: number): Promise<Models.Receipt[]> {
    return this.request<Models.Receipt[]>(`/receipts/transaction/${transactionId}`, undefined)
  }

  /**
   * A receipt's file, as a Blob of one of the five receipt types (shared/receiptFiles.ts) or of
   * application/octet-stream: never of the type an answer names, so no receipt opens as a page.
   */
  async getReceiptFile(id: number): Promise<Blob> {
    const url = `${API_BASE}/receipts/${id}/file`
    const response = await apiFetch(url, {
      headers: profileRequestHeaders('active'),
      credentials: 'include',
    })

    if (!response.ok) {
      throw new Error(`Failed to download receipt: ${response.statusText}`)
    }

    const type = allowedReceiptType(response.headers.get('Content-Type')) ?? RECEIPT_DOWNLOAD_TYPE
    return new Blob([await response.arrayBuffer()], { type })
  }

  /**
   * Delete a receipt
   */
  async deleteReceipt(id: number): Promise<void> {
    await this.request(`/receipts/${id}`, undefined, { method: 'DELETE' })
  }

  // ============ RECONCILIATION ============

  /**
   * Mark a transaction reconciled or not. The state is sent, not flipped: a toggle sent twice (a
   * second try after an answer that never came) would undo itself.
   */
  async setReconciled(
    id: number,
    reconciled: boolean
  ): Promise<{ reconciled: number; reconciled_at: string | null }> {
    return this.request(`/transactions/${id}/reconcile`, undefined, {
      method: 'PATCH',
      body: { reconciled },
    })
  }

  /**
   * Bulk reconcile transactions by date range
   */
  async reconcileByDateRange(
    dateFrom: string,
    dateTo: string
  ): Promise<{ message: string; count: number }> {
    return this.request(`/transactions/reconcile/bulk`, undefined, {
      method: 'POST',
      body: { date_from: dateFrom, date_to: dateTo },
    })
  }

  /**
   * Get reconciliation summary for all transactions
   */
  async getReconciliationSummary(): Promise<{
    reconciled_count: number
    unreconciled_count: number
    reconciled_total: number
    unreconciled_total: number
  }> {
    return this.request(`/transactions/reconcile/summary`, undefined, {
      profileScope: 'active',
    })
  }

  /**
   * The active profile's entries with what the badges, the circles and Getting started read of
   * each (core/achievementsStore.ts): the full list is about 770 bytes an entry, and the badges
   * read again after every write.
   */
  async getTransactionEssentials(): Promise<Models.TransactionEssential[]> {
    return this.request(`/transactions/essentials`, undefined, {
      profileScope: 'active',
    })
  }

  /**
   * Batch mark transactions as reconciled by ID list
   */
  async reconcileByIds(transactionIds: number[]): Promise<{ message: string; updated: number }> {
    return this.request(`/transactions/reconcile-batch`, undefined, {
      method: 'PUT',
      body: { transaction_ids: transactionIds },
    })
  }

  async getTags(): Promise<{ id: number; name: string; color: string }[]> {
    return this.request('/tags', undefined, { profileScope: 'household' })
  }

  /**
   * Create a new tag
   */
  async createTag(
    name: string,
    color?: string
  ): Promise<{ id: number; name: string; color: string }> {
    return this.request('/tags', undefined, {
      method: 'POST',
      body: { name, color },
    })
  }

  async updateTag(id: number, name: string, color: string): Promise<{ ok: boolean }> {
    return this.request(`/tags/${id}`, undefined, { method: 'PUT', body: { name, color } })
  }

  async deleteTag(id: number): Promise<{ ok: boolean }> {
    return this.request(`/tags/${id}`, undefined, { method: 'DELETE' })
  }

  // ============ TAG RULES ============
  // Saved filters that attach a tag to matching transactions. Rules are profile-scoped writes,
  // so every call here uses the active profile (the default scope).

  getTagsSummary(range?: { startDate?: string; endDate?: string }): Promise<Models.TagSummary[]> {
    return this.request<Models.TagSummary[]>(`/tags/summary${rangeQuery(range)}`)
  }

  getTagSummary(
    id: number,
    range?: { startDate?: string; endDate?: string }
  ): Promise<Models.TagDetailSummary> {
    return this.request<Models.TagDetailSummary>(`/tags/${id}/summary${rangeQuery(range)}`)
  }

  getTagRules(): Promise<Models.TagRule[]> {
    return this.request<Models.TagRule[]>('/tags/rules')
  }

  createTagRule(input: {
    tag_id: number
    name: string
    criteria: Models.TagRuleCriteria
    auto_apply: boolean
  }): Promise<Models.TagRule> {
    return this.request<Models.TagRule>('/tags/rules', undefined, {
      method: 'POST',
      body: input,
    })
  }

  updateTagRule(
    id: number,
    input: { tag_id?: number; name: string; criteria: Models.TagRuleCriteria; auto_apply: boolean }
  ): Promise<{ ok: boolean }> {
    return this.request(`/tags/rules/${id}`, undefined, { method: 'PUT', body: input })
  }

  deleteTagRule(id: number): Promise<{ ok: boolean }> {
    return this.request(`/tags/rules/${id}`, undefined, { method: 'DELETE' })
  }

  /** Dry-run a criteria set against existing transactions before writing anything. */
  previewTagRule(input: {
    tag_id?: number
    criteria: Models.TagRuleCriteria
  }): Promise<Models.TagRulePreview> {
    return this.request<Models.TagRulePreview>('/tags/rules/preview', undefined, {
      method: 'POST',
      body: input,
    })
  }

  /** Tag existing transactions. Pass `criteria` to apply an unsaved rule instead of stored ones. */
  applyTagRules(
    tagId: number,
    criteria?: Models.TagRuleCriteria
  ): Promise<{ matched: number; tagged: number; scanned: number; truncated: boolean }> {
    return this.request(`/tags/${tagId}/apply`, undefined, {
      method: 'POST',
      body: criteria ? { criteria } : {},
    })
  }

  /**
   * The tags a transaction carries as stored, including any an auto-apply tag rule attached when
   * it was created. Active profile, like the transaction itself.
   */
  getTransactionTags(
    transactionId: number
  ): Promise<Array<{ id: number; name: string; color: string }>> {
    return this.request(`/transactions/${transactionId}/tags`)
  }

  /** Replace a transaction's whole tag set; an empty list takes every tag off. */
  setTransactionTags(transactionId: number, tagIds: number[]): Promise<{ ok: boolean }> {
    return this.request(`/transactions/${transactionId}/tags`, undefined, {
      method: 'PUT',
      body: { tagIds },
    })
  }

  /**
   * Add or remove one tag across many transactions at once (the transactions-page bulk action).
   * Additive: `mode: 'add'` attaches the tag on top of each row's existing tags and returns `added`
   * (newly linked); `mode: 'remove'` detaches only this tag and returns `removed`. Scoped to the
   * active write profile, like applyTagRules.
   */
  bulkTagTransactions(
    tagId: number,
    transactionIds: number[],
    mode: 'add' | 'remove' = 'add'
  ): Promise<{
    ok: boolean
    mode: 'add' | 'remove'
    matched: number
    added?: number
    removed?: number
  }> {
    return this.request(`/tags/${tagId}/transactions`, undefined, {
      method: 'POST',
      body: { transactionIds, mode },
    })
  }

  // ============ RECURRING TRANSACTIONS ============

  getRecurring(): Promise<Models.RecurringTransaction[]> {
    return this.request<Models.RecurringTransaction[]>('/recurring', undefined, {
      profileScope: 'household',
    })
  }

  getRecurringById(id: number): Promise<Models.RecurringTransaction> {
    return this.request<Models.RecurringTransaction>(`/recurring/${id}`, undefined)
  }

  createRecurring(
    data: Partial<Models.RecurringTransaction> &
      Pick<Models.RecurringTransaction, 'description' | 'amount' | 'type' | 'frequency'>
  ): Promise<Models.RecurringTransaction> {
    return this.request<Models.RecurringTransaction>('/recurring', undefined, {
      method: 'POST',
      body: data,
    })
  }

  updateRecurring(
    id: number,
    data: Partial<Models.RecurringTransaction>
  ): Promise<Models.RecurringTransaction> {
    return this.request<Models.RecurringTransaction>(`/recurring/${id}`, undefined, {
      method: 'PUT',
      body: data,
    })
  }

  deleteRecurring(id: number): Promise<void> {
    return this.request(`/recurring/${id}`, undefined, { method: 'DELETE' })
  }

  /** Adds the rule's due period to transactions: the row it added, and the rule's next date. */
  populateRecurring(
    id: number
  ): Promise<{ ok: boolean; transactionId: number; next_date: string }> {
    return this.request(`/recurring/${id}/populate`, undefined, { method: 'POST' })
  }

  // ============ PEOPLE LEDGER ("WHO OWES WHOM") ============

  getPeople(): Promise<PeopleListSummary> {
    return this.request<PeopleListSummary>('/people', undefined, { profileScope: 'active' })
  }

  createPerson(data: {
    name: string
    note?: string
    linked_profile_id?: number | null
  }): Promise<PersonRecord> {
    return this.request<PersonRecord>('/people', undefined, {
      method: 'POST',
      body: data,
      profileScope: 'active',
    })
  }

  updatePerson(
    id: number,
    data: { name?: string; note?: string; linked_profile_id?: number | null }
  ): Promise<{ ok: boolean; person: PersonRecord }> {
    return this.request<{ ok: boolean; person: PersonRecord }>(`/people/${id}`, undefined, {
      method: 'PUT',
      body: data,
      profileScope: 'active',
    })
  }

  deletePerson(id: number): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(`/people/${id}`, undefined, {
      method: 'DELETE',
      profileScope: 'active',
    })
  }

  getPersonRows(id: number): Promise<{
    person: PersonRecord & { linked_profile_name: string | null }
    rows: PersonLedgerRow[]
    balances: CurrencyOpenBalance[]
    last_date: string | null
    flag_count: number
  }> {
    return this.request(`/people/${id}/rows`, undefined, { profileScope: 'active' })
  }

  getUnnamedLoanRows(): Promise<{
    rows: PersonLedgerRow[]
    balances: CurrencyOpenBalance[]
    count: number
    last_date: string | null
  }> {
    return this.request('/people/unnamed/rows', undefined, { profileScope: 'active' })
  }

  mergePerson(
    sourceId: number,
    intoPersonId: number
  ): Promise<{ ok: boolean; merged_rows: number; into_person_id: number }> {
    return this.request(`/people/${sourceId}/merge`, undefined, {
      method: 'POST',
      body: { into_person_id: intoPersonId },
      profileScope: 'active',
    })
  }

  /**
   * "Forgive the rest": what the person owes you in `currency` becomes spending in `category_id`,
   * dated `date` (today when left out). Deleting the row it answers opens the loan again.
   */
  forgivePersonLoan(
    id: number,
    data: { currency: string; category_id: number; date?: string }
  ): Promise<{
    transaction: Models.Transaction
    person_id: number
    balances: CurrencyOpenBalance[]
  }> {
    return this.request(`/people/${id}/forgive`, undefined, {
      method: 'POST',
      body: data,
      profileScope: 'active',
    })
  }

  markTransactionsAsLoan(data: {
    ids: number[]
    person_id?: number | null
    person_name?: string | null
    loan_role?: LoanRole | null
  }): Promise<{
    ok: boolean
    updated: number
    person_id: number | null
    person_name: string | null
  }> {
    return this.request('/transactions/mark-loan', undefined, {
      method: 'POST',
      body: data,
      profileScope: 'active',
    })
  }
}

// Export singleton instance
export const api = new ApiClient()

// Export utility functions
export { getLocalCurrency }

// Default currency follows the user's base-currency setting (localStorage), so every
// aggregate that omits an explicit currency renders in the base currency symbol and
// updates when the setting changes. Pass an explicit currency only to show an entity
// in its OWN currency (e.g. a foreign-currency account).
export const formatCurrency = (
  amount: number,
  currency: Models.Currency = getLocalCurrency()
): string => {
  // What rounds to no cents is "€0.00", never "-€0.00": Intl keeps the sign of a negative that
  // rounds to zero, and of -0 (review M6, an account whose entries net to nothing).
  const cents = Math.abs(amount) < 0.005 ? 0 : amount
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents)
}

/**
 * Money in whole units, as the circles write it: "€1,000". Callers round first, each the way its
 * figure needs (a gap up, so "€0 to go" never shows beside a check not met). What rounds to
 * nothing is "€0", never "-€0": Intl keeps the sign of a negative that rounds to zero.
 */
export const formatWholeCurrency = (
  amount: number,
  currency: Models.Currency = getLocalCurrency()
): string => {
  // Intl rounds half away from zero, so under half either way is zero, and -0 is too.
  const whole = Math.abs(amount) < 0.5 ? 0 : amount
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(whole)
}

/**
 * A date day first, with the month's name ("4 Nov 2026"): every page writes its dates through this
 * one (shared/dateFormat.ts, which the Worker's labels use too), in a style each place picks. A
 * stored 'YYYY-MM-DD' is read without a clock, so west of UTC it is no longer a day early.
 */
export { formatDate, formatMoment } from '../../../shared/dateFormat'
export type { DateStyle } from '../../../shared/dateFormat'

import { addToast } from './toastStore'
import type { ToastOptions } from './toastStore'

export const toast = (
  message: string,
  type: 'info' | 'success' | 'error' | 'warning' = 'info',
  opts?: ToastOptions
): void => {
  addToast(message, type, opts)
}

// Re-export for backward compatibility — prefer toast() for new code
export const showToast = toast

// ── HTTP verb helpers ─────────────────────────────────────────────────────────

/**
 * A request about one row of a household view. `profileId` is the row's own profile (its
 * `profile_id`), which the request names as X-Profile-Id instead of the active profile: a change to
 * a row goes to the profile that owns it (core/apiProfileScope.ts, rowProfileId). Left out, the
 * request names the active profile, as before.
 */
export interface RowRequest {
  profileId?: number | null
}

function jsonHeaders(scope: ApiProfileScope, additional?: HeadersInit, row?: RowRequest): Headers {
  const headers = new Headers(additional)
  headers.set('Content-Type', 'application/json')
  for (const [name, value] of Object.entries(profileRequestHeaders(scope))) {
    headers.set(name, value)
  }
  if (scope !== 'household') headers.delete('X-Profile-Ids')
  if (row !== undefined && row.profileId !== undefined) {
    headers.set('X-Profile-Id', String(rowProfileId(row.profileId)))
    headers.delete('X-Profile-Ids')
  }
  return headers
}

/** `options` without the row's profile, which goes in a header rather than to fetch. */
function withoutRow(options: (RequestInit & RowRequest) | undefined): {
  init: RequestInit
  row: RowRequest | undefined
} {
  if (!options) return { init: {}, row: undefined }
  const { profileId, ...init } = options
  return { init, row: 'profileId' in options ? { profileId } : undefined }
}

/** Whether a request is for /auth/: `request()` names it '/auth/...', a raw helper '/api/auth/...'. */
function isAuthPath(path: string): boolean {
  const { pathname } = new URL(path, 'http://localhost')
  return (pathname.startsWith('/api/') ? pathname.slice('/api'.length) : pathname).startsWith(
    '/auth/'
  )
}

/**
 * A write refused with a 401 outside /auth/ means the session ended under the person: App opens
 * sign-in on 'auth:required'. Both client surfaces call this. The raw helpers did not, and the
 * category dialogs save through them, so an ended session left a dialog open with no way on. A
 * read is left to the page that made it, and a 401 from /auth/ is a wrong password or code, which
 * its own form says.
 */
function askToSignInAgain(status: number, method: string, path: string): void {
  if (status === 401 && method !== 'GET' && !isAuthPath(path)) {
    window.dispatchEvent(new Event('auth:required'))
  }
}

async function parseJsonResponse<T>(response: Response, method: string, url: string): Promise<T> {
  // Any failure, JSON or not (a Cloudflare 502 is an HTML page), is the ApiError `request()`
  // throws too: one error type from both client surfaces (core/apiError.ts).
  if (!response.ok) {
    askToSignInAgain(response.status, method, url)
    throw await apiErrorFrom(response)
  }
  const contentType = response.headers.get('content-type')
  const isJson = contentType !== null && contentType.includes('application/json')
  // A write answered 2xx is saved even when its body does not arrive or is not JSON (as in
  // `request()`): never a failure, and a caller that needs the answer is told it is lost.
  if (method !== 'GET' && !isReadSentAsPost(url.slice(url.indexOf('/api/')))) {
    if (!isJson) return response.status === 204 ? ({} as T) : (lostAnswer() as T)
    return (await response.json().catch(() => lostAnswer())) as T
  }
  if (isJson) return (await response.json()) as T
  throw new Error('Invalid response format')
}

/** The HTTP status behind a thrown API error, when there was one. */
export function errorStatus(error: unknown): number | undefined {
  return (error as { status?: number } | null)?.status
}

export async function apiGet<T = unknown>(
  url: string,
  profileScope: ApiProfileScope = 'active',
  row?: RowRequest
): Promise<T> {
  const response = await apiFetch(url, {
    credentials: 'include',
    method: 'GET',
    headers: jsonHeaders(profileScope, undefined, row),
  })
  return parseJsonResponse<T>(response, 'GET', url)
}

export function apiHouseholdGet<T = unknown>(url: string): Promise<T> {
  return apiGet<T>(url, 'household')
}

/**
 * Normalize a list endpoint's response to a plain array. The two storage
 * modes disagree on shape: serverless returns bare arrays everywhere, but the
 * worker/self-hosted `/api/transactions` returns a paginated envelope
 * `{ rows, total, limit, offset }`. Code that does `Array.isArray(res)` on
 * that envelope silently sees "no data" IN SERVER MODE ONLY — this exact
 * mistake shipped twice (onboarding trigger, subscription scan), passing every
 * serverless test. Use this on any `apiGet` of a list endpoint.
 */
export function listRows<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[]
  if (res && typeof res === 'object' && Array.isArray((res as { rows?: unknown }).rows)) {
    return (res as { rows: T[] }).rows
  }
  return []
}

export async function apiPost<T = unknown>(
  url: string,
  body: unknown,
  options?: RequestInit & RowRequest
): Promise<T> {
  const { init, row } = withoutRow(options)
  const response = await apiFetch(url, {
    ...init,
    credentials: 'include',
    method: 'POST',
    headers: jsonHeaders('active', init.headers, row),
    body: JSON.stringify(body),
  })
  return parseJsonResponse<T>(response, 'POST', url)
}

export async function apiPut<T = unknown>(
  url: string,
  body: unknown,
  options?: RequestInit & RowRequest
): Promise<T> {
  const { init, row } = withoutRow(options)
  const response = await apiFetch(url, {
    ...init,
    credentials: 'include',
    method: 'PUT',
    headers: jsonHeaders('active', init.headers, row),
    body: JSON.stringify(body),
  })
  return parseJsonResponse<T>(response, 'PUT', url)
}

/** A change to some of a record's fields; the ones it does not name stay as they are. */
export async function apiPatch<T = unknown>(
  url: string,
  body: unknown,
  options?: RequestInit & RowRequest
): Promise<T> {
  const { init, row } = withoutRow(options)
  const response = await apiFetch(url, {
    ...init,
    credentials: 'include',
    method: 'PATCH',
    headers: jsonHeaders('active', init.headers, row),
    body: JSON.stringify(body),
  })
  return parseJsonResponse<T>(response, 'PATCH', url)
}

export async function apiDelete<T = unknown>(
  url: string,
  row?: RowRequest,
  /** A body, for the few deletes that name what goes (DELETE /api/loans/:id/not-this-loan). */
  body?: unknown
): Promise<T> {
  const headers = new Headers(
    row !== undefined && row.profileId !== undefined
      ? rowProfileHeaders(row.profileId)
      : profileRequestHeaders('active')
  )
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  const response = await apiFetch(url, {
    credentials: 'include',
    method: 'DELETE',
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  return parseJsonResponse<T>(response, 'DELETE', url)
}
