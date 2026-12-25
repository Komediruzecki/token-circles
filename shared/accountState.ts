/**
 * What `PUT /api/account/state/:key` stores, and how `GET /api/account/state` reads it back.
 *
 * The routes (worker/src/routes/account-state.ts) keep a small value per account and key in
 * `user_state`. The value is JSON the server builds from the fields checked here, never the body
 * as sent, so a stored value always has its key's shape and stays under USER_STATE_MAX_BYTES.
 *
 * Each key has a rule for how a write meets what is stored:
 *
 * - `onboarding`: the step only moves forward (the furthest step reached is where the wizard
 *   reopens), the first write stamps `started_at`, and `completed` or `skipped` stamps
 *   `finished_at`. A finished record never changes again, so relaunching the wizard from the tour
 *   menu, or a stale tab, cannot rewrite what the first-week measurement reads. A client cannot
 *   send `existing`: only migration 0035 writes it.
 * - `tours`: the ids sent are added to the stored list, so a tour finished on one device is kept
 *   when another, holding an older copy, finishes a different one. Only `reset: true` replaces the
 *   list (Reset All Tours sends it with an empty list, which is stored: a missing row would take
 *   this browser's own list again at the next load). Each id is a short lowercase slug, kept once,
 *   stored ones first.
 * - `getting_started`: hidden is for good. `hidden: true` is stored; `hidden: false` over a stored
 *   `true` keeps `true`, so a tab that read the record before another device hid the card (the
 *   wizard it leaves makes the record) cannot bring the card back.
 * - `look` and `badges`: the last choice wins. A write takes only a theme, or a view of the badges,
 *   this build has; a stored one it does not know (a newer build's) is read as it is, and the app
 *   leaves it alone until another is chosen.
 *
 * A stored value is read leniently, because another build may have written it: a newer one that
 * added a step or a tour, or an older one after a rollback. An onboarding step this build does not
 * know reads as no step, and the record keeps its times and outcome, so a finished record stays
 * finished; an outcome it does not know, on a record with a finish time, reads as no outcome, and
 * the record is still finished and keeps its step and times. A tour id that is not well formed is dropped and the others are kept. A row that cannot
 * be read even so is never replaced: the write is refused and the row left as it is
 * (applyUserStateWrite). GET answers it as UNREADABLE, which is not the null of no row, and the app
 * treats that key as unknown: no wizard, no write, nothing sent.
 *
 * The names are in shared/accountStateKeys.ts, which has no imports.
 */
import {
  BADGE_VIEWS,
  isBadgeView,
  isThemeChoice,
  isUserStateKey,
  ONBOARDING_DECISIONS,
  ONBOARDING_STEPS,
  THEME_CHOICES,
  USER_STATE_MAX_BYTES,
  type BadgesRecord,
  type LookRecord,
  type OnboardingDecision,
  type OnboardingOutcome,
  type OnboardingRecord,
  type OnboardingStep,
  type GettingStartedRecord,
  type ToursRecord,
  type UserStateKey,
} from './accountStateKeys';
import type { Checked } from './refusal';

/** The words for each refusal. The app never sends a refused value; these are for an API client. */
export const USER_STATE_MESSAGES = {
  body: 'Send the fields as an object, like {"step": "import"}.',
  onboarding: 'Send a step, an outcome, or both.',
  step: `Use one of the setup steps: ${ONBOARDING_STEPS.join(', ')}.`,
  outcome: `Use ${ONBOARDING_DECISIONS.join(' or ')}.`,
  seen: 'Send the tours seen as a list of tour ids, like ["dashboard", "import"].',
  reset: 'Send reset as true to replace the list, or leave it out to add to it.',
  hidden: 'Send hidden as true or false.',
  theme: `Use one of the themes: ${THEME_CHOICES.join(', ')}.`,
  view: `Use one of the badge views: ${BADGE_VIEWS.join(', ')}.`,
  value: `Keep the value under ${USER_STATE_MAX_BYTES} bytes.`,
  unreadable:
    'What is stored here was written by another version of the app and cannot be read by this one, so it is left as it is.',
} as const;

/** The value stored under each key. */
export interface UserStateValues {
  onboarding: OnboardingRecord;
  tours: ToursRecord;
  getting_started: GettingStartedRecord;
  look: LookRecord;
  badges: BadgesRecord;
}

/**
 * How GET /api/account/state answers a key whose row this build cannot read. The row is there, so
 * the key is not empty, but what it holds is unknown: the app opens no wizard on it and writes
 * nothing to it, and the tours it would hold are taken as this browser knows them.
 */
export const UNREADABLE = 'unreadable';

export type Unreadable = typeof UNREADABLE;

