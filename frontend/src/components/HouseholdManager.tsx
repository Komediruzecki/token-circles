/**
 * HouseholdManager — multi-user household sharing, profile visibility controls,
 * cross-profile Borrowed / Reimbursements transfers, and "Who owes whom" balances.
 */
import { createEffect, createMemo, createSignal, For, on, Show } from 'solid-js'
import { formatCurrency, formatDate, getLocalCurrency, toast } from '../core/api'
import { apiFetch } from '../core/apiFetch'
import { bumpProfileVersion, getProfileVersion } from '../core/appStore'
import { entityVersion } from '../core/dataVersions'
import { getStorageMode } from '../core/storage/storageFactory'
import { dialogFocus } from '../utils/dialogFocus'
import { localToday } from '../utils/period'
import styles from './HouseholdManager.module.css'
import type {
  CrossProfileTransferGroupSummary,
  CrossProfileTransferRole,
  InterProfileDebt,
} from '../../../shared/crossProfileTransfer'
import type { ProfileVisibility } from '../../../shared/householdSchema'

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

interface AccountRow {
  id: number
  name: string
  profile_id: number
  balance: number
  currency: string
}

export interface HouseholdManagerProps {
  profiles: ProfileRow[]
  onProfilesChanged?: () => void
}

const VISIBILITY_LABELS: Record<ProfileVisibility, string> = {
  private: 'Private (only you)',
  household_shared: 'Household shared (read & write)',
  household_summary: 'Household summary (read-only)',
}

const ROLE_LABELS: Record<CrossProfileTransferRole, string> = {
  borrowed: 'Borrowed (creates IOU)',
  reimbursement: 'Reimbursement (settles IOU)',
  standard: 'Standard transfer (no IOU)',
}

