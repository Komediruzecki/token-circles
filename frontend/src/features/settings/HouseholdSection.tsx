/**
 * Settings, Household: the profiles, which ones show together and their totals, sharing
 * and Who owes whom.
 */
import { For, Show } from 'solid-js'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import HouseholdManager from '../../components/HouseholdManager'
import { dialogFocus } from '../../utils/dialogFocus'
import styles from '../SettingsPage.module.css'
import { CardHead, HOUSEHOLD_LOCKED_HINT, IconUsers } from './settingsUi'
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
          title="Profiles"
          info={{
            text: 'The profiles you tick show together, in every page and total.',
            testId: 'settings-household-view-info',
          }}
        />
        <Show
          when={allProfiles().length > 0}
          fallback={
            <button class={styles.btnSecondary} onclick={loadHouseholdProfiles}>
              Load Profiles
            </button>
          }
        >
          <div style="margin-bottom: 12px; display: flex; gap: 8px;">
            <button
              class={styles.btnSecondary}
              style="padding: 4px 12px; font-size: 12px;"
              onclick={selectAllHousehold}
            >
              Select All
            </button>
            <button
              class={styles.btnSecondary}
              style="padding: 4px 12px; font-size: 12px;"
              onclick={clearHousehold}
            >
              Clear
            </button>
          </div>
          <div style="max-height: 200px; overflow-y: auto;">
            <span id="household-locked-hint" hidden>
              {HOUSEHOLD_LOCKED_HINT}
            </span>
            <For each={allProfiles()}>
              {(profile) => (
                <div
                  data-test-id={`household-profile-${profile.id}`}
                  title={profile.id === lockedProfileId() ? HOUSEHOLD_LOCKED_HINT : undefined}
                  style={{
                    display: 'flex',
                    'flex-wrap': 'wrap',
                    'align-items': 'center',
                    gap: '10px',
                    padding: '8px 0',
                    'border-bottom': '1px solid var(--border)',
                  }}
                >
                  <label
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      gap: '10px',
                      cursor: profile.id === lockedProfileId() ? 'default' : 'pointer',
                    }}
                  >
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
                          title="Rename profile"
                          style="margin-left: auto; padding: 2px 6px; font-size: 11px; opacity: 0.6;"
                        >
                          Edit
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
                            Active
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
                          label={`New name for ${profile.name}`}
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
                          Save
                        </SubmitButton>
                        <button
                          type="button"
                          class={styles.iconBtn}
                          onclick={() => {
                            closeRename(profile.id)
                          }}
                          style="padding: 2px 6px; font-size: 11px; opacity: 0.6;"
                        >
                          Cancel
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
              Household Overview
            </div>
            <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
              <thead>
                <tr style="border-bottom: 2px solid var(--border);">
                  <th style="text-align: left; padding: 6px 8px; color: var(--text-secondary); font-weight: 600;">
                    Profile
                  </th>
                  <th style="text-align: right; padding: 6px 8px; color: var(--text-secondary); font-weight: 600;">
                    Txns
                  </th>
                  <th style="text-align: right; padding: 6px 8px; color: var(--text-secondary); font-weight: 600;">
                    Accts
                  </th>
                  <th style="text-align: right; padding: 6px 8px; color: var(--text-secondary); font-weight: 600;">
                    Budgets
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
                  <td style="padding: 6px 8px; color: var(--text);">Total</td>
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
