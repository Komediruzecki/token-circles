/**
 * HouseholdManager — multi-user household sharing, profile visibility controls,
 * cross-profile Borrowed / Reimbursements transfers, and "Who owes whom" balances.
 */
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js'
import { formatMoment } from '../../../shared/dateFormat'
import { isProfileVisibility, PROFILE_VISIBILITIES } from '../../../shared/householdSchema'
import { formatCurrency, formatDate, getLocalCurrency, toast } from '../core/api'
import { plainMessage } from '../core/apiError'
import { apiFetch } from '../core/apiFetch'
import { bumpProfileVersion, getProfileVersion, useAppState } from '../core/appStore'
import { showConfirm } from '../core/confirmStore'
import { entityVersion } from '../core/dataVersions'
import { isExampleProfileName, leaveExamplesForAccount } from '../core/demoMode'
import { isEditableTarget } from '../core/domFocus'
import { takeHashParam } from '../core/hashRoute'
import { keyedRows } from '../core/keyedRows'
import { slots, withSlots } from '../core/richText'
import { askForSignUp } from '../core/signUpFirst'
import { getStorageMode } from '../core/storage/storageFactory'
import { refreshActivityFeeds } from '../features/dashboardRedesign/activityStore'
import ProfileTransferDialog from '../features/ProfileTransferDialog'
import { createProfileTransferForm } from '../features/profileTransferForm'
import { DidNotLoad } from '../features/redesignShell/DidNotLoad'
import { CardHead, IconSwap, IconUsers } from '../features/settings/settingsUi'
import { FigureBar } from './Figure'
import { SHARING } from './householdManager.messages'
import styles from './HouseholdManager.module.css'
import InfoTip from './InfoTip'
import type {
  CrossProfileTransferGroupSummary,
  InterProfileDebt,
} from '../../../shared/crossProfileTransfer'
import type { ProfileVisibility } from '../../../shared/householdSchema'
import type { IncomingHouseholdInvite } from '../features/dashboardRedesign/activityStore'
import type { TransferAccount } from '../features/profileTransferForm'
import type { ReadState } from './Figure'

interface HouseholdMember {
  user_id: number
  email: string | null
  username: string | null
  role: string
  joined_at: string
  is_self: boolean
}

interface HouseholdInvite {
  id: number
  household_id: number
  invited_email: string
  role: string
  expires_at: string
  created_at: string
}

interface HouseholdSummary {
  id: number
  name: string
  role: string
  created_at: string
  members: HouseholdMember[]
  pending_invites: HouseholdInvite[]
  profiles: Array<{ id: number; name: string; visibility: string; is_owner: boolean }>
}

interface ProfileRow {
  id: number
  name: string
  household_id?: number | null
  visibility?: string
  is_owner?: boolean | number
  household_name?: string | null
}

export interface HouseholdManagerProps {
  profiles: ProfileRow[]
  onProfilesChanged?: () => void
}

/** A member's role in words, or as the API sent it when it is one this build doesn't know. */
const roleName = (role: string): string =>
  role === 'owner' || role === 'admin' || role === 'member' ? SHARING.role(role) : role