export default function HouseholdManager(props: HouseholdManagerProps) {
  const isCloud = () => getStorageMode() === 'self-hosted'
  const money = (amount: number, currency?: string) =>
    formatCurrency(amount, currency || getLocalCurrency())

  // ── Multi-user households (cloud mode) ──
  const [households, setHouseholds] = createSignal<HouseholdSummary[]>([])
  const [newHouseholdName, setNewHouseholdName] = createSignal('')
  const [inviteEmail, setInviteEmail] = createSignal('')
  const [inviteRole, setInviteRole] = createSignal<'member' | 'admin'>('member')
  const [issuedToken, setIssuedToken] = createSignal<{ email: string; token: string } | null>(null)
  const [acceptToken, setAcceptToken] = createSignal('')
  const [busy, setBusy] = createSignal(false)

  // ── Cross-profile transfers & "Who owes whom" (cloud + local-first) ──
  const [balances, setBalances] = createSignal<InterProfileDebt[]>([])
  const [groups, setGroups] = createSignal<CrossProfileTransferGroupSummary[]>([])
  const [showTransferModal, setShowTransferModal] = createSignal(false)
  const [allAccounts, setAllAccounts] = createSignal<AccountRow[]>([])

  const [fromProfileId, setFromProfileId] = createSignal<number>(0)
  const [fromAccountId, setFromAccountId] = createSignal<number>(0)
  const [toProfileId, setToProfileId] = createSignal<number>(0)
  const [toAccountId, setToAccountId] = createSignal<number>(0)
  const [amount, setAmount] = createSignal('')
  const [date, setDate] = createSignal(localToday())
  const [role, setRole] = createSignal<CrossProfileTransferRole>('borrowed')
  const [description, setDescription] = createSignal('')

  const loadHouseholds = async () => {
    if (!isCloud()) return
    try {
      const res = await apiFetch('/api/households', { credentials: 'include' })
      if (res.ok) {
        const data = (await res.json()) as HouseholdSummary[]
        setHouseholds(Array.isArray(data) ? data : [])
      }
    } catch {
      /* non-critical */
    }
  }

  const loadBalances = async () => {
    try {
      const res = await apiFetch('/api/transfers/balances', { credentials: 'include' })
      if (res.ok) {
        const data = (await res.json()) as {
          balances?: InterProfileDebt[]
          groups?: CrossProfileTransferGroupSummary[]
        }
        setBalances(Array.isArray(data.balances) ? data.balances : [])
        setGroups(Array.isArray(data.groups) ? data.groups : [])
      }
    } catch {
      /* non-critical */
    }
  }

  const loadAllProfileAccounts = async () => {
    const pids = props.profiles.map((p) => p.id)
    if (pids.length === 0) {
      setAllAccounts([])
      return
    }
    try {
      const res = await apiFetch('/api/accounts', {
        credentials: 'include',
        headers: {
          'X-Profile-Id': String(pids[0]),
          'X-Profile-Ids': JSON.stringify(pids),
        },
      })
      if (res.ok) {
        const rows = (await res.json()) as AccountRow[]
        setAllAccounts(Array.isArray(rows) ? rows : [])
      }
    } catch {
      /* non-critical */
    }
  }

  createEffect(
    on(
      [getProfileVersion, () => entityVersion('transactions'), () => props.profiles.length],
      () => {
        void loadHouseholds()
        void loadBalances()
      }
    )
  )

  const ownedProfiles = createMemo(() =>
    props.profiles.filter((p) => p.is_owner === undefined || Boolean(p.is_owner))
  )

  const fromAccounts = createMemo(() =>
    allAccounts().filter((a) => a.profile_id === fromProfileId())
  )
  const toAccounts = createMemo(() => allAccounts().filter((a) => a.profile_id === toProfileId()))

  const openTransferModal = async () => {
    await loadAllProfileAccounts()
    const profs = props.profiles
    if (profs.length >= 2) {
      const firstId = profs[0]!.id
      const secondId = profs[1]!.id
      setFromProfileId(firstId)
      setToProfileId(secondId)
      const firstAcc = allAccounts().find((a) => a.profile_id === firstId)
      const secondAcc = allAccounts().find((a) => a.profile_id === secondId)
      setFromAccountId(firstAcc?.id ?? 0)
      setToAccountId(secondAcc?.id ?? 0)
    }
    setAmount('')
    setDate(localToday())
    setRole('borrowed')
    setDescription('')
    setShowTransferModal(true)
  }

  const handleCreateHousehold = async (e: Event) => {
    e.preventDefault()
    const name = newHouseholdName().trim()
    if (!name) return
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
        toast(data.error || 'Could not create household', 'error')
        return
      }
      setNewHouseholdName('')
      toast(`Household "${name}" created`, 'success')
      await loadHouseholds()
    } finally {
      setBusy(false)
    }
  }

  const handleSendInvite = async (householdId: number, e: Event) => {
    e.preventDefault()
    const email = inviteEmail().trim()
    if (!email) return
    setBusy(true)
    try {
      const res = await apiFetch(`/api/households/${householdId}/invites`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, role: inviteRole() }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        token?: string
        invited_email?: string
      }
      if (!res.ok) {
        toast(data.error || 'Could not create invite', 'error')
        return
      }
      setInviteEmail('')
      if (data.token) {
        setIssuedToken({ email: data.invited_email || email, token: data.token })
      }
      toast('Household invite created', 'success')
      await loadHouseholds()
    } finally {
      setBusy(false)
    }
  }

  const handleAcceptInvite = async (e: Event) => {
    e.preventDefault()
    const token = acceptToken().trim()
    if (!token) return
    setBusy(true)
    try {
      const res = await apiFetch('/api/households/invites/accept', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast(data.error || 'Could not accept invite', 'error')
        return
      }
      setAcceptToken('')
      toast('Joined household', 'success')
      await loadHouseholds()
      props.onProfilesChanged?.()
      bumpProfileVersion()
    } finally {
      setBusy(false)
    }
  }

  const handleRemoveMember = async (householdId: number, targetUserId: number) => {
    setBusy(true)
    try {
      const res = await apiFetch(`/api/households/${householdId}/members/${targetUserId}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast(data.error || 'Could not remove member', 'error')
        return
      }
      toast('Household membership updated', 'success')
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
    householdId: number | null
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
        toast(data.error || 'Could not update profile visibility', 'error')
        return
      }
      toast('Profile visibility updated', 'success')
      await loadHouseholds()
      props.onProfilesChanged?.()
      bumpProfileVersion()
    } finally {
      setBusy(false)
    }
  }

  const handleSubmitTransfer = async (e: Event) => {
    e.preventDefault()
    const numericAmount = Number(amount())
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast('Enter a positive amount', 'error')
      return
    }
    setBusy(true)
    try {
      const res = await apiFetch('/api/transfers/cross-profile', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from_profile_id: fromProfileId(),
          from_account_id: fromAccountId(),
          to_profile_id: toProfileId(),
          to_account_id: toAccountId(),
          amount: numericAmount,
          date: date(),
          role: role(),
          description: description().trim(),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast(data.error || 'Could not record cross-profile transfer', 'error')
        return
      }
      setShowTransferModal(false)
      toast('Cross-profile transfer recorded', 'success')
      await loadBalances()
      bumpProfileVersion()
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteTransfer = async (groupId: string) => {
    setBusy(true)
    try {
      const res = await apiFetch(`/api/transfers/cross-profile/${encodeURIComponent(groupId)}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast(data.error || 'Could not reverse cross-profile transfer', 'error')
        return
      }
      toast('Cross-profile transfer reversed', 'success')
      await loadBalances()
      bumpProfileVersion()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div class={styles.stack} data-test-id="household-manager">
      {/* ── Cross-profile transfers & "Who owes whom" ── */}
      <div class={styles.sectionCard} data-test-id="who-owes-whom-card">
        <div class={styles.headerRow}>
          <div>
            <h3 class={styles.title}>Who owes whom</h3>
            <p class={styles.desc}>
              Track Borrowed and Reimbursements transfers between profiles. Combined household views
              automatically net internal pairs to zero.
            </p>
          </div>
          <Show when={props.profiles.length >= 2}>
            <button
              type="button"
              class={styles.btnPrimary}
              data-test-id="open-cross-transfer-btn"
              onClick={() => void openTransferModal()}
            >
              Record cross-profile transfer
            </button>
          </Show>
        </div>

        <Show
          when={balances().length > 0}
          fallback={
            <p class={styles.muted} data-test-id="who-owes-whom-settled">
              {props.profiles.length < 2
                ? 'Add or join a second profile to track cross-profile transfers and balances.'
                : 'All settled between profiles.'}
            </p>
          }
        >
          <div class={styles.list}>
            <For each={balances()}>
              {(entry) => (
                <div class={styles.balanceCard} data-test-id="who-owes-whom-row">
                  <span>
                    <strong>{entry.debtorProfileName}</strong> owes{' '}
                    <strong>{entry.creditorProfileName}</strong>
                  </span>
                  <span class={styles.balanceAmount}>{money(entry.amount)}</span>
                </div>
              )}
            </For>
          </div>
        </Show>

        <Show when={groups().length > 0}>
          <div class={styles.subHeading}>Recent cross-profile transfers</div>
          <div class={styles.list}>
            <For each={groups().slice(0, 8)}>
              {(g) => (
                <div class={styles.listRow} data-test-id="cross-transfer-history-row">
                  <div>
                    <div>
                      <strong>{g.description}</strong> · {g.fromProfileName} → {g.toProfileName}
                    </div>
                    <div class={styles.muted}>
                      {formatDate(g.date)} · {g.role} · {money(g.amount, g.currency)}
                    </div>
                  </div>
                  <button
                    type="button"
                    class={styles.btnDanger}
                    disabled={busy()}
                    onClick={() => void handleDeleteTransfer(g.transferGroupId)}
                  >
                    Reverse
                  </button>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>

      {/* ── Cloud Multi-User Households & Profile Visibility ── */}
      <Show when={isCloud()}>
        <div class={styles.sectionCard} data-test-id="cloud-households-card">
          <div class={styles.headerRow}>
            <div>
              <h3 class={styles.title}>Multi-user households &amp; sharing</h3>
              <p class={styles.desc}>
                Share a Joint profile with another account while keeping personal profiles private.
              </p>
            </div>
          </div>

          <form class={styles.inlineForm} onSubmit={(e) => void handleCreateHousehold(e)}>
            <input
              type="text"
              class={`${styles.input} ${styles.inputGrow}`}
              placeholder="New household name (e.g. Home)"
              value={newHouseholdName()}
              onInput={(e) => setNewHouseholdName(e.currentTarget.value)}
              data-test-id="household-create-name"
            />
            <button
              type="submit"
              class={styles.btnPrimary}
              disabled={busy() || !newHouseholdName().trim()}
              data-test-id="household-create-submit"
            >
              Create household
            </button>
          </form>

          <div class={styles.subHeading}>Accept an invite token</div>
          <form class={styles.inlineForm} onSubmit={(e) => void handleAcceptInvite(e)}>
            <input
              type="text"
              class={`${styles.input} ${styles.inputGrow}`}
              placeholder="Paste invite token"
              value={acceptToken()}
              onInput={(e) => setAcceptToken(e.currentTarget.value)}
              data-test-id="household-accept-token"
            />
            <button
              type="submit"
              class={styles.btnSecondary}
              disabled={busy() || !acceptToken().trim()}
              data-test-id="household-accept-submit"
            >
              Join household
            </button>
          </form>

          <Show when={households().length > 0}>
            <div class={styles.subHeading}>Your households</div>
            <For each={households()}>
              {(h) => (
                <div class={styles.householdBox} data-test-id={`household-box-${h.id}`}>
                  <div class={styles.householdHeader}>
                    <span class={styles.householdName}>{h.name}</span>
                    <span class={styles.roleBadge}>{h.role}</span>
                  </div>

                  <div class={styles.list}>
                    <For each={h.members}>
                      {(m) => (
                        <div class={styles.listRow}>
                          <span>
                            {m.email || m.username || `User #${m.user_id}`} ({m.role})
                          </span>
                          <Show
                            when={
                              m.is_self ||
                              h.role === 'owner' ||
                              (h.role === 'admin' && m.role !== 'owner')
                            }
                          >
                            <button
                              type="button"
                              class={styles.btnDanger}
                              disabled={busy()}
                              onClick={() => void handleRemoveMember(h.id, m.user_id)}
                            >
                              {m.is_self ? 'Leave' : 'Remove'}
                            </button>
                          </Show>
                        </div>
                      )}
                    </For>
                  </div>

                  <Show when={h.role === 'owner' || h.role === 'admin'}>
                    <div class={styles.subHeading}>Invite member</div>
                    <form
                      class={styles.inlineForm}
                      onSubmit={(e) => void handleSendInvite(h.id, e)}
                    >
                      <input
                        type="email"
                        class={`${styles.input} ${styles.inputGrow}`}
                        placeholder="partner@example.com"
                        value={inviteEmail()}
                        onInput={(e) => setInviteEmail(e.currentTarget.value)}
                        data-test-id="household-invite-email"
                      />
                      <select
                        class={styles.select}
                        value={inviteRole()}
                        onChange={(e) => setInviteRole(e.currentTarget.value as 'member' | 'admin')}
                      >
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                      </select>
                      <button
                        type="submit"
                        class={styles.btnPrimary}
                        disabled={busy() || !inviteEmail().trim()}
                        data-test-id="household-invite-submit"
                      >
                        Create invite
                      </button>
                    </form>
                  </Show>
                </div>
              )}
            </For>

            <Show when={issuedToken()}>
              {(tok) => (
                <div class={styles.tokenBanner} data-test-id="household-issued-token">
                  Share this one-time invite token with <strong>{tok().email}</strong>:
                  <code class={styles.tokenCode}>{tok().token}</code>
                </div>
              )}
            </Show>

            <Show when={ownedProfiles().length > 0}>
              <div class={styles.subHeading}>Profile visibility</div>
              <div class={styles.list}>
                <For each={ownedProfiles()}>
                  {(prof) => {
                    const currentVis = (): ProfileVisibility =>
                      prof.visibility === 'household_shared' ||
                      prof.visibility === 'household_summary'
                        ? prof.visibility
                        : 'private'
                    const defaultHouseholdId = () =>
                      prof.household_id ?? households()[0]?.id ?? null
                    return (
                      <div class={styles.listRow} data-test-id={`profile-visibility-${prof.id}`}>
                        <span>
                          <strong>{prof.name}</strong>
                        </span>
                        <div class={styles.inlineForm}>
                          <select
                            class={styles.select}
                            aria-label={`Visibility for ${prof.name}`}
                            value={currentVis()}
                            disabled={busy()}
                            onChange={(e) => {
                              const nextVis = e.currentTarget.value as ProfileVisibility
                              const nextHid = nextVis === 'private' ? null : defaultHouseholdId()
                              void handleUpdateVisibility(prof.id, nextVis, nextHid)
                            }}
                          >
                            {(Object.keys(VISIBILITY_LABELS) as ProfileVisibility[]).map((v) => (
                              <option value={v} selected={v === currentVis()}>
                                {VISIBILITY_LABELS[v]}
                              </option>
                            ))}
                          </select>
                          <Show when={currentVis() !== 'private' && households().length > 1}>
                            <select
                              class={styles.select}
                              aria-label={`Household for ${prof.name}`}
                              value={String(defaultHouseholdId() ?? '')}
                              disabled={busy()}
                              onChange={(e) => {
                                const hid = Number(e.currentTarget.value)
                                if (Number.isInteger(hid) && hid > 0) {
                                  void handleUpdateVisibility(prof.id, currentVis(), hid)
                                }
                              }}
                            >
                              <For each={households()}>
                                {(h) => (
                                  <option
                                    value={String(h.id)}
                                    selected={h.id === defaultHouseholdId()}
                                  >
                                    {h.name}
                                  </option>
                                )}
                              </For>
                            </select>
                          </Show>
                        </div>
                      </div>
                    )
                  }}
                </For>
              </div>
            </Show>
          </Show>
        </div>
      </Show>

      {/* ── Cross-Profile Transfer Modal ── */}
      <Show when={showTransferModal()}>
        <div
          class={styles.modalOverlay}
          onClick={() => {
            setShowTransferModal(false)
          }}
        >
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: () => setShowTransferModal(false) })
            }}
            class={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="cross-transfer-heading"
            data-test-id="cross-transfer-modal"
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <div class={styles.modalHeader}>
              <h3 id="cross-transfer-heading" class={styles.modalTitle}>
                Record cross-profile transfer
              </h3>
              <button
                type="button"
                class={styles.btnSecondary}
                onClick={() => setShowTransferModal(false)}
                aria-label="Close"
              >
                Close
              </button>
            </div>

            <form class={styles.formGrid} onSubmit={(e) => void handleSubmitTransfer(e)}>
              <div class={styles.fieldRow}>
                <label class={styles.field}>
                  <span class={styles.fieldLabel}>From profile</span>
                  <select
                    class={styles.select}
                    value={String(fromProfileId())}
                    onChange={(e) => {
                      const nextPid = Number(e.currentTarget.value)
                      setFromProfileId(nextPid)
                      const firstAcc = allAccounts().find((a) => a.profile_id === nextPid)
                      setFromAccountId(firstAcc?.id ?? 0)
                    }}
                  >
                    <For each={props.profiles}>
                      {(p) => (
                        <option value={String(p.id)} selected={p.id === fromProfileId()}>
                          {p.name}
                        </option>
                      )}
                    </For>
                  </select>
                </label>

                <label class={styles.field}>
                  <span class={styles.fieldLabel}>From account</span>
                  <select
                    class={styles.select}
                    value={String(fromAccountId())}
                    onChange={(e) => setFromAccountId(Number(e.currentTarget.value))}
                  >
                    <For each={fromAccounts()}>
                      {(a) => (
                        <option value={String(a.id)} selected={a.id === fromAccountId()}>
                          {a.name}
                        </option>
                      )}
                    </For>
                  </select>
                </label>
              </div>

              <div class={styles.fieldRow}>
                <label class={styles.field}>
                  <span class={styles.fieldLabel}>To profile</span>
                  <select
                    class={styles.select}
                    value={String(toProfileId())}
                    onChange={(e) => {
                      const nextPid = Number(e.currentTarget.value)
                      setToProfileId(nextPid)
                      const firstAcc = allAccounts().find((a) => a.profile_id === nextPid)
                      setToAccountId(firstAcc?.id ?? 0)
                    }}
                  >
                    <For each={props.profiles}>
                      {(p) => (
                        <option value={String(p.id)} selected={p.id === toProfileId()}>
                          {p.name}
                        </option>
                      )}
                    </For>
                  </select>
                </label>

                <label class={styles.field}>
                  <span class={styles.fieldLabel}>To account</span>
                  <select
                    class={styles.select}
                    value={String(toAccountId())}
                    onChange={(e) => setToAccountId(Number(e.currentTarget.value))}
                  >
                    <For each={toAccounts()}>
                      {(a) => (
                        <option value={String(a.id)} selected={a.id === toAccountId()}>
                          {a.name}
                        </option>
                      )}
                    </For>
                  </select>
                </label>
              </div>

              <div class={styles.fieldRow}>
                <label class={styles.field}>
                  <span class={styles.fieldLabel}>Amount</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    class={styles.input}
                    value={amount()}
                    onInput={(e) => setAmount(e.currentTarget.value)}
                    required
                    data-test-id="cross-transfer-amount"
                  />
                </label>

                <label class={styles.field}>
                  <span class={styles.fieldLabel}>Date</span>
                  <input
                    type="date"
                    class={styles.input}
                    value={date()}
                    onInput={(e) => setDate(e.currentTarget.value)}
                    required
                  />
                </label>
              </div>

              <label class={styles.field}>
                <span class={styles.fieldLabel}>Transfer type</span>
                <select
                  class={styles.select}
                  value={role()}
                  onChange={(e) => setRole(e.currentTarget.value as CrossProfileTransferRole)}
                  data-test-id="cross-transfer-role"
                >
                  {(Object.keys(ROLE_LABELS) as CrossProfileTransferRole[]).map((r) => (
                    <option value={r} selected={r === role()}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </label>

              <label class={styles.field}>
                <span class={styles.fieldLabel}>Description</span>
                <input
                  type="text"
                  class={styles.input}
                  placeholder="e.g. Shared rent advance"
                  value={description()}
                  onInput={(e) => setDescription(e.currentTarget.value)}
                  data-test-id="cross-transfer-description"
                />
              </label>

              <div class={styles.modalFooter}>
                <button
                  type="button"
                  class={styles.btnSecondary}
                  onClick={() => setShowTransferModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  class={styles.btnPrimary}
                  disabled={busy() || !fromAccountId() || !toAccountId()}
                  data-test-id="cross-transfer-submit"
                >
                  Save transfer
                </button>
              </div>
            </form>
          </div>
        </div>
      </Show>
    </div>
  )
}
