/**
 * OnboardingWizard: the first-run setup, in the app's orbital language.
 *
 * Three counted steps and a finish, one job to a screen:
 *
 * 1. Space (`space`): the profile's name and base currency, and on a signed-in account the way to
 *    keep everything in this browser instead. Its second screen, About this space, asks where the
 *    person lives and who the space covers while the benchmarks they choose figures for are shown
 *    (core/guidanceGate.ts).
 * 2. Account (`account`): the main account, with its balance today.
 * 3. Statement (`import`): one bank statement, read and imported in a tap (FirstImport.tsx). The
 *    subscriptions it shows (`subscriptions`) come only after an import that brought transactions.
 *
 * Then Done (`done`), with what the profile now holds and the next steps it calls for.
 *
 * On a phone the panel is the whole screen, over the theme's ground: Back and Close in a header with
 * the progress between them, and one footer row, a quiet Skip where a step can be skipped and the
 * primary action under the thumb. On a wider screen it is a card with the same parts.
 *
 * Every step can wait. Close asks once, naming what is left; a step's Skip asks only when it would
 * drop something typed or chosen. Auto-opens via `maybeOfferOnboarding()`: signed in, for an
 * account whose setup record is not finished, at the step it reached; local-first, for a pristine
 * workspace, or for one with only the demo's example profiles right after a signed-in account chose
 * to keep its data in this browser (core/onboardingStore.ts). Settings and the tour menu run it
 * again.
 *
 * An example profile is never renamed into the person's space. Over one, the space step makes a
 * new profile and selects it, and asks whether the example profiles stay (localOnly.ts).
 */
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, untrack } from 'solid-js'
import { refreshAchievements, snapshot } from '../../core/achievementsStore'
import { createdRow } from '../../core/afterLostAnswer'
import { SAVED_NOT_SHOWN } from '../../core/afterLostAnswer.messages'
import { api, apiGet, apiPut, getLocalCurrency, showToast } from '../../core/api'
import { ApiError } from '../../core/apiError'
import {
  bumpProfileVersion,
  getProfiles,
  setCurrentProfile,
  setProfiles,
  useAppState,
} from '../../core/appStore'
import { showConfirm } from '../../core/confirmStore'
import { isExampleProfileName } from '../../core/demoMode'
import { loadAnswers, saveAnswers } from '../../core/guidanceAnswers'
import { benchmarksShown } from '../../core/guidanceGate'
import { moneyAccounts } from '../../core/moneyAccounts'
import { LOCAL_ONBOARDING_OWNER } from '../../core/onboardingFlag'
import {
  completeOnboarding,
  countProfileMadeAsDecided,
  firstSetupOfTheAccount,
  forgetOnboardingStatus,
  goToOnboardingStep,
  markLocalSetupPending,
  nextOnboardingStep,
  noteSetupAccount,
  noteSetupImport,
  onboardingOpen,
  onboardingStep,
  pauseOnboarding,
  prevOnboardingStep,
  setupSoFar,
  skipOnboarding,
} from '../../core/onboardingStore'
import { rememberTypedBalance, typedBalances } from '../../core/setupTypedBalances'
import { noteBaseCurrency } from '../../core/shownCurrency'
import { getStorageMode, setStorageMode } from '../../core/storage/storageFactory'
import { handFileToImport } from '../../features/import/importHandoff'
import { menuOpen } from '../../utils/dialogFocus'
import { localToday } from '../../utils/period'
import { Field, FormNotice } from '../form'
import { currentNextSteps, NextSteps } from '../GettingStarted'
import { SPACE_QUESTIONS_LEAD } from '../guidance/regionWords'
import { SpaceQuestions } from '../guidance/SpaceQuestions'
import choiceStyles from '../guidance/SpaceQuestions.module.css'
import { LogoMark } from '../Logo'
import { SubscriptionScanPanel } from '../SubscriptionScan'
import { SCAN } from '../SubscriptionScan.messages'
import { doneLine, holdsOf } from './doneLine'
import { counted, createFirstImport, FirstImportPanel } from './FirstImport'
import {
  accountHoldsData,
  EXAMPLES_CHOICE_LEGEND,
  EXAMPLES_NOT_READ,
  EXAMPLES_NOT_REMOVED,
  examplesChoiceNote,
  examplesKeptNote,
  leaveSelectionForLocalWorkspace,
  localOnlyQuestion,
  readLocalWorkspace,
  stopFirstWeekMails,
} from './localOnly'
import styles from './Onboarding.module.css'
import {
  blankAccount,
  createFirstAccountForm,
  createSpaceForm,
  spaceAnswerChanges,
} from './onboardingForms'
import { workBackTypedBalances } from './setupBalances'
import type { AnswerChanges, Answers } from '../../../../shared/guidance/answers'
import type { OrientationStep } from '../../../../shared/orientation'
import type { AchievementsSnapshot } from '../../core/achievementsStore'
import type { AccountType } from '../../types/models'
import type { ProfileHolds } from './doneLine'
import type { LocalWorkspace, ProfileCounts } from './localOnly'
import type { CreatedAccount } from './onboardingForms'

/** The counted steps: Space, Account, Statement. Done is not one of them. */
const COUNTED_STEPS = 3

/** The progress ring: a 24 px glyph in the header, filled by the step's share of the three. */
const RING_R = 9
const RING_C = 2 * Math.PI * RING_R

const ACCOUNT_TYPE_LABELS: { value: AccountType; label: string }[] = [
  { value: 'giro', label: 'Giro / Checking' },
  { value: 'savings', label: 'Savings' },
  { value: 'ib', label: 'Investment' },
  { value: 'cash', label: 'Cash' },
  { value: 'credit', label: 'Credit Card' },
]

const CURRENCIES = ['EUR', 'USD', 'GBP', 'JPY', 'CAD']

/** Decorative orbit field behind the panel: dotted rings + drifting tokens. */
function OrbitBackdrop() {
  return (
    <svg
      class={styles.backdrop}
      viewBox="0 0 1000 1000"
      aria-hidden="true"
      data-test-id="onboarding-backdrop"
    >
      <defs>
        <radialGradient id="onb-core" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stop-color="var(--primary)" stop-opacity="0.35" />
          <stop offset="1" stop-color="var(--primary)" stop-opacity="0" />
        </radialGradient>
      </defs>
      <circle cx="500" cy="500" r="150" fill="url(#onb-core)" />
      <circle class={styles.ring} cx="500" cy="500" r="240" stroke-dasharray="1 7" />
      <circle class={styles.ring} cx="500" cy="500" r="340" stroke-dasharray="1 9" />
      <circle class={styles.ring} cx="500" cy="500" r="450" stroke-dasharray="1 11" />
      <g class={styles.orbitSlow}>
        <circle class={styles.token} cx="500" cy="260" r="7" />
      </g>
      <g class={styles.orbitMid}>
        <circle class={styles.token} cx="500" cy="160" r="5" />
        <circle class={styles.tokenFaint} cx="840" cy="500" r="4" />
      </g>
      <g class={styles.orbitFast}>
        <circle class={styles.tokenWarm} cx="500" cy="50" r="6" />
      </g>
    </svg>
  )
}