/**
 * What GET /api/account/state answers: every key, null where nothing is stored, UNREADABLE where
 * the row cannot be read.
 */
export type UserState = { [K in UserStateKey]: UserStateValues[K] | null | Unreadable };

/** `date` as SQLite's `datetime('now')` writes it: UTC, `YYYY-MM-DD HH:MM:SS`. */
export function sqliteDateTime(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

const isObject = (raw: unknown): raw is Record<string, unknown> =>
  raw !== null && typeof raw === 'object' && !Array.isArray(raw);

const isStep = (raw: unknown): raw is OnboardingStep =>
  typeof raw === 'string' && (ONBOARDING_STEPS as readonly string[]).includes(raw);

const isDecision = (raw: unknown): raw is OnboardingDecision =>
  typeof raw === 'string' && (ONBOARDING_DECISIONS as readonly string[]).includes(raw);

const isOutcome = (raw: unknown): raw is OnboardingOutcome => isDecision(raw) || raw === 'existing';

/** A short lowercase id: a tour's (frontend/src/core/spotlightStore.ts), a theme's or a view's. */
const SLUG = /^[a-z][a-z0-9-]{0,39}$/;

const isSlug = (raw: unknown): raw is string => typeof raw === 'string' && SLUG.test(raw);

const isTime = (raw: unknown): raw is string =>
  typeof raw === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw);

/** The later of two steps in the wizard's order; null only when both are. */
export function furthestStep(
  a: OnboardingStep | null,
  b: OnboardingStep | null
): OnboardingStep | null {
  if (a === null) return b;
  if (b === null) return a;
  return ONBOARDING_STEPS.indexOf(b) > ONBOARDING_STEPS.indexOf(a) ? b : a;
}

/**
 * Whether a record says the wizard is behind the account: it has a finish time. Completed, skipped
 * or migrated, or finished with an outcome this build does not know.
 */
export function onboardingFinished(record: OnboardingRecord | null): boolean {
  return typeof record?.finished_at === 'string';
}

/**
 * A stored onboarding record, or null when `raw` is not one. A step this build does not know (one
 * added or renamed by another build) reads as null, and the rest of the record is kept. So does an
 * outcome it does not know on a record with a finish time: the record reads as finished. An
 * outcome, known or not, with no finish time cannot be read.
 */
export function readOnboardingRecord(raw: unknown): OnboardingRecord | null {
  if (!isObject(raw)) return null;
  const { started_at, finished_at } = raw;
  const step = isStep(raw.step) ? raw.step : null;
  const outcome = isOutcome(raw.outcome) ? raw.outcome : null;
  if (started_at !== null && !isTime(started_at)) return null;
  if (finished_at !== null && !isTime(finished_at)) return null;
  if (finished_at === null && raw.outcome !== null) return null;
  return { step, started_at, finished_at, outcome };
}

/**
 * A stored tours record, or null when `raw` is not one. An id that is not well formed is dropped
 * and the others are kept, each once.
 */
export function readToursRecord(raw: unknown): ToursRecord | null {
  if (!isObject(raw) || !Array.isArray(raw.seen)) return null;
  return { seen: [...new Set(raw.seen.filter(isSlug))] };
}

/** A stored Getting started record, or null when `raw` is not one. */
export function readGettingStartedRecord(raw: unknown): GettingStartedRecord | null {
  if (!isObject(raw) || typeof raw.hidden !== 'boolean') return null;
  return { hidden: raw.hidden };
}

/** A stored look, or null when `raw` is not one. A theme this build does not know is kept. */
export function readLookRecord(raw: unknown): LookRecord | null {
  if (!isObject(raw) || !isSlug(raw.theme)) return null;
  return { theme: raw.theme };
}

/** A stored view of the badges, or null when `raw` is not one. One this build does not know is kept. */
export function readBadgesRecord(raw: unknown): BadgesRecord | null {
  if (!isObject(raw) || !isSlug(raw.view)) return null;
  return { view: raw.view };
}

/** The value stored under `key`, or null when there is none or it cannot be read. */
export function readUserStateValue<K extends UserStateKey>(
  key: K,
  raw: string | null
): UserStateValues[K] | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  switch (key) {
    case 'onboarding':
      return readOnboardingRecord(parsed) as UserStateValues[K] | null;
    case 'tours':
      return readToursRecord(parsed) as UserStateValues[K] | null;
    case 'getting_started':
      return readGettingStartedRecord(parsed) as UserStateValues[K] | null;
    case 'look':
      return readLookRecord(parsed) as UserStateValues[K] | null;
    case 'badges':
      return readBadgesRecord(parsed) as UserStateValues[K] | null;
    default:
      return null;
  }
}