function SelectChevron() {
  return (
    <svg
      class={styles.selectChevron}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}

/**
 * Reads of one list overlap: a write reads it again while the read before is on its way. Called as
 * a read starts; what it returns is asked with the reply in hand, right before showing it, and says
 * no once a later read's reply is on screen.
 */
function inTurn(): () => () => boolean {
  let asked = 0
  let shown = 0
  return () => {
    const mine = ++asked
    return () => {
      if (mine < shown) return false
      shown = mine
      return true
    }
  }
}

export default function HouseholdManager(props: HouseholdManagerProps) {
  const isCloud = () => getStorageMode() === 'self-hosted'
  const appState = useAppState()
  /** Browsing an example profile in local-first: sharing is shown, as it needs an account. */
  const onExample = () => !isCloud() && isExampleProfileName(appState.currentProfile?.name)
  const nameOf = (profileId: number) => props.profiles.find((p) => p.id === profileId)?.name ?? ''
  const money = (amount: number, currency?: string) =>
    formatCurrency(amount, currency || getLocalCurrency())

  // ── Multi-user households (cloud mode) ──
  const [households, setHouseholds] = createSignal<HouseholdSummary[]>([])
  const [incomingInvites, setIncomingInvites] = createSignal<IncomingHouseholdInvite[]>([])
  const [newHouseholdName, setNewHouseholdName] = createSignal('')
  const [inviteEmails, setInviteEmails] = createSignal<Record<number, string>>({})
  const [inviteRoles, setInviteRoles] = createSignal<Record<number, 'member' | 'admin'>>({})
  const [busy, setBusy] = createSignal(false)
  // Each read answers new objects, and a row made again under a finger loses the press.
  const householdRows = keyedRows(households, (h) => String(h.id))
  const incomingRows = keyedRows(incomingInvites, (inv) => String(inv.id))
  /** The household a link asked to show (`#settings?tab=household&household=<id>`; mails sent before 6.0.1 say `tab=exports`, which opens the same), until shown. */
  const [focusHouseholdId, setFocusHouseholdId] = createSignal<number | null>(null)

  const inviteEmailFor = (hid: number) => inviteEmails()[hid] ?? ''
  const setInviteEmailFor = (hid: number, val: string) =>
    setInviteEmails((prev) => ({ ...prev, [hid]: val }))
  const inviteRoleFor = (hid: number): 'member' | 'admin' => inviteRoles()[hid] ?? 'member'
  const setInviteRoleFor = (hid: number, val: 'member' | 'admin') =>
    setInviteRoles((prev) => ({ ...prev, [hid]: val }))

  // ── Cross-profile transfers & "Who owes whom" (cloud + local-first) ──
  const [balances, setBalances] = createSignal<InterProfileDebt[]>([])
  /** Whether the balances were read: "All settled" and the second profile line wait for it. */
  const [balancesRead, setBalancesRead] = createSignal<ReadState>('waiting')
  const [groups, setGroups] = createSignal<CrossProfileTransferGroupSummary[]>([])
  const transferRows = keyedRows(
    () => groups().slice(0, 8),
    (g) => g.transferGroupId
  )
  const [allAccounts, setAllAccounts] = createSignal<TransferAccount[]>([])
  const transfer = createProfileTransferForm({
    accounts: () => allAccounts().filter((account) => canChange(account.profile_id)),
    nameOf,
    onRecorded: () => void loadBalances().then(bumpProfileVersion),
    onUnsure: () => void loadBalances(),
  })

  const householdReads = inTurn()
  const inviteReads = inTurn()
  /** Says whether the list of households was read. */
  const loadHouseholds = async (): Promise<boolean> => {
    if (!isCloud()) return false
    let read = false
    const mayShowHouseholds = householdReads()
    const mayShowInvites = inviteReads()
    const [householdsRes, incomingRes] = await Promise.allSettled([
      apiFetch('/api/households', { credentials: 'include' }),
      apiFetch('/api/households/invites/incoming', { credentials: 'include' }),
    ])
    if (householdsRes.status === 'fulfilled' && householdsRes.value.ok) {
      try {
        const data = (await householdsRes.value.json()) as HouseholdSummary[]
        if (mayShowHouseholds()) setHouseholds(Array.isArray(data) ? data : [])
        read = true
      } catch {
        /* non-critical */
      }
    }
    if (incomingRes.status === 'fulfilled' && incomingRes.value.ok) {
      try {
        const data = (await incomingRes.value.json()) as IncomingHouseholdInvite[]
        if (mayShowInvites()) setIncomingInvites(Array.isArray(data) ? data : [])
      } catch {
        /* non-critical */
      }
    }
    return read
  }

  const balanceReads = inTurn()
  const loadBalances = async () => {
    const mayShow = balanceReads()
    try {
      const res = await apiFetch('/api/transfers/balances', { credentials: 'include' })
      if (res.ok) {
        const data = (await res.json()) as {
          balances?: InterProfileDebt[]
          groups?: CrossProfileTransferGroupSummary[]
        }
        if (!mayShow()) return
        setBalances(Array.isArray(data.balances) ? data.balances : [])
        setGroups(Array.isArray(data.groups) ? data.groups : [])
        setBalancesRead('ready')
        return
      }
    } catch {
      /* non-critical */
    }
    if (mayShow() && balancesRead() !== 'ready') setBalancesRead('failed')
  }

  // One request per profile. The Worker's GET /api/accounts answers for X-Profile-Id alone and
  // never reads X-Profile-Ids, so a single request for every profile listed only the first one's
  // accounts in a cloud session, and the dialog could never offer a destination account. A
  // profile this account may not read (summary only) answers 403 and adds nothing; a profile id
  // the Worker does not recognise is answered with the person's first profile, so rows are kept
  // only when they belong to the profile asked for.
  const loadAllProfileAccounts = async () => {
    const pids = props.profiles.map((p) => p.id)
    if (pids.length === 0) {
      setAllAccounts([])
      return
    }
    const perProfile = await Promise.all(
      pids.map(async (pid): Promise<TransferAccount[]> => {
        try {
          const res = await apiFetch('/api/accounts', {
            credentials: 'include',
            headers: { 'X-Profile-Id': String(pid) },
          })
          if (!res.ok) return []
          const rows = (await res.json()) as TransferAccount[]
          return Array.isArray(rows) ? rows.filter((row) => row.profile_id === pid) : []
        } catch {
          return []
        }
      })
    )
    setAllAccounts(perProfile.flat())
  }

  createEffect(
    on(
      [
        getProfileVersion,
        () => entityVersion('transactions'),
        () => entityVersion('households'),
        () => props.profiles.length,
      ],
      () => {
        void loadHouseholds()
        void loadBalances()
      }
    )
  )

  // A join notice (mail or Activity) links to one household's members, where Remove sits next to
  // the person who joined. Take the id from the address once, then bring that household into view
  // while the person stays on Settings; leaving Settings or another address cancels the wish.
  let focusReq = 0
  const cancelFocus = () => {
    focusReq++
    setFocusHouseholdId(null)
  }
  const takeFocusFromHash = () => {
    const raw = takeHashParam('settings', 'household')
    const id = raw === null ? NaN : Number(raw)
    if (!Number.isInteger(id) || id <= 0) {
      cancelFocus()
      return
    }
    const req = ++focusReq
    // The page may have stayed mounted since before the join: load the members afresh, so the
    // person who just joined is there to remove, and focus the household once they are in.
    void loadHouseholds().then((read) => {
      if (req !== focusReq) return
      // Gone, or never this person's: nothing to wait for.
      if (read && !households().some((h) => h.id === id)) return
      if (window.location.hash.replace(/^#/, '').split('?')[0] !== 'settings') return
      setFocusHouseholdId(id)
    })
  }
  createEffect(
    on(
      () => appState.page,
      (now, was) => {
        if (was === 'settings' && now !== 'settings') cancelFocus()
      },
      { defer: true }
    )
  )
  onMount(() => {
    takeFocusFromHash()
    window.addEventListener('hashchange', takeFocusFromHash)
    onCleanup(() => {
      window.removeEventListener('hashchange', takeFocusFromHash)
    })
  })
  createEffect(() => {
    const id = focusHouseholdId()
    const onSettings = appState.page === 'settings'
    if (id === null || !households().some((h) => h.id === id)) return
    queueMicrotask(() => {
      const box = document.querySelector<HTMLElement>(`[data-test-id="household-box-${id}"]`)
      if (!box) return
      const container = box.closest<HTMLElement>('[data-page-container="settings"]')
      if (container && (!onSettings || container.style.display === 'none')) return
      // The list came late, and the person is typing by now.
      if (isEditableTarget(document.activeElement)) {
        setFocusHouseholdId(null)
        return
      }
      box.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
      box.focus({ preventScroll: true })
      setFocusHouseholdId(null)
    })
  })

  /**
   * The other members of a household, for the share picker: two households can carry names that
   * look alike, and the people in them tell them apart.
   */
  const householdOptionLabel = (h: HouseholdSummary): string => {
    const others = h.members
      .filter((m) => !m.is_self)
      .map((m) => m.email || m.username || SHARING.userNumber({ id: m.user_id }))
    return others.length > 0
      ? SHARING.householdWith({ household: h.name, people: others.join(', ') })
      : SHARING.householdOnlyYou({ household: h.name })
  }

  const ownedProfiles = createMemo(() =>
    props.profiles.filter((p) => p.is_owner === undefined || Boolean(p.is_owner))
  )
  const profileRows = keyedRows(ownedProfiles, (p) => String(p.id))
  /**
   * The profiles a cross-profile transfer can touch: the person's own, and those shared with them
   * as View and edit. A transfer writes both sides, and the Worker refuses a write to a profile
   * shared as View only or Totals only.
   */
  const transferProfiles = createMemo(() =>
    props.profiles.filter(
      (p) => p.is_owner === undefined || Boolean(p.is_owner) || p.visibility === 'household_shared'
    )
  )
  const canChange = (profileId: number) => transferProfiles().some((p) => p.id === profileId)

  const openTransferModal = async () => {
    await loadAllProfileAccounts()
    transfer.open()
  }

  const duplicateHouseholdName = createMemo(() => {
    const trimmed = newHouseholdName().trim().normalize('NFC').toLowerCase()
    if (!trimmed) return false
    return households().some((h) => h.name.trim().normalize('NFC').toLowerCase() === trimmed)
  })

  const handleCreateHousehold = async (e: Event) => {
    e.preventDefault()
    if (busy()) return
    const name = newHouseholdName().trim()
    if (!name || duplicateHouseholdName()) return
    setBusy(true)
    try {
      const res = await apiFetch('/api/households', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast(data.error || SHARING.notCreated, 'error')
        if (res.status === 409) void loadHouseholds()
        return
      }
      setNewHouseholdName('')
      toast(SHARING.created({ name }), 'success')
      await loadHouseholds()
    } finally {
      setBusy(false)
    }
  }

  const handleSendInvite = async (householdId: number, e: Event) => {
    e.preventDefault()
    if (busy()) return
    const email = inviteEmailFor(householdId).trim()
    if (!email) return
    setBusy(true)
    try {
      const res = await apiFetch(`/api/households/${householdId}/invites`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, role: inviteRoleFor(householdId) }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        invited_email?: string
        email_sent?: boolean
      }
      if (!res.ok) {
        toast(data.error || SHARING.inviteNotSent, 'error')
        return
      }
      setInviteEmailFor(householdId, '')
      const targetEmail = data.invited_email || email
      if (data.email_sent) {
        toast(SHARING.inviteEmailed({ email: targetEmail }), 'success')
      } else {
        toast(SHARING.inviteSaved({ email: targetEmail }), 'warning')
      }
      await loadHouseholds()
    } finally {
      setBusy(false)
    }
  }

  const handleRespondIncomingInvite = async (
    invite: IncomingHouseholdInvite,
    decision: 'accept' | 'decline'
  ) => {
    if (busy()) return
    setBusy(true)
    try {
      const res = await apiFetch(`/api/households/invites/${invite.id}/${decision}`, {
        method: 'POST',
        credentials: 'include',
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast(
          data.error || (decision === 'accept' ? SHARING.notAccepted : SHARING.notDeclined),
          'error'
        )
        return
      }
      toast(
        decision === 'accept'
          ? SHARING.joined({ name: invite.household_name })
          : SHARING.declined({ name: invite.household_name }),
        'success'
      )
      await loadHouseholds()
      void refreshActivityFeeds()
      if (decision === 'accept') {
        props.onProfilesChanged?.()
        bumpProfileVersion()
      }
    } finally {
      setBusy(false)
    }
  }

  const handleRevokeInvite = async (
    householdId: number,
    householdName: string,
    invite: HouseholdInvite
  ) => {
    if (busy()) return
    const confirmed = await showConfirm(
      SHARING.revokeSure({ email: invite.invited_email, name: householdName }),
      {
        danger: true,
        confirmText: SHARING.revoke,
      }
    )
    if (!confirmed) return
    if (busy()) return
    setBusy(true)
    try {
      const res = await apiFetch(`/api/households/${householdId}/invites/${invite.id}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast(data.error || SHARING.inviteNotRevoked, 'error')
        return
      }
      toast(SHARING.inviteRevoked({ email: invite.invited_email }), 'success')
      await loadHouseholds()
    } finally {
      setBusy(false)
    }
  }

  const handleRemoveMember = async (
    householdId: number,
    householdName: string,
    targetUserId: number,
    memberLabel: string,
    isSelf: boolean
  ) => {
    const confirmed = await showConfirm(
      isSelf
        ? SHARING.leaveSure({ name: householdName })
        : SHARING.removeSure({ member: memberLabel, name: householdName }),
      {
        danger: true,
        confirmText: isSelf ? SHARING.leave : SHARING.remove,
      }
    )
    if (!confirmed) return
    setBusy(true)
    try {
      const res = await apiFetch(`/api/households/${householdId}/members/${targetUserId}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast(data.error || SHARING.memberNotRemoved, 'error')
        return
      }
      toast(SHARING.membersUpdated, 'success')
      await loadHouseholds()
      props.onProfilesChanged?.()
      bumpProfileVersion()
    } finally {
      setBusy(false)
    }
  }

  const handleUpdateVisibility = async (
    profileId: number,
    visibility: ProfileVisibility,
    householdId: number | null,
    selectEl?: HTMLSelectElement,
    previousValue?: string
  ) => {
    setBusy(true)
    try {
      const res = await apiFetch(`/api/profiles/${profileId}/visibility`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility, household_id: householdId }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        if (selectEl && previousValue !== undefined) {
          selectEl.value = previousValue
        }
        toast(data.error || SHARING.visibilityNotUpdated, 'error')
        return
      }
      toast(SHARING.visibilityUpdated, 'success')
      await loadHouseholds()
      props.onProfilesChanged?.()
      bumpProfileVersion()
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteTransfer = async (group: CrossProfileTransferGroupSummary) => {
    const confirmed = await showConfirm(
      SHARING.reverseSure({
        description: group.description,
        amount: money(group.amount, group.currency),
        from: group.fromProfileName,
        to: group.toProfileName,
      }),
      {
        danger: true,
        confirmText: SHARING.reverseTransfer,
      }
    )
    if (!confirmed) return
    setBusy(true)
    try {
      const res = await apiFetch(
        `/api/transfers/cross-profile/${encodeURIComponent(group.transferGroupId)}`,
        {
          method: 'DELETE',
          credentials: 'include',
        }
      )
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast(data.error || SHARING.transferNotReversed, 'error')
        return
      }
      toast(SHARING.transferReversed, 'success')
      await loadBalances()
      bumpProfileVersion()
    } catch (error) {
      toast(plainMessage(error, SHARING.transferNotReversed), 'error')
      void loadBalances()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div class={styles.stack} data-test-id="household-manager">
      {/* ── Cross-profile transfers & "Who owes whom" ── */}
      <div class={styles.sectionCard} data-test-id="who-owes-whom-card">
        {/* The card head every Settings card has (features/settings/settingsUi.tsx), then its
            buttons. */}
        <CardHead
          icon={<IconSwap />}
          title={SHARING.whoOwesWhom}
          info={{
            text: SHARING.whoOwesWhomInfo,
            testId: 'household-who-owes-whom-info',
          }}
        />
        <div class={styles.headerRow}>
          <div class={styles.inlineForm}>
            <a href="#people" class={styles.btnSecondary} data-test-id="household-open-people-link">
              {SHARING.openWhoOwesWhom}
            </a>
            <Show when={transferProfiles().length >= 2}>
              <button
                type="button"
                class={styles.btnPrimary}
                data-test-id="open-cross-transfer-btn"
                onClick={() => void openTransferModal()}
              >
                {SHARING.recordTransfer}
              </button>
            </Show>
          </div>
        </div>

        <Show
          when={balances().length > 0}
          fallback={
            // A signed-in person has a profile: none listed is a list not read yet.
            <Show
              when={balancesRead() !== 'failed'}
              fallback={
                <DidNotLoad testId="who-owes-whom" onRetry={() => void loadBalances()}>
                  {SHARING.balancesNotLoaded}
                </DidNotLoad>
              }
            >
              <p class={styles.muted} data-test-id="who-owes-whom-settled">
                <Show
                  when={balancesRead() === 'ready' && props.profiles.length > 0}
                  fallback={<FigureBar chars={28} />}
                >
                  {props.profiles.length < 2 ? SHARING.needsTwoProfiles : SHARING.allSettled}
                </Show>
              </p>
            </Show>
          }
        >
          <div class={styles.list}>
            <For each={balances()}>
              {(entry) => (
                <div class={styles.balanceCard} data-test-id="who-owes-whom-row">
                  <span>
                    {withSlots(SHARING.owes(slots('debtor', 'creditor')), {
                      debtor: () => <strong>{entry.debtorProfileName}</strong>,
                      creditor: () => <strong>{entry.creditorProfileName}</strong>,
                    })}
                  </span>
                  <span class={styles.balanceAmount}>{money(entry.amount)}</span>
                </div>
              )}
            </For>
          </div>
        </Show>

        <Show when={groups().length > 0}>
          <div class={styles.subHeading}>{SHARING.recentTransfers}</div>
          <div class={styles.list}>
            <For each={transferRows.keys()}>
              {(key) => {
                const g = transferRows.row(key)
                return (
                  <div class={styles.listRow} data-test-id="cross-transfer-history-row">
                    <div>
                      <div>
                        <strong>{g().description}</strong> · {g().fromProfileName} →{' '}
                        {g().toProfileName}
                      </div>
                      <div class={styles.muted}>
                        {formatDate(g().date)} · {SHARING.kind(g().role)} ·{' '}
                        {money(g().amount, g().currency)}
                      </div>
                    </div>
                    <Show
                      when={canChange(g().fromProfileId) && canChange(g().toProfileId)}
                      fallback={
                        <span class={styles.muted} data-test-id="cross-transfer-reverse-locked">
                          {SHARING.reverseNeedsEdit}
                        </span>
                      }
                    >
                      <button
                        type="button"
                        class={styles.btnDanger}
                        disabled={busy()}
                        aria-label={SHARING.reverseThis({ description: g().description })}
                        onClick={() => void handleDeleteTransfer(g())}
                      >
                        {SHARING.reverse}
                      </button>
                    </Show>
                  </div>
                )
              }}
            </For>
          </div>
        </Show>
      </div>

      {/* ── On an example profile: what sharing does, and that it needs an account ── */}
      <Show when={onExample()}>
        <div class={styles.sectionCard} data-test-id="household-sharing-explainer">
          <div class={styles.headerRow}>
            <div>
              <h3 class={styles.title}>{SHARING.shareTitle}</h3>
              <p class={styles.desc}>{SHARING.needsAccount}</p>
            </div>
          </div>
          <dl class={styles.levels}>
            <For each={PROFILE_VISIBILITIES}>
              {(level) => (
                <div class={styles.level}>
                  <dt>{SHARING.level(level)}</dt>
                  <dd>{SHARING.levelMeans(level)}</dd>
                </div>
              )}
            </For>
          </dl>
          <div class={styles.explainerActions}>
            <button
              type="button"
              class={styles.btnPrimary}
              data-test-id="household-create-account"
              onClick={() => {
                askForSignUp()
                leaveExamplesForAccount()
              }}
            >
              {SHARING.createAccount}
            </button>
          </div>
        </div>
      </Show>

      {/* ── Cloud Multi-User Households & Profile Visibility ── */}
      <Show when={isCloud()}>
        <div class={styles.sectionCard} data-test-id="cloud-households-card">
          <CardHead icon={<IconUsers />} title={SHARING.title} />

          <Show when={incomingInvites().length > 0}>
            <div class={styles.incomingBlock}>
              <div class={styles.subHeading}>{SHARING.pendingInvitations}</div>
              <div class={styles.list} data-test-id="household-incoming-invites">
                <For each={incomingRows.keys()}>
                  {(key) => {
                    const inv = incomingRows.row(key)
                    return (
                      <div
                        class={styles.listRow}
                        data-test-id={`household-incoming-invite-${inv().id}`}
                      >
                        <div>
                          <div>
                            <strong>{inv().household_name}</strong>{' '}
                            <span class={styles.roleBadge}>{roleName(inv().role)}</span>
                          </div>
                          <div class={styles.muted}>
                            {SHARING.invitedBy({
                              person: inv().invited_by_label,
                              date: formatMoment(inv().expires_at),
                            })}
                          </div>
                        </div>
                        <div class={styles.inlineForm}>
                          <button
                            type="button"
                            class={styles.btnPrimary}
                            disabled={busy()}
                            aria-label={SHARING.acceptInvite({ name: inv().household_name })}
                            data-test-id={`household-incoming-accept-${inv().id}`}
                            onClick={() => void handleRespondIncomingInvite(inv(), 'accept')}
                          >
                            {SHARING.accept}
                          </button>
                          <button
                            type="button"
                            class={styles.btnSecondary}
                            disabled={busy()}
                            aria-label={SHARING.declineInvite({ name: inv().household_name })}
                            data-test-id={`household-incoming-decline-${inv().id}`}
                            onClick={() => void handleRespondIncomingInvite(inv(), 'decline')}
                          >
                            {SHARING.decline}
                          </button>
                        </div>
                      </div>
                    )
                  }}
                </For>
              </div>
            </div>
          </Show>

          <div class={styles.createHouseholdBlock}>
            <form class={styles.inlineForm} onSubmit={(e) => void handleCreateHousehold(e)}>
              <input
                type="text"
                class={`${styles.input} ${styles.inputGrow}`}
                aria-label={SHARING.newName}
                aria-invalid={duplicateHouseholdName() ? 'true' : undefined}
                aria-describedby={duplicateHouseholdName() ? 'household-create-error' : undefined}
                placeholder={SHARING.newNameExample}
                value={newHouseholdName()}
                onInput={(e) => setNewHouseholdName(e.currentTarget.value)}
                data-test-id="household-create-name"
              />
              <button
                type="submit"
                class={styles.btnPrimary}
                disabled={busy() || !newHouseholdName().trim() || duplicateHouseholdName()}
                data-test-id="household-create-submit"
              >
                {SHARING.create}
              </button>
            </form>
            <Show when={duplicateHouseholdName()}>
              <div
                id="household-create-error"
                class={styles.fieldError}
                role="alert"
                data-test-id="household-create-duplicate-error"
              >
                {SHARING.nameTaken({ name: newHouseholdName().trim() })}
              </div>
            </Show>
          </div>

          <Show when={households().length > 0}>
            <div class={styles.subHeading}>{SHARING.yourHouseholds}</div>
            <div class={styles.householdList}>
              <For each={householdRows.keys()}>
                {(household) => {
                  const h = householdRows.row(household)
                  const memberRows = keyedRows(
                    () => h().members,
                    (m) => String(m.user_id)
                  )
                  const pendingRows = keyedRows(
                    () => h().pending_invites,
                    (inv) => String(inv.id)
                  )
                  return (
                    <div
                      class={styles.householdBox}
                      data-test-id={`household-box-${h().id}`}
                      tabIndex={-1}
                      role="group"
                      aria-label={SHARING.householdNamed({ name: h().name })}
                    >
                      <div class={styles.householdHeader}>
                        <span class={styles.householdName}>{h().name}</span>
                        <span class={styles.roleBadge}>{roleName(h().role)}</span>
                      </div>

                      <div class={styles.list}>
                        <For each={memberRows.keys()}>
                          {(member) => {
                            const m = memberRows.row(member)
                            const memberLabel = () =>
                              m().email || m().username || SHARING.userNumber({ id: m().user_id })
                            return (
                              <div class={styles.listRow}>
                                <span>
                                  {memberLabel()} ({roleName(m().role)})
                                </span>
                                <Show
                                  when={
                                    m().is_self ||
                                    h().role === 'owner' ||
                                    (h().role === 'admin' && m().role !== 'owner')
                                  }
                                >
                                  <button
                                    type="button"
                                    class={styles.btnDanger}
                                    disabled={busy()}
                                    aria-label={
                                      m().is_self
                                        ? SHARING.leaveThis({ name: h().name })
                                        : SHARING.removeThis({
                                            member: memberLabel(),
                                            name: h().name,
                                          })
                                    }
                                    onClick={() =>
                                      void handleRemoveMember(
                                        h().id,
                                        h().name,
                                        m().user_id,
                                        memberLabel(),
                                        m().is_self
                                      )
                                    }
                                  >
                                    {m().is_self ? SHARING.leave : SHARING.remove}
                                  </button>
                                </Show>
                              </div>
                            )
                          }}
                        </For>
                      </div>

                      <Show when={h().role === 'owner' || h().role === 'admin'}>
                        <div class={styles.householdSubSection}>
                          {/* The sub-heading's bottom margin moves to its row, so the tip centres on
                            the words. It overhangs into the section's 14 px top padding and that
                            10 px margin. */}
                          <div
                            style={{ display: 'flex', 'align-items': 'center', margin: '0 0 10px' }}
                          >
                            <div class={styles.subHeading} style={{ margin: 0 }}>
                              {SHARING.inviteMember}
                            </div>
                            <InfoTip
                              text={SHARING.inviteMemberInfo}
                              label={SHARING.aboutInviteMember}
                              testId={`household-invite-info-${h().id}`}
                              overhang
                            />
                          </div>
                          <form
                            class={styles.inlineForm}
                            onSubmit={(e) => void handleSendInvite(h().id, e)}
                          >
                            <input
                              type="email"
                              class={`${styles.input} ${styles.inputGrow}`}
                              aria-label={SHARING.inviteEmailFor({ name: h().name })}
                              placeholder="partner@example.com"
                              value={inviteEmailFor(h().id)}
                              onInput={(e) => setInviteEmailFor(h().id, e.currentTarget.value)}
                              data-test-id="household-invite-email"
                            />
                            <span class={styles.selectWrap}>
                              <select
                                class={styles.select}
                                aria-label={SHARING.inviteRoleFor({ name: h().name })}
                                value={inviteRoleFor(h().id)}
                                onChange={(e) =>
                                  setInviteRoleFor(
                                    h().id,
                                    e.currentTarget.value as 'member' | 'admin'
                                  )
                                }
                              >
                                <option value="member">{SHARING.roleToGive('member')}</option>
                                <option value="admin">{SHARING.roleToGive('admin')}</option>
                              </select>
                              <SelectChevron />
                            </span>
                            <button
                              type="submit"
                              class={styles.btnPrimary}
                              disabled={busy() || !inviteEmailFor(h().id).trim()}
                              data-test-id="household-invite-submit"
                            >
                              {SHARING.sendInvite}
                            </button>
                          </form>
                        </div>

                        <Show when={h().pending_invites.length > 0}>
                          <div class={styles.householdSubSection}>
                            <div class={styles.subHeading}>{SHARING.pendingInvites}</div>
                            <div
                              class={styles.list}
                              data-test-id={`household-pending-invites-${h().id}`}
                            >
                              <For each={pendingRows.keys()}>
                                {(invite) => {
                                  const inv = pendingRows.row(invite)
                                  return (
                                    <div
                                      class={styles.listRow}
                                      data-test-id={`household-pending-invite-${inv().id}`}
                                    >
                                      <div>
                                        <div>
                                          <strong>{inv().invited_email}</strong>{' '}
                                          <span class={styles.roleBadge}>
                                            {roleName(inv().role)}
                                          </span>
                                        </div>
                                        <div class={styles.muted}>
                                          {SHARING.expires({
                                            date: formatMoment(inv().expires_at),
                                          })}
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        class={styles.btnDanger}
                                        disabled={busy()}
                                        aria-label={SHARING.revokeInvite({
                                          email: inv().invited_email,
                                        })}
                                        data-test-id={`household-revoke-invite-${inv().id}`}
                                        onClick={() =>
                                          void handleRevokeInvite(h().id, h().name, inv())
                                        }
                                      >
                                        {SHARING.revoke}
                                      </button>
                                    </div>
                                  )
                                }}
                              </For>
                            </div>
                          </div>
                        </Show>
                      </Show>
                    </div>
                  )
                }}
              </For>
            </div>

            <Show when={ownedProfiles().length > 0}>
              <div class={styles.visibilitySection}>
                {/* Each picker names its level; what a level shows the household is the tip. It
                    overhangs into the section's 16 px top padding and the row's 10 px margin. */}
                <div style={{ display: 'flex', 'align-items': 'center', margin: '0 0 10px' }}>
                  <div class={styles.subHeading} style={{ margin: 0 }}>
                    {SHARING.visibility}
                  </div>
                  <InfoTip
                    text={SHARING.visibilityInfo}
                    label={SHARING.aboutVisibility}
                    testId="household-visibility-info"
                    overhang
                  >
                    <dl
                      class={styles.levels}
                      style={{ margin: '8px 0 0' }}
                      data-test-id="household-visibility-help"
                    >
                      <For each={PROFILE_VISIBILITIES}>
                        {(level) => (
                          <div class={styles.level}>
                            <dt>{SHARING.level(level)}</dt>
                            <dd>{SHARING.levelMeans(level)}</dd>
                          </div>
                        )}
                      </For>
                    </dl>
                  </InfoTip>
                </div>
                <div class={styles.list}>
                  <For each={profileRows.keys()}>
                    {(key) => {
                      const prof = profileRows.row(key)
                      const currentVis = (): ProfileVisibility => {
                        const { visibility } = prof()
                        return isProfileVisibility(visibility) ? visibility : 'private'
                      }
                      const defaultHouseholdId = () =>
                        prof().household_id ?? households()[0]?.id ?? null
                      return (
                        <div
                          class={styles.listRow}
                          data-test-id={`profile-visibility-${prof().id}`}
                        >
                          <span>
                            <strong>{prof().name}</strong>
                          </span>
                          <div class={styles.inlineForm}>
                            <span class={styles.selectWrap}>
                              <select
                                class={styles.select}
                                aria-label={SHARING.visibilityFor({ name: prof().name })}
                                value={currentVis()}
                                disabled={busy()}
                                onChange={(e) => {
                                  const prevVis = currentVis()
                                  const nextVis = e.currentTarget.value as ProfileVisibility
                                  const nextHid =
                                    nextVis === 'private' ? null : defaultHouseholdId()
                                  void handleUpdateVisibility(
                                    prof().id,
                                    nextVis,
                                    nextHid,
                                    e.currentTarget,
                                    prevVis
                                  )
                                }}
                              >
                                {PROFILE_VISIBILITIES.map((v) => (
                                  <option value={v} selected={v === currentVis()}>
                                    {SHARING.level(v)}
                                  </option>
                                ))}
                              </select>
                              <SelectChevron />
                            </span>
                            <Show when={currentVis() !== 'private' && households().length > 1}>
                              <span class={styles.selectWrap}>
                                <select
                                  class={styles.select}
                                  aria-label={SHARING.householdFor({ name: prof().name })}
                                  value={String(defaultHouseholdId() ?? '')}
                                  disabled={busy()}
                                  onChange={(e) => {
                                    const prevHid = String(defaultHouseholdId() ?? '')
                                    const hid = Number(e.currentTarget.value)
                                    if (Number.isInteger(hid) && hid > 0) {
                                      void handleUpdateVisibility(
                                        prof().id,
                                        currentVis(),
                                        hid,
                                        e.currentTarget,
                                        prevHid
                                      )
                                    }
                                  }}
                                >
                                  <For each={householdRows.keys()}>
                                    {(household) => {
                                      const h = householdRows.row(household)
                                      return (
                                        <option
                                          value={String(h().id)}
                                          selected={h().id === defaultHouseholdId()}
                                        >
                                          {householdOptionLabel(h())}
                                        </option>
                                      )
                                    }}
                                  </For>
                                </select>
                                <SelectChevron />
                              </span>
                            </Show>
                          </div>
                        </div>
                      )
                    }}
                  </For>
                </div>
              </div>
            </Show>
          </Show>
        </div>
      </Show>

      <Show when={transfer.isOpen()}>
        <ProfileTransferDialog form={transfer} nameOf={nameOf} />
      </Show>
    </div>
  )
}