/** Feather-style glyphs (24 x 24, 2 px stroke). */
const glyph = {
  back: (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M15 18l-6-6 6-6" />
    </svg>
  ),
  close: (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  ),
  device: (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <rect x="7" y="2" width="10" height="20" rx="2" />
      <path d="M11 18h2" />
    </svg>
  ),
}

/** What the space step says when the space is saved and its answers are not. */
export const SPACE_ANSWERS_NOT_SAVED =
  "Your space is saved, but your answers didn't save. You can give them in Settings, under About this space."

/**
 * What Close asks, by where setup is: what is still to do, and where setup runs again. On the
 * subscriptions, `imported` says whether a statement went in on this visit: setup can also reopen
 * there from an earlier one, with nothing imported since it opened.
 */
export function leaveSetupQuestion(
  step: string,
  screen: 'name' | 'about',
  imported = false
): string {
  switch (step) {
    case 'account':
      return 'Leave setup? Your main account and a statement can wait. Settings can run setup again.'
    case 'import':
      return 'Leave setup? Your statement can wait: the Import page takes one any time, and Settings can run setup again.'
    case 'subscriptions':
      return imported
        ? 'Leave setup? Your import is saved, and Bills can scan for subscriptions any time.'
        : 'Leave setup? Bills can scan your transactions for subscriptions any time, and Settings can run setup again.'
    default:
      return screen === 'about'
        ? 'Leave setup? Your main account and a statement can wait. Settings can run setup again.'
        : 'Leave setup? Your space, your main account and a statement can all wait. Settings can run setup again.'
  }
}

export interface OnboardingWizardProps {
  /**
   * App's one way of choosing profiles: the first id becomes where writes land, the list is the
   * household, and the header and the sidebar's selection move with them.
   */
  selectProfiles: (ids: number[]) => void
}

/** One footer action. `skip` is the quiet button before the primary, where a step can wait. */
interface FooterAction {
  label: string
  run: () => void
  disabled: boolean
  /** The action is running: the button shows a spinner and this label. */
  busy?: string | false
  /** Defaults to onboarding-next, or onboarding-finish on Done. */
  testId?: string
  skip?: { label: string; run: () => void; disabled?: boolean; testId: string }
}