/** A key's value as GET answers it, from the row's stored text (null when there is no row). */
export function answerUserStateValue<K extends UserStateKey>(
  key: K,
  raw: string | null
): UserStateValues[K] | null | Unreadable {
  if (raw === null) return null;
  return readUserStateValue(key, raw) ?? UNREADABLE;
}

/** What GET /api/account/state answers for an account's rows; a row under another key is left out. */
export function answerUserState(rows: ReadonlyArray<{ key: string; value: string }>): UserState {
  const state: UserState = {
    onboarding: null,
    tours: null,
    getting_started: null,
    look: null,
    badges: null,
  };
  for (const row of rows) {
    if (isUserStateKey(row.key)) {
      (state as Record<UserStateKey, unknown>)[row.key] = answerUserStateValue(row.key, row.value);
    }
  }
  return state;
}

/** One key of an answer: null when absent or null, UNREADABLE when there but not readable. */
function readAnswered<T>(raw: unknown, read: (value: unknown) => T | null): T | null | Unreadable {
  if (raw === undefined || raw === null) return null;
  return read(raw) ?? UNREADABLE;
}

/**
 * What `GET /api/account/state` answered, or null when the answer is not an object of keys. A
 * missing key reads as null, so a newer Worker's extra key is ignored. A key that holds something
 * this build cannot read, UNREADABLE or a value another build's Worker answered, reads as
 * UNREADABLE: unknown, never as nothing stored.
 */
export function readUserState(raw: unknown): UserState | null {
  if (!isObject(raw)) return null;
  return {
    onboarding: readAnswered(raw.onboarding, readOnboardingRecord),
    tours: readAnswered(raw.tours, readToursRecord),
    getting_started: readAnswered(raw.getting_started, readGettingStartedRecord),
    look: readAnswered(raw.look, readLookRecord),
    badges: readAnswered(raw.badges, readBadgesRecord),
  };
}

function mergeOnboarding(
  body: Record<string, unknown>,
  current: OnboardingRecord | null,
  now: string
): Checked<OnboardingRecord> {
  const hasStep = body.step !== undefined;
  const hasOutcome = body.outcome !== undefined;
  if (!hasStep && !hasOutcome)
    return { ok: false, fields: { onboarding: USER_STATE_MESSAGES.onboarding } };
  const fields: Record<string, string> = {};
  if (hasStep && !isStep(body.step)) fields.step = USER_STATE_MESSAGES.step;
  if (hasOutcome && !isDecision(body.outcome)) fields.outcome = USER_STATE_MESSAGES.outcome;
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  // Finished stays finished: the first finish is the one the measurement counts.
  if (current !== null && onboardingFinished(current)) return { ok: true, value: current };
  const step = hasStep ? (body.step as OnboardingStep) : null;
  const outcome = hasOutcome ? (body.outcome as OnboardingDecision) : null;
  return {
    ok: true,
    value: {
      step: furthestStep(current?.step ?? null, step),
      started_at: current === null ? now : current.started_at,
      finished_at: outcome === null ? null : now,
      outcome,
    },
  };
}

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/**
 * The value to store when `body` is written to `key` over `current`, or why not. `now` is the
 * server's time, in sqliteDateTime's format.
 */
export function checkUserStateWrite<K extends UserStateKey>(
  key: K,
  body: unknown,
  current: UserStateValues[K] | null,
  now: string
): Checked<UserStateValues[K]> {
  if (!isObject(body)) return { ok: false, fields: { body: USER_STATE_MESSAGES.body } };
  let checked: Checked<UserStateValues[UserStateKey]>;
  switch (key) {
    case 'onboarding':
      checked = mergeOnboarding(body, current as OnboardingRecord | null, now);
      break;
    case 'tours': {
      // Strict, unlike reading what is stored: a client sends only ids that are well formed.
      const sent =
        Array.isArray(body.seen) && body.seen.every(isSlug) ? readToursRecord(body) : null;
      const reset = body.reset === undefined ? false : body.reset;
      if (sent === null || typeof reset !== 'boolean') {
        const fields: Record<string, string> = {};
        if (sent === null) fields.seen = USER_STATE_MESSAGES.seen;
        if (typeof reset !== 'boolean') fields.reset = USER_STATE_MESSAGES.reset;
        checked = { ok: false, fields };
        break;
      }
      const kept = reset ? [] : ((current as ToursRecord | null)?.seen ?? []);
      checked = { ok: true, value: { seen: [...new Set([...kept, ...sent.seen])] } };
      break;
    }
    case 'getting_started': {
      const card = readGettingStartedRecord(body);
      const hidden =
        card !== null && (card.hidden || (current as GettingStartedRecord | null)?.hidden === true);
      checked = card
        ? { ok: true, value: { hidden } }
        : { ok: false, fields: { hidden: USER_STATE_MESSAGES.hidden } };
      break;
    }
    case 'look':
      checked = isThemeChoice(body.theme)
        ? { ok: true, value: { theme: body.theme } }
        : { ok: false, fields: { theme: USER_STATE_MESSAGES.theme } };
      break;
    case 'badges':
      checked = isBadgeView(body.view)
        ? { ok: true, value: { view: body.view } }
        : { ok: false, fields: { view: USER_STATE_MESSAGES.view } };
      break;
    default:
      return { ok: false, fields: { body: USER_STATE_MESSAGES.body } };
  }
  if (!checked.ok) return checked;
  if (byteLength(JSON.stringify(checked.value)) > USER_STATE_MAX_BYTES) {
    return { ok: false, fields: { value: USER_STATE_MESSAGES.value } };
  }
  return checked as Checked<UserStateValues[K]>;
}

