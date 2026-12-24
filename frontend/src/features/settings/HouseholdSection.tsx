/**
 * Settings, Household: the profiles, which ones show together and their totals, sharing
 * and Who owes whom.
 */
import { For, Show } from 'solid-js'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import HouseholdManager from '../../components/HouseholdManager'
import { PAGES } from '../../core/pages.messages'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import styles from '../SettingsPage.module.css'
import { HOUSEHOLD } from './household.messages'
import { CardHead, IconUsers } from './settingsUi'
import type { SettingsState } from './settingsState'

export function HouseholdSection(props: { state: SettingsState }) {
  const {
    editButtonRef,
    closeRename,
    renameForm,
    renamingRow,
    allProfiles,
    householdIds,
    lockedProfileId,
    loadHouseholdProfiles,
    toggleHouseholdProfile,
    selectAllHousehold,
    clearHousehold,
  } = props.state
  return (
    <>
      <div class={styles.card}>
        <CardHead
          icon={<IconUsers />}
          title={HOUSEHOLD.profiles}
          info={{
            text: HOUSEHOLD.profilesInfo,
            testId: 'settings-household-view-info',
          }}
        />
        <Show
          when={allProfiles().length > 0}
          fallback={
            <button class={styles.btnSecondary} onclick={loadHouseholdProfiles}>
              {HOUSEHOLD.loadProfiles}
            </button>
          }
        >
          <div style="margin-bottom: 12px; display: flex; gap: 8px;">
            <button
              class={styles.btnSecondary}
              style="padding: 4px 12px; font-size: 13px;"
              onclick={selectAllHousehold}
            >
              {HOUSEHOLD.selectAll}
            </button>
            <button
              class={styles.btnSecondary}
              style="padding: 4px 12px; font-size: 13px;"
              onclick={clearHousehold}
            >
              {HOUSEHOLD.clearSelection}
            </button>
          </div>
          <div style="max-height: 200px; overflow-y: auto;">
            <span id="household-locked-hint" hidden>
              {HOUSEHOLD.lockedHint}
            </span>
            <For each={allProfiles()}>
              {(profile) => (
                <div
                  data-test-id={`household-profile-${profile.id}`}
                  title={profile.id === lockedProfileId() ? HOUSEHOLD.lockedHint : undefined}
                  style={{
                    display: 'flex',
                    'flex-wrap': 'wrap',
                    'align-items': 'center',
                    gap: '10px',
                    padding: '8px 0',
                    'border-bottom': '1px solid var(--border)',
                  }}
                >
                  <label class={styles.householdPick}>
                    <input
                      type="checkbox"
                      class={styles.checkbox}
                      checked={
                        householdIds().includes(profile.id) || profile.id === lockedProfileId()
                      }
                      disabled={profile.id === lockedProfileId()}
                      aria-describedby={
                        profile.id === lockedProfileId() ? 'household-locked-hint' : undefined
                      }
                      onchange={() => {
                        toggleHouseholdProfile(profile.id)
                      }}
                    />
                    <span
                      class={renamingRow(profile.id) ? styles.visuallyHidden : undefined}
                      style="font-size: 14px; color: var(--text);"
                    >
                      {profile.name}
                    </span>
                  </label>
                  <Show
                    when={renamingRow(profile.id)}
                    fallback={
                      <>
                        <button
                          ref={editButtonRef(profile.id)}
                          class={styles.iconBtn}
                          onclick={() => {
                            renameForm.open(profile)
                          }}
                          title={HOUSEHOLD.renameProfile}
                          style="margin-left: auto; padding: 2px 10px; font-size: 13px;"
                        >
                          {WORDS.edit}
                        </button>
                        <Show when={profile.id === lockedProfileId()}>
                          <span
                            data-test-id="household-active-badge"
                            style="display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--text-secondary);"
                          >
                            <svg
                              width="11"
                              height="11"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              aria-hidden="true"
                            >
                              <rect x="5" y="11" width="14" height="10" rx="2" />
                              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                            </svg>
                            {HOUSEHOLD.active}
                          </span>
                        </Show>
                      </>
                    }
                  >
                    <form
                      ref={(el) => {
                        // Opens in place: Escape cancels it only from inside it.
                        dialogFocus(el, {
                          inPlace: true,
                          onEscape: () => {
                            closeRename(profile.id)
                          },
                        })
                      }}
                      {...renameForm.attrs}
                      class={styles.householdRename}
                    >
                      <FormNotice form={renameForm} />
                      <div class={styles.householdRenameRow}>
                        <Field
                          form={renameForm}
                          name="name"
                          label={HOUSEHOLD.newNameFor({ name: profile.name })}
                          labelClass={styles.visuallyHidden}
                          class={styles.householdRenameField}
                        >
                          {(control) => (
                            <input
                              {...control}
                              data-test-id="household-rename-input"
                              value={renameForm.values.name}
                              onInput={(e) => renameForm.set('name', e.currentTarget.value)}
                              required
                            />
                          )}
                        </Field>
                        <SubmitButton
                          class={styles.iconBtn}
                          busy={renameForm.submitting()}
                          unchanged={renameForm.unchanged()}
                          style="padding: 2px 6px; font-size: 11px; color: var(--primary-text);"
                        >
                          {WORDS.save}
                        </SubmitButton>
                        <button
                          type="button"
                          class={styles.iconBtn}
                          onclick={() => {
                            closeRename(profile.id)
                          }}
                          style="padding: 2px 6px; font-size: 11px; opacity: 0.6;"
                        >
                          {WORDS.cancel}
                        </button>
                      </div>
                    </form>
                  </Show>
                </div>
              )}
            </For>
          </div>
        </Show>
        <Show when={allProfiles().length > 0}>
          <div style="margin-top: 16px;">
            <div style="font-size: 12px; color: var(--text-secondary); margin-bottom: 8px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">
              {HOUSEHOLD.overview}
            </div>
            <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
              <thead>
                <tr style="border-bottom: 2px solid var(--border);">
                  <th style="text-align: left; padding: 6px 8px; color: var(--text-secondary); font-weight: 600;">
                    {HOUSEHOLD.profile}
                  </th>
                  <th style="text-align: right; padding: 6px 8px; color: var(--text-secondary); font-weight: 600;">
                    {HOUSEHOLD.entries}
                  </th>
                  <th style="text-align: right; padding: 6px 8px; color: var(--text-secondary); font-weight: 600;">
                    {HOUSEHOLD.accounts}
                  </th>
                  <th style="text-align: right; padding: 6px 8px; color: var(--text-secondary); font-weight: 600;">
                    {PAGES.budgets}
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={allProfiles().filter((p) => householdIds().includes(p.id))}>
                  {(profile) => (
                    <tr style="border-bottom: 1px solid var(--border);">
                      <td style="padding: 6px 8px; color: var(--text);">{profile.name}</td>
                      <td style="padding: 6px 8px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums;">
                        {profile.transaction_count ?? 0}
                      </td>
                      <td style="padding: 6px 8px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums;">
                        {profile.account_count ?? 0}
                      </td>
                      <td style="padding: 6px 8px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums;">
                        {profile.budget_count ?? 0}
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
              <tfoot>
                <tr style="border-top: 2px solid var(--border); font-weight: 600;">
                  <td style="padding: 6px 8px; color: var(--text);">{HOUSEHOLD.total}</td>
                  <td style="padding: 6px 8px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums;">
                    {allProfiles()
                      .filter((p) => householdIds().includes(p.id))
                      .reduce((sum, p) => sum + (p.transaction_count ?? 0), 0)}
                  </td>
                  <td style="padding: 6px 8px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums;">
                    {allProfiles()
                      .filter((p) => householdIds().includes(p.id))
                      .reduce((sum, p) => sum + (p.account_count ?? 0), 0)}
                  </td>
                  <td style="padding: 6px 8px; text-align: right; color: var(--text); font-variant-numeric: tabular-nums;">
                    {allProfiles()
                      .filter((p) => householdIds().includes(p.id))
                      .reduce((sum, p) => sum + (p.budget_count ?? 0), 0)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Show>
      </div>
      <HouseholdManager
        profiles={allProfiles()}
        onProfilesChanged={() => void loadHouseholdProfiles()}
      />
    </>
  )
}