export function OnboardingWizard(props: OnboardingWizardProps) {
  const state = useAppState()

  // ---- what this visit did, for Done's summary ----
  // What setup imported is the store's (setupSoFar): the wizard closes while setup waits on the
  // Import page and opens anew, and the page's imports meanwhile count as setup's own.
  const [createdAccounts, setCreatedAccounts] = createSignal<
    (CreatedAccount & { type: AccountType })[]
  >([])
  const [subsAdded, setSubsAdded] = createSignal(0)

  // ---- step: your space ----
  // Two screens: the name and currency, then About this space while the benchmarks gate shows it.
  const [spaceScreen, setSpaceScreen] = createSignal<'name' | 'about'>('name')
  // Where the person lives and who the space covers (guidance.md 5.5): the answers the record
  // holds, and the ones chosen on this visit to the screen, which are what it saves. Both can be
  // left unanswered. The production build asks neither until the benchmarks they choose figures
  // for are shown (core/guidanceGate.ts), and saves no answer.
  const [storedAnswers, setStoredAnswers] = createSignal<Answers>({})
  const [chosenAnswers, setChosenAnswers] = createSignal<AnswerChanges>({})
  const [savingAnswers, setSavingAnswers] = createSignal(false)
  const spaceAnswers = (): Answers => ({ ...storedAnswers(), ...chosenAnswers() }) as Answers

  // A local workspace may hold the demo's example profiles. Setup over one of them makes the
  // person's space as a new profile, never by renaming the example, and asks whether they stay:
  // removed by default, so the dashboard setup ends on is the person's own and nothing else.
  // Accounts never hold example profiles.
  /** The local database's own say on which profiles are examples, loaded when it is needed. */
  const localExampleIds = async () =>
    new Set(await (await import('../../core/storage/idb')).exampleProfileIds())
  /** The profiles named after an example: what the choice is about. */
  const namedExamples = () =>
    getStorageMode() === 'serverless'
      ? state.profiles.filter((p) => isExampleProfileName(p.name))
      : []
  const overExample = () =>
    getStorageMode() === 'serverless' && isExampleProfileName(state.currentProfile?.name)
  // Which of them the local database counts as examples, read when setup is over one: the choice
  // names only those, and says which others stay. Until it is read, it names them all.
  const [ruleExampleIds, setRuleExampleIds] = createSignal<ReadonlySet<number> | 'failed' | null>(
    null
  )
  createEffect(
    on(overExample, (over) => {
      if (!over) return
      localExampleIds().then(setRuleExampleIds, () => setRuleExampleIds('failed'))
    })
  )
  /** The examples removing them deletes. */
  const exampleProfiles = () => {
    const ids = ruleExampleIds()
    if (ids === 'failed') return []
    return ids === null ? namedExamples() : namedExamples().filter((p) => ids.has(p.id))
  }
  /** Profiles named after an example that stay, as the person's. */
  const keptExamples = () => {
    const ids = ruleExampleIds()
    return ids instanceof Set ? namedExamples().filter((p) => !ids.has(p.id)) : []
  }
  const [examplesChoice, setExamplesChoice] = createSignal<'remove' | 'keep'>('remove')

  /**
   * Remove the example profiles, each with everything in it, through the path the Danger Zone
   * uses. The space is made and selected by now: one that will not go stays, and the toast says
   * where to remove it, while setup goes on.
   */
  const removeExamples = async (named: readonly { id: number; name: string }[]) => {
    // The name only offers them: what goes is what the local database counts as an example
    // (exampleProfiles.ts), so a profile the person named after one is never deleted.
    let examples: Array<{ id: number; name: string }>
    try {
      const ids = await localExampleIds()
      examples = named.filter((p) => ids.has(p.id))
    } catch {
      // The database's chunk did not load: none is removed, and the person is told.
      showToast(EXAMPLES_NOT_READ, 'warning')
      return
    }
    const removed = new Set<number>()
    for (const example of examples) {
      try {
        await api.deleteProfile(example.id)
        removed.add(example.id)
      } catch {
        // Said once, below, for every one that stayed.
      }
    }
    if (removed.size > 0) {
      setProfiles(getProfiles().filter((p) => !removed.has(p.id)))
      bumpProfileVersion()
    }
    if (removed.size < examples.length) showToast(EXAMPLES_NOT_REMOVED, 'warning')
  }

  // What it checks and says is onboardingForms.ts; a refused name is said under the name.
  const spaceForm = createSpaceForm({
    // Over an example, the name is checked as a new profile's: the example keeps its own.
    current: () => (overExample() ? null : state.currentProfile),
    save: async ({ name, currency }) => {
      // On the profile, not only in this browser: the next device shows it from the profile.
      const saveCurrency = async () => {
        await apiPut('/api/settings', { currency })
        noteBaseCurrency(currency)
      }
      const current = state.currentProfile
      if (current && !overExample()) {
        await saveCurrency()
        if (current.name !== name) {
          await api.updateProfile(current.id, name)
          setCurrentProfile({ ...current, name })
          setProfiles(getProfiles().map((p) => (p.id === current.id ? { ...p, name } : p)))
          bumpProfileVersion()
        }
      } else {
        // Truly empty workspace (no profile at all), or one whose profile is an example: create
        // and select one, through App's one way of choosing profiles, as a profile created from
        // the sidebar is. This used to write the two storage keys itself and leave App's copy of
        // the selection on the old one, which the next close of the sidebar dropdown wrote back.
        // Over the examples, they go only once the space is made and selected.
        const leaving =
          current && examplesChoice() === 'remove'
            ? exampleProfiles().map((p) => ({ id: p.id, name: p.name }))
            : []
        // Saved with its answer lost, the space is found again by name (afterLostAnswer.ts): an id
        // that is not there is never selected.
        const created = await createdRow(
          await api.createProfile(name),
          () => api.getProfiles(),
          (p) => p.name === name
        )
        if (created === null) throw new ApiError(0, SAVED_NOT_SHOWN.space({ name }))
        setProfiles([...getProfiles().filter((p) => p.id !== created.id), created])
        props.selectProfiles([created.id])
        if (leaving.length > 0) await removeExamples(leaving)
        await saveCurrency()
      }
      // The marker stays until setup is finished or left: a reload from here on opens setup
      // again at the step it reached (review M7).
    },
    onSaved: () => {
      if (benchmarksShown()) setSpaceScreen('about')
      else nextOnboardingStep()
    },
  })

  // Saved for the profile the app now writes to, as every other write of setup is. The space is
  // saved by now, so a failure here does not hold setup: it says so and moves on, and the answers
  // can be given in Settings. Kept as chosen, they show if the person comes back to the screen,
  // whose save tries them again.
  const saveAnswersAndContinue = async () => {
    if (savingAnswers()) return
    setSavingAnswers(true)
    try {
      setStoredAnswers(await saveAnswers(spaceAnswerChanges(chosenAnswers())))
      setChosenAnswers({})
    } catch {
      showToast(SPACE_ANSWERS_NOT_SAVED, 'warning')
    } finally {
      setSavingAnswers(false)
    }
    if (onboardingOpen() && onboardingStep() === 'space') nextOnboardingStep()
  }

  // ---- step: your main account ----
  // What the profile ALREADY has: a wizard run again must recognise existing accounts instead of
  // pitching "your main account" at a five-account user.
  const [profileAccounts, setProfileAccounts] = createSignal<
    { id: number; name: string; currency?: string | null; balance?: number | null }[]
  >([])
  const [accountsLoaded, setAccountsLoaded] = createSignal(false)

  const refreshProfileAccounts = async () => {
    try {
      const list = await apiGet<
        {
          id: number
          name: string
          type?: string
          currency?: string | null
          balance?: number | null
        }[]
      >('/api/accounts')
      // The accounts money moves through: setup's main account is never a home or a car.
      setProfileAccounts(Array.isArray(list) ? moneyAccounts(list) : [])
    } catch {
      // Keep whatever we had; the step still works, just without the list.
    } finally {
      setAccountsLoaded(true)
    }
  }

  /**
   * Whether the signed-in account holds an account, a transaction or a budget in any profile, as
   * the Worker counts them each time the space step opens (accountHoldsData). The switch leaves
   * that data on the Worker and reloads into a local workspace that shows none of it, until
   * Settings switches back, so it is offered only while the account holds nothing: not on "Run
   * setup again" over an account with data, nor once setup has put something in it. Null from the
   * moment it is asked until the Worker answers, and while it cannot; the latest answer counts.
   */
  const [accountHolds, setAccountHolds] = createSignal<boolean | null>(null)
  let holdsAsked = 0
  const readAccountHolds = async () => {
    const asked = ++holdsAsked
    setAccountHolds(null)
    let holds: boolean | null
    try {
      const list = await apiGet<ProfileCounts[]>('/api/profiles')
      holds = Array.isArray(list) ? accountHoldsData(list) : null
    } catch {
      holds = null
    }
    if (asked === holdsAsked) setAccountHolds(holds)
  }
  /** Offered signed in, over an account the Worker has just said holds nothing. */
  const offerLocalOnly = () => getStorageMode() === 'self-hosted' && accountHolds() === false

  // What it checks and says is onboardingForms.ts; a refusal is said under its field, or in the
  // step's notice when no field is the reason. Adding the account is the step's one action: the
  // next screen says it worked, so there is no toast.
  const accountForm = createFirstAccountForm({
    onCreated: async (account) => {
      setCreatedAccounts((prev) => [...prev, { ...account, type: account.type as AccountType }])
      noteSetupAccount(account)
      // What the bank shows now, kept for the statements to come (review M2).
      if (account.typed && account.id !== null) {
        rememberTypedBalance({ id: account.id, figure: account.balance, asOf: localToday() })
      }
      bumpProfileVersion()
      await refreshProfileAccounts()
      if (onboardingOpen() && onboardingStep() === 'account') nextOnboardingStep()
    },
  })

  /** Skip asks only when it would drop what was typed. */
  const skipAccount = async () => {
    const typed = accountForm.values.name.trim() !== '' || accountForm.values.balance.trim() !== ''
    if (typed) {
      const sure = await showConfirm('Leave this account out? What you typed is not saved.', {
        confirmText: 'Leave it out',
        cancelText: 'Keep it',
      })
      if (!sure) return
      accountForm.reset(blankAccount(accountForm.values.currency))
    }
    nextOnboardingStep()
  }

  // ---- step: a statement ----
  const firstImport = createFirstImport({
    preferredAccount: () => {
      const made = createdAccounts().at(-1)
      return setupSoFar().main ?? (made ? { id: made.id, name: made.name } : null)
    },
    soFar: setupSoFar,
    onImported: (summary) => {
      // Totals add up across statements and visits: "Bring in another statement" keeps the
      // earlier ones, and so does a wizard opened again after waiting on the Import page.
      noteSetupImport({
        imported: summary.imported,
        createdAccounts: summary.createdAccounts,
        statements: summary.statements,
        into: firstImport.importedInto() ?? undefined,
      })
      // "Balance today" is what the bank shows now (review M2): the accounts this visit made with
      // one typed read it again, with the statement worked back from it.
      if (summary.imported > 0) {
        void workBackTypedBalances(typedBalances()).catch((err: unknown) => {
          console.error('Could not set the balance today after the statement:', err)
          showToast("Couldn't set your account's balance today. Accounts can set it.", 'warning')
        })
      }
      // On to what the import made possible. With nothing new, the step says so and stays; so it
      // does with a file it set aside, for the way to Import on that file's card.
      if (summary.imported > 0 && firstImport.setAside().length === 0) {
        goToOnboardingStep('subscriptions')
      }
    },
  })
  const importFlow = firstImport.flow
  let importInitialized = false

  /** Past the statement: its subscriptions when an import brought transactions in, else Done. */
  const afterStatement = () => {
    goToOnboardingStep(setupSoFar().imported > 0 ? 'subscriptions' : 'done')
  }

  /** Skip, with a statement ready: it asks, since the files would be dropped. */
  const skipStatement = async () => {
    if (firstImport.state() === 'ready') {
      const ready = firstImport.files().filter((one) => firstImport.stateOf(one) === 'ready')
      const sure = await showConfirm(
        ready.length > 1
          ? `Leave these ${ready.length} statements out? Nothing from them is imported. The Import page can bring them in later.`
          : 'Leave this statement out? Nothing from it is imported. The Import page can bring it in later.',
        ready.length > 1
          ? { confirmText: 'Leave them out', cancelText: 'Keep them' }
          : { confirmText: 'Leave it out', cancelText: 'Keep it' }
      )
      if (!sure) return
    }
    firstImport.clear()
    afterStatement()
  }

  /**
   * The way out for a file this step cannot import: Import opens with it, and setup waits there
   * (onboardingStore.ts, pauseOnboarding) until Back to setup brings it back, at the subscriptions
   * in what came in. It used to finish setup, and left no way back to the subscriptions or Done.
   */
  const openInImport = (file?: File) => {
    const handed = firstImport.handOver(file)
    if (!handed) return
    // The balances typed here go with the file, for its import on the Import page to work back
    // from, as setup's own import would have (M2).
    handFileToImport(handed.file, handed.tab, typedBalances())
    pauseOnboarding()
    window.location.hash = 'import'
  }

  // ---- step: subscriptions ----
  const [subScan, setSubScan] = createSignal<{
    chosenCount: () => number
    submitting: () => boolean
    addSelected: () => Promise<number>
    found: () => number | null
  } | null>(null)

  // ---- step: done, with the next steps from what the profile now holds ----
  const [nextUp, setNextUp] = createSignal<OrientationStep[]>([])
  /**
   * What the done line counts (doneLine.ts, review M20): the rows of the evaluation the step runs,
   * which are the profile's as both runtimes hold them, or, when that evaluation fails, what this
   * visit made. Nothing until the evaluation has answered.
   */
  const [counting, setCounting] = createSignal<AchievementsSnapshot | 'visit' | null>(null)
  const loadNextSteps = async () => {
    setNextUp([])
    setCounting(null)
    // Evaluated now rather than after the usual pause, so the steps count what was just imported.
    const evaluated = await refreshAchievements().then(
      () => true,
      () => false
    )
    if (!onboardingOpen() || onboardingStep() !== 'done') return
    setNextUp(currentNextSteps())
    // A failed evaluation leaves an earlier one in place, from before this visit's import, say.
    const snap = snapshot()
    setCounting(evaluated && snap !== null ? snap : 'visit')
  }

  const accountsHeld = () =>
    Math.max(
      profileAccounts().length,
      createdAccounts().length + setupSoFar().createdAccounts.length
    )

  /** "Personal Profile has 1 account, 69 transactions and 1 regular payment tracked on Bills." */
  const doneSummary = () => {
    const from = counting()
    if (from === null) return ''
    const holds: ProfileHolds =
      from === 'visit'
        ? {
            accounts: accountsHeld(),
            transactions: setupSoFar().imported,
            bills: subsAdded(),
          }
        : holdsOf(from, accountsHeld())
    return doneLine(state.currentProfile?.name ?? 'Your space', holds)
  }

  const finish = () => {
    completeOnboarding()
    window.location.hash = 'dashboard'
  }

  // Seed per-step state when the wizard opens or moves.
  createEffect(() => {
    if (!onboardingOpen()) return
    const step = onboardingStep()
    // Untracked: a form is seeded when its step opens, not again as it is typed in or saved. A
    // rename that re-ran this reset the form while it saved, and the step never moved on; the
    // name typed in reset the currency chosen.
    if (step === 'space') {
      // Signed in, whether the account holds anything decides whether local-only is offered.
      if (getStorageMode() === 'self-hosted') void readAccountHolds()
      untrack(() => {
        // An example's name is not offered for the person's space.
        const named = overExample() ? undefined : state.currentProfile?.name
        spaceForm.reset({
          name: spaceForm.values.name || (named ?? 'Personal Profile'),
          currency: getLocalCurrency(),
        })
        setChosenAnswers({})
        // Asked again when the step opens again: what the record holds now. A workspace with no
        // profile yet holds none, and nor does a space made over an example: the answers shown
        // are the example's, while the save goes to the new profile, which has none.
        if (state.currentProfile && benchmarksShown() && !overExample()) {
          loadAnswers()
            .then(setStoredAnswers)
            .catch(() => setStoredAnswers({}))
        } else {
          setStoredAnswers({})
        }
      })
    }
    if (step === 'account') {
      untrack(() => accountForm.set('currency', spaceForm.values.currency))
      void refreshProfileAccounts()
    }
    if (step === 'import') {
      if (!importInitialized) {
        importInitialized = true
        importFlow.init()
      } else {
        // Accounts created on the step before (or on a back-and-forth) must be ones "Goes into"
        // can offer.
        void importFlow.loadBankAccounts()
        importFlow.reloadBankRulesIfProfileChanged()
      }
    }
    if (step === 'done') {
      // The summary counts what's really on the profile (imports can create accounts too), not
      // just what this visit's form made.
      void refreshProfileAccounts()
      void untrack(loadNextSteps)
    }
  })

  // Guarded so hammering Escape can't stack confirm dialogs.
  let leavePromptOpen = false
  const requestLeave = async () => {
    if (leavePromptOpen) return
    leavePromptOpen = true
    try {
      const imported = setupSoFar().imported > 0
      const sure = await showConfirm(
        leaveSetupQuestion(onboardingStep(), spaceScreen(), imported),
        {
          confirmText: 'Leave setup',
          cancelText: 'Stay',
        }
      )
      if (sure) skipOnboarding()
    } finally {
      leavePromptOpen = false
    }
  }

  // Escape asks to leave, as Close does. On Done there is nothing left: it finishes.
  const handleKeydown = (e: KeyboardEvent) => {
    if (!onboardingOpen()) return
    if (e.key === 'Escape') {
      // A find's menu, open over the setup, shuts first, whichever of the two hears the key first.
      if (e.defaultPrevented || menuOpen()) return
      e.preventDefault()
      if (onboardingStep() === 'done') completeOnboarding()
      else void requestLeave()
    }
  }
  document.addEventListener('keydown', handleKeydown)
  onCleanup(() => {
    document.removeEventListener('keydown', handleKeydown)
  })

  let panelRef: HTMLDivElement | undefined
  createEffect(() => {
    if (onboardingOpen()) panelRef?.focus()
  })

  /** Which of the three counted steps this is: none on Done. */
  const stepNumber = createMemo((): number | null => {
    switch (onboardingStep()) {
      case 'account':
        return 2
      case 'import':
      case 'subscriptions':
        return 3
      case 'done':
        return null
      default:
        return 1
    }
  })

  /** The import is running: nothing may move setup on until it settles. */
  const holding = () => onboardingStep() === 'import' && importFlow.loading()

  /** Back, where there is somewhere to go back to. */
  const backAction = (): (() => void) | null => {
    switch (onboardingStep()) {
      case 'space':
      case 'welcome':
        return spaceScreen() === 'about' ? () => setSpaceScreen('name') : null
      case 'account':
        return () => {
          setSpaceScreen(benchmarksShown() ? 'about' : 'name')
          prevOnboardingStep()
        }
      case 'import':
      case 'subscriptions':
        return () => {
          prevOnboardingStep()
        }
      default:
        return null
    }
  }

  // ---- the scrollable middle ----
  let bodyEl: HTMLDivElement | undefined

  // Whether the step goes on below what shows: the middle's bottom then fades out. Read on scroll,
  // and whenever the middle or the step in it changes size. The step ends where the middle's bottom
  // padding starts: stopped inside that padding, nothing is left below, and a fade there would only
  // dim the last row. Scrolled down at all, the top fades too.
  const [moreBelow, setMoreBelow] = createSignal(false)
  const [moreAbove, setMoreAbove] = createSignal(false)
  const readMoreBelow = () => {
    if (!bodyEl) return
    const padding = parseFloat(window.getComputedStyle(bodyEl).paddingBottom) || 0
    const contentEnd = bodyEl.scrollHeight - padding
    setMoreBelow(bodyEl.scrollTop + bodyEl.clientHeight < contentEnd - 0.5)
    setMoreAbove(bodyEl.scrollTop > 0.5)
  }
  if (typeof ResizeObserver !== 'undefined') {
    const sizes = new ResizeObserver(readMoreBelow)
    createEffect(() => {
      if (!onboardingOpen()) return
      onboardingStep()
      spaceScreen()
      sizes.disconnect()
      if (!bodyEl) return
      sizes.observe(bodyEl)
      if (bodyEl.firstElementChild) sizes.observe(bodyEl.firstElementChild)
      readMoreBelow()
    })
    onCleanup(() => {
      sizes.disconnect()
    })
  }

  // A new screen opens at its top, not at the scroll position the last one was left at, and focus
  // moves to its heading, so a screen reader announces it and Tab starts from there. At once, not
  // smooth: the old screen's content is already gone. Not on open, where the panel takes focus.
  createEffect(
    on(
      [onboardingStep, spaceScreen],
      () => {
        if (!onboardingOpen() || !bodyEl) return
        bodyEl.scrollTop = 0
        bodyEl.querySelector<HTMLElement>('[data-step-heading]')?.focus({ preventScroll: true })
      },
      { defer: true }
    )
  )

  // Local-only, offered to a signed-in account on the first screen, before anything is saved to
  // it: the switch reloads into this browser's local workspace, so later it would leave the space
  // and the account behind in the cloud. What that workspace holds decides what the confirm says,
  // so it is read first, without changing anything in it (localOnly.ts): nothing (a fresh local
  // workspace, which opens this wizard as the E2E zero-state helper's does), only the demo's
  // example profiles (setup opens on the space over them, and asks whether they stay), or
  // profiles of the person's own (carried on with).
  //
  // The account stays, so its first-week mails are turned off before the switch, while the app
  // still talks to the Worker (3 Nov review A3); the switch goes ahead whatever the answer. The
  // question calls the account empty on its first setup, and says it stays as it is on "Run setup
  // again" (over an account that holds nothing, the only one it is offered to).
  const chooseLocalOnly = async () => {
    const found = await readLocalWorkspace().catch((): LocalWorkspace => ({ kind: 'unknown' }))
    const accountEmpty =
      firstSetupOfTheAccount() && createdAccounts().length === 0 && profileAccounts().length === 0
    const question = localOnlyQuestion(found, accountEmpty)
    const sure = await showConfirm(question.lines, {
      title: question.title,
      confirmText: 'Keep it here',
      cancelText: 'Cancel',
    })
    if (!sure) return
    await stopFirstWeekMails()
    try {
      // The example seed never runs into a workspace the person chose: an empty one stays empty.
      localStorage.setItem('finance_had_profiles', '1')
      // The account's selection means nothing against the local DB: the oldest profile of the
      // person's own where there is one, else none, for App to pick (localOnly.ts).
      leaveSelectionForLocalWorkspace(found)
      if (found.kind === 'own') {
        // The confirm says they carry on with their profiles: those count as a decision taken,
        // so setup does not open over them after the reload, empty or not.
        countProfileMadeAsDecided(LOCAL_ONBOARDING_OWNER)
      } else {
        // A relaunched wizard may carry a completed/skipped flag; a fresh local workspace should
        // offer setup again, and setup opens on the space after the reload
        // (onboardingStore.ts, whereToOfferOnboarding).
        forgetOnboardingStatus('local')
        markLocalSetupPending()
      }
    } catch {
      // Non-fatal: worst case the first init seeds the demo profiles.
    }
    setStorageMode('serverless')
    window.location.reload()
  }

  // ---- step bodies ----

  const nameScreen = () => (
    <div class={styles.step} data-test-id="onboarding-step-space">
      <h1 class={`${styles.title} ${styles.welcomeTitle}`} tabindex="-1" data-step-heading>
        Welcome to Token Circles
      </h1>
      <p class={styles.lead}>
        Three steps: your space, your main account and a statement. Each one can wait.
      </p>
      {/* Enter in the name continues, as the footer's Continue does. */}
      <form class={styles.stack} {...spaceForm.attrs} data-test-id="onboarding-space-form">
        <FormNotice form={spaceForm} testId="onboarding-space-notice" />
        <Field
          form={spaceForm}
          name="name"
          label="Profile name"
          class={styles.field}
          labelClass={styles.fieldLabel}
          // Setup says "space"; the menu lists it as a profile (review M20).
          hint="It shows as a profile in the menu."
          hintClass={styles.hint}
        >
          {(control) => (
            <input
              {...control}
              class={styles.input}
              data-test-id="onboarding-profile-name"
              value={spaceForm.values.name}
              maxlength={60}
              autocomplete="off"
              // Select the prefilled default on focus: typing replaces it outright, an arrow key
              // keeps it and positions the caret for a tweak.
              onFocus={(e) => {
                e.currentTarget.select()
              }}
              onInput={(e) => spaceForm.set('name', e.currentTarget.value)}
            />
          )}
        </Field>
        <Field
          form={spaceForm}
          name="currency"
          label="Base currency"
          class={styles.field}
          labelClass={styles.fieldLabel}
          hint="Your accounts, totals and charts use it."
          hintClass={styles.hint}
        >
          {(control) => (
            <select
              {...control}
              class={styles.input}
              data-test-id="onboarding-currency"
              value={spaceForm.values.currency}
              onInput={(e) => spaceForm.set('currency', e.currentTarget.value)}
            >
              <For each={CURRENCIES}>
                {(c) => (
                  <option value={c} selected={c === spaceForm.values.currency}>
                    {c}
                  </option>
                )}
              </For>
            </select>
          )}
        </Field>
        <Show when={overExample() && namedExamples().length > 0}>
          <fieldset class={choiceStyles.question} data-test-id="onboarding-examples-choice">
            <legend class={choiceStyles.legend}>{EXAMPLES_CHOICE_LEGEND}</legend>
            <Show when={ruleExampleIds() === 'failed'}>
              <p class={choiceStyles.note} data-test-id="onboarding-examples-failed">
                {EXAMPLES_NOT_READ}
              </p>
            </Show>
            <Show when={exampleProfiles().length > 0}>
              <div class={choiceStyles.chips}>
                <For each={['remove', 'keep'] as const}>
                  {(choice) => (
                    <label class={choiceStyles.chip} data-test-id={`onboarding-examples-${choice}`}>
                      <input
                        type="radio"
                        class={choiceStyles.radio}
                        name="onboarding-examples"
                        value={choice}
                        checked={examplesChoice() === choice}
                        disabled={spaceForm.submitting()}
                        onChange={() => setExamplesChoice(choice)}
                      />
                      <span>
                        {`${choice === 'remove' ? 'Remove' : 'Keep'} ${exampleProfiles().length === 1 ? 'it' : 'them'}`}
                      </span>
                    </label>
                  )}
                </For>
              </div>
              <p class={choiceStyles.note} data-test-id="onboarding-examples-note">
                {examplesChoiceNote(
                  examplesChoice(),
                  exampleProfiles().map((p) => p.name)
                )}
              </p>
            </Show>
            <Show when={keptExamples().length > 0}>
              <p class={choiceStyles.note} data-test-id="onboarding-examples-kept">
                {examplesKeptNote(keptExamples().map((p) => p.name))}
              </p>
            </Show>
          </fieldset>
        </Show>
        <Show when={offerLocalOnly()}>
          <button
            type="button"
            class={styles.linkBtn}
            data-test-id="onboarding-local-only"
            onClick={() => void chooseLocalOnly()}
          >
            {glyph.device}
            Keep my data in this browser only
          </button>
        </Show>
      </form>
    </div>
  )

  const aboutScreen = () => (
    <div class={styles.step} data-test-id="onboarding-step-about">
      <h2 class={styles.title} tabindex="-1" data-step-heading>
        About this space
      </h2>
      <p class={styles.lead} data-test-id="onboarding-space-questions-lead">
        {SPACE_QUESTIONS_LEAD}
      </p>
      <div class={styles.stack}>
        <SpaceQuestions
          idPrefix="onboarding-space"
          answers={spaceAnswers()}
          disabled={savingAnswers()}
          compact
          onChoose={(changes) => setChosenAnswers((chosen) => ({ ...chosen, ...changes }))}
        />
      </div>
    </div>
  )

  const accountStep = () => (
    <div class={styles.step} data-test-id="onboarding-step-account">
      <Show
        when={profileAccounts().length === 0}
        fallback={
          <>
            <h2 class={styles.title} tabindex="-1" data-step-heading>
              Your accounts
            </h2>
            <p class={styles.lead}>
              {`You have ${counted(profileAccounts().length, 'account')}. Add another here, or skip.`}
            </p>
            <div class={styles.chips}>
              <For each={profileAccounts()}>
                {(a) => (
                  <span class={styles.chip} data-test-id="onboarding-account-chip">
                    <span class={styles.chipDot} />
                    {a.name}
                    <Show when={a.currency}>
                      <span class={styles.chipMeta}>{a.currency}</span>
                    </Show>
                  </span>
                )}
              </For>
            </div>
          </>
        }
      >
        <h2 class={styles.title} tabindex="-1" data-step-heading>
          Add your main account
        </h2>
        <p class={styles.lead}>The one you pay from most. Add the rest from Accounts later.</p>
      </Show>
      <form
        class={styles.stack}
        {...accountForm.attrs}
        data-test-id="onboarding-account-form"
        // Two text fields stop the browser's own Enter-to-submit: Enter adds the account, as the
        // footer's Add account does.
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
            e.preventDefault()
            void accountForm.submit()
          }
        }}
      >
        <FormNotice form={accountForm} testId="onboarding-account-notice" />
        <Field
          form={accountForm}
          name="name"
          label="Account name"
          class={styles.field}
          labelClass={styles.fieldLabel}
        >
          {(control) => (
            <input
              {...control}
              class={styles.input}
              data-test-id="onboarding-account-name"
              placeholder="e.g. Main checking"
              autocomplete="off"
              value={accountForm.values.name}
              onInput={(e) => accountForm.set('name', e.currentTarget.value)}
            />
          )}
        </Field>
        <Field
          form={accountForm}
          name="type"
          label="Type"
          class={styles.field}
          labelClass={styles.fieldLabel}
        >
          {(control) => (
            <select
              {...control}
              class={styles.input}
              data-test-id="onboarding-account-type"
              value={accountForm.values.type}
              onInput={(e) => accountForm.set('type', e.currentTarget.value)}
            >
              <For each={ACCOUNT_TYPE_LABELS}>
                {(t) => (
                  <option value={t.value} selected={t.value === accountForm.values.type}>
                    {t.label}
                  </option>
                )}
              </For>
            </select>
          )}
        </Field>
        <Field
          form={accountForm}
          name="balance"
          label="Balance today"
          class={styles.field}
          labelClass={styles.fieldLabel}
          hint="What your bank shows now. Entries you import here are worked back from it."
          hintClass={styles.hint}
        >
          {(control) => (
            <div class={styles.row}>
              <input
                {...control}
                class={styles.input}
                data-test-id="onboarding-account-balance"
                type="text"
                inputmode="decimal"
                placeholder="0.00"
                autocomplete="off"
                value={accountForm.values.balance}
                onInput={(e) => accountForm.set('balance', e.currentTarget.value)}
              />
              <select
                class={`${styles.input} ${styles.currencySelect}`}
                aria-label="Account currency"
                data-test-id="onboarding-account-currency"
                value={accountForm.values.currency}
                onInput={(e) => accountForm.set('currency', e.currentTarget.value)}
              >
                <For each={CURRENCIES}>
                  {(c) => (
                    <option value={c} selected={c === accountForm.values.currency}>
                      {c}
                    </option>
                  )}
                </For>
              </select>
            </div>
          )}
        </Field>
      </form>
    </div>
  )

  const importStep = () => (
    <div class={styles.step} data-test-id="onboarding-step-import">
      <h2 class={styles.title} tabindex="-1" data-step-heading>
        Bring in a statement
      </h2>
      <p class={styles.lead}>
        Export a CSV or Excel file from your bank's app, then choose it here. More than one bank?
        Choose them all.
      </p>
      <div class={styles.stack}>
        <FirstImportPanel importer={firstImport} onOpenInImport={openInImport} />
      </div>
    </div>
  )

  /** The scan found some: the step says it spotted them only then (it said so over none). */
  const spotted = () => (subScan()?.found() ?? 0) > 0
  const subscriptionsStep = () => (
    <div class={styles.step} data-test-id="onboarding-step-subscriptions">
      <h2 class={styles.title} tabindex="-1" data-step-heading>
        {spotted() ? 'Regular payments we spotted' : 'Regular payments'}
      </h2>
      <Show when={spotted()}>
        <p class={styles.lead}>
          Tick the ones to track. They go under Bills, where you can change them.
        </p>
      </Show>
      <div class={`${styles.stack} ${styles.subscriptions}`}>
        <SubscriptionScanPanel
          active={() => onboardingOpen() && onboardingStep() === 'subscriptions'}
          onAdded={(n) => setSubsAdded((prev) => prev + n)}
          emptyHint={SCAN.laterFromBills}
          expose={setSubScan}
          hideAddButton
          hideRescan
          quiet
        />
      </div>
    </div>
  )

  const doneStep = () => (
    <div class={`${styles.step} ${styles.doneStep}`} data-test-id="onboarding-step-done">
      <div class={styles.doneOrbit}>
        <svg viewBox="0 0 120 120" class={styles.doneRingSvg} aria-hidden="true">
          <circle class={styles.doneTrack} cx="60" cy="60" r="44" stroke-dasharray="1 6" />
          <circle class={styles.doneArc} cx="60" cy="60" r="44" transform="rotate(-90 60 60)" />
          <circle class={styles.doneCore} cx="60" cy="60" r="14" />
        </svg>
        <span class={styles.doneSatellite} />
      </div>
      <h2 class={styles.title} tabindex="-1" data-step-heading>
        Your orbit is set
      </h2>
      <p class={styles.doneSummary} data-test-id="onboarding-done-summary">
        {doneSummary()}
      </p>
      <Show when={nextUp().length > 0}>
        <section class={styles.nextSteps} data-test-id="onboarding-next-steps">
          <h3 class={styles.nextStepsTitle}>Next steps</h3>
          {/* A step's link leaves setup the way Go to my dashboard does, for the step's page. */}
          {/* Titles only: Getting started on Dashboard lists the same steps with why. */}
          <NextSteps
            steps={nextUp()}
            titlesOnly
            onFollow={() => {
              completeOnboarding()
            }}
          />
        </section>
      </Show>
      {/* A keyboard shortcut, so only where there is a keyboard to press it: not on touch. */}
      {/* The sidebar's button by its label (B2): Tours opens the tour menu, titled Tours too. */}
      <p class={styles.tip} data-test-id="onboarding-done-tip">
        Press <kbd>Ctrl</kbd>+<kbd>K</kbd> anywhere to add a transaction, and take a page tour any
        time from Tours in the navigation rail.
      </p>
    </div>
  )

  // ---- the footer: a quiet Skip where a step can wait, and the step's one primary action ----

  const statementAction = (): FooterAction => {
    const skip = (disabled = false) => ({
      label: 'Skip',
      run: () => void skipStatement(),
      disabled,
      testId: 'onboarding-import-skip',
    })
    switch (firstImport.state()) {
      case 'empty':
        return {
          label: 'Choose a file',
          run: firstImport.openPicker,
          disabled: false,
          testId: 'onboarding-import-choose',
          skip: skip(),
        }
      case 'reading':
        return {
          label: 'Choose a file',
          run: () => undefined,
          disabled: true,
          busy: 'Reading…',
          testId: 'onboarding-import-choose',
          skip: skip(true),
        }
      case 'ready':
        // The Import page's action and label: the rows a dry run of the ticked rows adds.
        return {
          label: firstImport.flow.importAction().label,
          run: () => void firstImport.importNow(),
          disabled: firstImport.flow.importAction().disabled,
          busy: firstImport.importing() && 'Importing…',
          testId: 'onboarding-import-selected',
          skip: skip(firstImport.importing()),
        }
      case 'failed':
        return {
          label: 'Try again',
          run: () => void firstImport.retry(),
          disabled: false,
          testId: 'onboarding-import-retry',
          skip: skip(),
        }
      case 'unreadable':
        return {
          label: 'Open in Import',
          run: () => {
            openInImport()
          },
          disabled: false,
          testId: 'onboarding-import-open',
          skip: skip(),
        }
      default:
        // Nothing new in it, or imported already: on to what comes next.
        return { label: 'Continue', run: afterStatement, disabled: false }
    }
  }

  const primaryAction = (): FooterAction => {
    switch (onboardingStep()) {
      case 'account':
        return {
          label: 'Add account',
          run: () => void accountForm.submit(),
          disabled: accountForm.submitting() || !accountsLoaded(),
          busy: accountForm.submitting() && 'Adding…',
          testId: 'onboarding-account-create',
          skip: {
            label: 'Skip',
            run: () => void skipAccount(),
            disabled: accountForm.submitting(),
            testId: 'onboarding-account-skip',
          },
        }
      case 'import':
        return statementAction()
      case 'subscriptions': {
        const scan = subScan()
        const picked = scan?.chosenCount() ?? 0
        if (scan && picked > 0) {
          return {
            // Where they go, in the done step's words (review M12): a rent is not a subscription.
            label: `Track ${picked} on Bills`,
            run: () => {
              void scan.addSelected().then(() => {
                // A subscription that was refused stays chosen, marked under its row or named in
                // the panel's notice: the step stays until it is fixed or left out.
                if (scan.chosenCount() === 0) goToOnboardingStep('done')
              })
            },
            disabled: scan.submitting(),
            busy: scan.submitting() && 'Adding…',
            testId: 'onboarding-subs-add-continue',
            skip: {
              label: 'Skip',
              run: () => {
                goToOnboardingStep('done')
              },
              disabled: scan.submitting(),
              testId: 'onboarding-subs-skip',
            },
          }
        }
        return {
          label: 'Continue',
          run: () => {
            goToOnboardingStep('done')
          },
          disabled: scan?.submitting() ?? false,
        }
      }
      case 'done':
        return {
          label: 'Go to my dashboard',
          run: finish,
          disabled: false,
          testId: 'onboarding-finish',
        }
      default:
        // The space step, either screen.
        return spaceScreen() === 'about'
          ? {
              label: 'Continue',
              run: () => void saveAnswersAndContinue(),
              disabled: savingAnswers(),
              busy: savingAnswers() && 'Saving…',
            }
          : {
              label: 'Continue',
              run: () => void spaceForm.submit(),
              disabled: spaceForm.submitting(),
              busy: spaceForm.submitting() && 'Saving…',
            }
    }
  }

  return (
    <Show when={onboardingOpen()}>
      <div class={styles.overlay} data-test-id="onboarding-wizard">
        <OrbitBackdrop />
        <div
          class={styles.panel}
          role="dialog"
          aria-modal="true"
          aria-label="Token Circles setup"
          tabindex="-1"
          ref={panelRef}
          data-test-id="onboarding-panel"
        >
          <header class={styles.header}>
            <Show
              when={backAction()}
              fallback={
                <span class={styles.brandMark}>
                  <LogoMark size={28} />
                </span>
              }
            >
              <button
                type="button"
                class={styles.iconBtn}
                aria-label="Back"
                data-test-id="onboarding-back"
                disabled={holding() || firstImport.state() === 'reading'}
                onClick={() => {
                  backAction()?.()
                }}
              >
                {glyph.back}
              </button>
            </Show>
            <Show when={stepNumber()} fallback={<span />}>
              {(n) => (
                <span class={styles.progress} data-test-id="onboarding-progress">
                  <svg viewBox="0 0 24 24" class={styles.progressSvg} aria-hidden="true">
                    <circle
                      class={styles.progressTrack}
                      cx="12"
                      cy="12"
                      r={RING_R}
                      stroke-dasharray="1 3"
                    />
                    <circle
                      class={styles.progressArc}
                      cx="12"
                      cy="12"
                      r={RING_R}
                      stroke-dasharray={`${(n() / COUNTED_STEPS) * RING_C} ${RING_C}`}
                      transform="rotate(-90 12 12)"
                    />
                  </svg>
                  <span>
                    Step {n()} of {COUNTED_STEPS}
                  </span>
                </span>
              )}
            </Show>
            <Show when={onboardingStep() !== 'done'} fallback={<span />}>
              <button
                type="button"
                class={styles.iconBtn}
                aria-label="Leave setup"
                data-test-id="onboarding-skip"
                disabled={holding()}
                onClick={() => void requestLeave()}
              >
                {glyph.close}
              </button>
            </Show>
          </header>

          <div
            class={styles.body}
            ref={bodyEl}
            data-test-id="onboarding-body"
            data-more-below={moreBelow() ? '' : undefined}
            data-more-above={moreAbove() ? '' : undefined}
            onScroll={readMoreBelow}
          >
            <Show when={onboardingStep() === 'space' || onboardingStep() === 'welcome'}>
              <Show when={spaceScreen() === 'about'} fallback={nameScreen()}>
                {aboutScreen()}
              </Show>
            </Show>
            <Show when={onboardingStep() === 'account'}>{accountStep()}</Show>
            <Show when={onboardingStep() === 'import'}>{importStep()}</Show>
            <Show when={onboardingStep() === 'subscriptions'}>{subscriptionsStep()}</Show>
            <Show when={onboardingStep() === 'done'}>{doneStep()}</Show>
          </div>

          <footer class={styles.footer}>
            <Show when={primaryAction().skip}>
              {(skip) => (
                <button
                  type="button"
                  class={styles.quietBtn}
                  data-test-id={skip().testId}
                  disabled={skip().disabled}
                  onClick={() => {
                    skip().run()
                  }}
                >
                  {skip().label}
                </button>
              )}
            </Show>
            <button
              type="button"
              class={styles.primaryBtn}
              data-test-id={
                primaryAction().testId ??
                (onboardingStep() === 'done' ? 'onboarding-finish' : 'onboarding-next')
              }
              disabled={primaryAction().disabled}
              aria-busy={primaryAction().busy ? 'true' : undefined}
              onClick={() => {
                primaryAction().run()
              }}
            >
              <Show when={primaryAction().busy} fallback={primaryAction().label}>
                {/* The click's first feedback happens ON the button that was clicked. */}
                <span class={styles.btnSpinner} aria-hidden="true" />
                {primaryAction().busy}
              </Show>
            </button>
          </footer>
        </div>
      </div>
    </Show>
  )
}

export default OnboardingWizard