/** What a write does to the row stored under its key (applyUserStateWrite). */
export type UserStateWrite<K extends UserStateKey> =
  /** Store `value`, or, when `changed` is false, leave the row as it is and answer `value`. */
  | { ok: true; value: UserStateValues[K]; changed: boolean }
  /** The body is refused: 400, a message for each field. */
  | { ok: false; fields: Record<string, string> }
  /** The stored row cannot be read by this build: it is left as it is, and the write refused. */
  | { ok: false; unreadable: true };

/**
 * What writing `body` to `key` does, given the row's stored text (null when there is none). The
 * write is merged over the stored value as read leniently; a row that cannot be read at all is
 * never replaced. When the merge changes nothing the row is left byte for byte, so a value this
 * build reads only in part (a newer step, an id it drops) is not rewritten on that account.
 */
export function applyUserStateWrite<K extends UserStateKey>(
  key: K,
  body: unknown,
  stored: string | null,
  now: string
): UserStateWrite<K> {
  const current = readUserStateValue(key, stored);
  if (stored !== null && current === null) return { ok: false, unreadable: true };
  const checked = checkUserStateWrite(key, body, current, now);
  if (!checked.ok) return checked;
  const changed = current === null || JSON.stringify(checked.value) !== JSON.stringify(current);
  return { ok: true, value: checked.value, changed };
}

/**
 * What a backup's row puts under `key` (worker/src/backup.ts restoreBackup), merged with what the
 * account holds now by the rules every write follows, so a restore takes nothing back: a finished
 * wizard stays finished and an unfinished one keeps the further step, a tour seen on either side
 * stays seen, a hidden card stays hidden, and a theme or a view of the badges chosen here stays the
 * one in use. A backup whose wizard was finished finishes an unfinished one here, so a move to a new
 * account does not show the wizard again.
 *
 * Null when the row is left as it is: the backup's value cannot be read, the stored row cannot be
 * read (it is never replaced, as applyUserStateWrite never replaces it), the account already holds
 * everything the backup does, or the merge would outgrow USER_STATE_MAX_BYTES. `restored` is the
 * stored text a backup carries, or the value itself.
 */
export function restoredUserStateValue<K extends UserStateKey>(
  key: K,
  stored: string | null,
  restored: unknown
): UserStateValues[K] | null {
  const current = readUserStateValue(key, stored);
  if (stored !== null && current === null) return null;
  const backup = readUserStateValue(
    key,
    typeof restored === 'string' ? restored : JSON.stringify(restored ?? null)
  );
  if (backup === null) return null;
  let merged: UserStateValues[UserStateKey];
  switch (key) {
    case 'onboarding': {
      const now = current as OnboardingRecord | null;
      const then = backup as OnboardingRecord;
      if (now !== null && onboardingFinished(now)) merged = now;
      else if (now === null || onboardingFinished(then)) merged = then;
      else merged = { ...now, step: furthestStep(now.step, then.step) };
      break;
    }
    case 'tours':
      merged = {
        seen: [
          ...new Set([
            ...((current as ToursRecord | null)?.seen ?? []),
            ...(backup as ToursRecord).seen,
          ]),
        ],
      };
      break;
    case 'getting_started':
      merged = {
        hidden:
          (current as GettingStartedRecord | null)?.hidden === true ||
          (backup as GettingStartedRecord).hidden,
      };
      break;
    case 'look':
      merged = (current as LookRecord | null) ?? (backup as LookRecord);
      break;
    case 'badges':
      merged = (current as BadgesRecord | null) ?? (backup as BadgesRecord);
      break;
    default:
      return null;
  }
  if (current !== null && JSON.stringify(merged) === JSON.stringify(current)) return null;
  if (byteLength(JSON.stringify(merged)) > USER_STATE_MAX_BYTES) return null;
  return merged as UserStateValues[K];
}
