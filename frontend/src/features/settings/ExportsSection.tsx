/**
 * Settings, the exports tab: moved out of features/Settings.tsx as it was (no change in behaviour).
 */
import { For, Show } from 'solid-js'
import DangerZone from '../../components/DangerZone'
import { Field, FormNotice, SubmitButton } from '../../components/form'
import HouseholdManager from '../../components/HouseholdManager'
import InfoTip from '../../components/InfoTip'
import Toggle from '../../components/Toggle'
import { SwitchToOwnProfile } from '../../components/TotalsOnlyPage'
import { TOTALS_ONLY_REASON } from '../../core/loadFailure'
import { activeIsTotalsOnly, isOwn } from '../../core/profileAccess'
import { saveChartExportSettings } from '../../utils/chartExportSettings'
import { dialogFocus } from '../../utils/dialogFocus'
import styles from '../SettingsPage.module.css'
import { Reports } from './Reports'
import {
  CardHead,
  HOUSEHOLD_LOCKED_HINT,
  IconDownload,
  IconFileText,
  IconImage,
  IconUsers,
} from './settingsUi'
import type { ChartExportSettings } from '../../utils/chartExportSettings'
import type { SettingsState } from './settingsState'

export function ExportsSection(props: { state: SettingsState }) {
  const {
    chartExportSettings,
    setChartExportSettings,
    csvExporting,
    exportFormat,
    setExportFormat,
    prettyPrintJson,
    setPrettyPrintJson,
    restoringBackup,
    handleExport,
    handleCsvExport,
    handleRestoreBackup,
    handleReset,
    appState,
    editButtonRef,
    closeRename,
    renameForm,
    renamingRow,
    handleDeleteProfile,
    allProfiles,
    householdIds,
    lockedProfileId,
    loadHouseholdProfiles,
    toggleHouseholdProfile,
    selectAllHousehold,
    clearHousehold,
  } = props.state
  let restoreBackupInput: HTMLInputElement | undefined
  return (
    <>
      <div class={styles.card}>
        <CardHead icon={<IconFileText />} title="PDF reports" />
        <Reports />
      </div>

      <div class={styles.card}>
        <CardHead
          icon={<IconImage />}
          title="Chart export"
          info={{
            text: 'The background of charts exported as PNG. Transparent works best on light backgrounds; White or Dark look the same wherever the image goes.',
            testId: 'settings-chart-export-info',
          }}
        />
        <div class={styles.formGroup}>
          <label class={styles.formLabel}>Background</label>
          <select
            class={styles.formControl}
            value={chartExportSettings().background}
            onchange={(e) => {
              const updated: ChartExportSettings = {
                ...chartExportSettings(),
                background: e.currentTarget.value as ChartExportSettings['background'],
              }
              setChartExportSettings(updated)
              saveChartExportSettings(updated)
            }}
            style="max-width: 340px;"
          >
            <option value="transparent">Transparent</option>
            <option value="white">White</option>
            <option value="dark">Dark</option>
            <option value="theme">Match Theme</option>
          </select>
        </div>
      </div>

      <div class={styles.card}>
        <CardHead
          icon={<IconUsers />}
          title="Household view"
          info={{
            text: 'Combines the data of the profiles you tick here into one view.',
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
        <div style="margin-top: 24px; padding-top: 20px; border-top: 1px dashed var(--border);">
          {/* The tip overhangs: 20 px of padding above the line and 12 px of margin below. Restore's
              own confirmation says again that it replaces every profile. */}
          <div style="font-size: 14px; color: var(--text); font-weight: 600; margin-bottom: 12px; display: flex; align-items: center; gap: 6px;">
            <div style="width: 16px; height: 16px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
              <IconDownload />
            </div>
            <span>Export Household Data</span>
            <InfoTip
              text="A full backup includes every profile. Resource exports use the selected household. Restore replaces every profile in the current storage location."
              label="About Export Household Data"
              testId="settings-household-export-info"
              overhang
            />
          </div>
          <div style="margin-bottom: 12px; display: flex; align-items: center; gap: 8px;">
            <label style="font-size: 13px; color: var(--text-secondary);">Export Format:</label>
            <select
              class={styles.formControl}
              value={exportFormat()}
              onchange={(e) => setExportFormat(e.currentTarget.value)}
              style="max-width: 120px;"
            >
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </select>

            <Show when={exportFormat() === 'json'}>
              <div style="margin-left: 16px; display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 13px; color: var(--text-secondary);">Format JSON</span>
                <Toggle
                  checked={prettyPrintJson}
                  onChange={setPrettyPrintJson}
                  aria-label="Format JSON"
                />
              </div>
            </Show>
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 8px;">
            <button class={styles.btnSecondary} onclick={handleExport}>
              Export Full Backup (JSON)
            </button>
            <input
              ref={restoreBackupInput}
              type="file"
              accept=".json,application/json"
              style="display: none;"
              onchange={(event) => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                if (file) void handleRestoreBackup(file)
              }}
            />
            <button
              class={styles.btnSecondary}
              onclick={() => restoreBackupInput?.click()}
              disabled={restoringBackup()}
            >
              {restoringBackup() ? 'Restoring...' : 'Restore Backup'}
            </button>
            <Show when={!activeIsTotalsOnly()}>
              {[
                { type: 'transactions', label: 'Transactions' },
                { type: 'categories', label: 'Categories' },
                { type: 'budgets', label: 'Budgets' },
                { type: 'accounts', label: 'Accounts' },
                { type: 'loans', label: 'Loans' },
                { type: 'recurring', label: 'Recurring' },
              ].map(({ type, label }) => (
                <button
                  class={styles.btnSecondary}
                  onclick={() => handleCsvExport(type)}
                  disabled={csvExporting() === type}
                >
                  {csvExporting() === type
                    ? 'Exporting...'
                    : `${label} (${exportFormat().toUpperCase()})`}
                </button>
              ))}
            </Show>
          </div>
          {/* The resource exports are single records, which a profile shared as totals
              only keeps with its owner: the reason and the way back instead. */}
          <Show when={activeIsTotalsOnly()}>
            <div
              style="margin-top: 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px;"
              data-test-id="export-totals-only"
            >
              <span style="font-size: 13px; color: var(--text-secondary);">
                {TOTALS_ONLY_REASON}
              </span>
              <SwitchToOwnProfile class={styles.btnSecondary} testId="export-totals-only-switch" />
            </div>
          </Show>
        </div>
      </div>
      <HouseholdManager
        profiles={allProfiles()}
        onProfilesChanged={() => void loadHouseholdProfiles()}
      />
      <DangerZone
        profiles={appState.profiles.filter(isOwn)}
        onReset={handleReset}
        onDeleteProfile={handleDeleteProfile}
      />
    </>
  )
}
