/**
 * Settings, Data: backup and export, PDF reports, chart export, storage, API access (a
 * subview) and, last, the Danger zone.
 */
import { Show } from 'solid-js'
import DangerZone from '../../components/DangerZone'
import Toggle from '../../components/Toggle'
import { SwitchToOwnProfile } from '../../components/TotalsOnlyPage'
import { TOTALS_ONLY_REASON } from '../../core/loadFailure'
import { activeIsTotalsOnly, isOwn } from '../../core/profileAccess'
import { isViewVisible } from '../../core/settingsStore'
import { getStorageMode } from '../../core/storage/storageFactory'
import { saveChartExportSettings } from '../../utils/chartExportSettings'
import styles from '../SettingsPage.module.css'
import { KEPT_INFO, KeptHere } from './KeptHere'
import { Reports } from './Reports'
import {
  CardHead,
  IconApi,
  IconDatabase,
  IconDownload,
  IconFileText,
  IconImage,
  SubviewRow,
} from './settingsUi'
import type { ChartExportSettings } from '../../utils/chartExportSettings'
import type { SettingsState } from './settingsState'

export function DataSection(props: { state: SettingsState }) {
  const {
    chartExportSettings,
    setChartExportSettings,
    storageMode,
    showStorageWarning,
    migrateDataEnabled,
    setMigrateDataEnabled,
    migrating,
    handleStorageModeChange,
    applyStorageMode,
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
    handleDeleteProfile,
    apiTokenCountWords,
    openView,
  } = props.state
  let restoreBackupInput: HTMLInputElement | undefined
  return (
    <>
      <div class={styles.card} data-test-id="settings-backup">
        <CardHead
          icon={<IconDownload />}
          title="Backup"
          info={{
            text: `A backup holds every profile. Restoring one replaces every profile in the current storage location.${getStorageMode() === 'serverless' ? ` ${KEPT_INFO}` : ''}`,
            testId: 'settings-backup-info',
          }}
        />
        {/* Data only in this browser: whether it keeps it, and the last backup's date. */}
        <Show when={getStorageMode() === 'serverless'}>
          <KeptHere />
        </Show>
        <div class={styles.actionsRow}>
          <button class={styles.btnSecondary} onclick={handleExport}>
            Export full backup (JSON)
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
            {restoringBackup() ? 'Restoring...' : 'Restore backup'}
          </button>
        </div>
      </div>

      <div class={styles.card} data-test-id="settings-export">
        <CardHead
          icon={<IconFileText />}
          title="Export"
          info={{
            text: 'Each export holds the profiles shown together (Household).',
            testId: 'settings-household-export-info',
          }}
        />
        <Show
          when={!activeIsTotalsOnly()}
          fallback={
            // The resource exports are single records, which a profile shared as totals only
            // keeps with its owner: the reason and the way back instead.
            <div class={styles.actionsRow} data-test-id="export-totals-only">
              <span style="font-size: 13px; color: var(--text-secondary);">
                {TOTALS_ONLY_REASON}
              </span>
              <SwitchToOwnProfile class={styles.btnSecondary} testId="export-totals-only-switch" />
            </div>
          }
        >
          <div class={styles.actionsRow} style="margin-bottom: 12px;">
            <label class={styles.rowLabel} for="settings-export-format">
              Format
            </label>
            <select
              id="settings-export-format"
              class={styles.formControl}
              value={exportFormat()}
              onchange={(e) => setExportFormat(e.currentTarget.value)}
              style="max-width: 120px;"
            >
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </select>
            <Show when={exportFormat() === 'json'}>
              <span class={styles.rowLabel}>Format JSON</span>
              <Toggle
                checked={prettyPrintJson}
                onChange={setPrettyPrintJson}
                aria-label="Format JSON"
              />
            </Show>
          </div>
          <div class={styles.actionsRow}>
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
          </div>
        </Show>
      </div>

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
      <div class={styles.card} data-tour="settings-storage">
        <CardHead icon={<IconDatabase />} title="Storage" />
        <select
          class={styles.formControl}
          value={storageMode()}
          onchange={handleStorageModeChange}
          disabled={migrating()}
          style="max-width: 340px;"
        >
          <option value="self-hosted">Server (Cloud Database)</option>
          <option value="serverless">Local (Browser Storage)</option>
        </select>
        {showStorageWarning() && storageMode() === 'serverless' && (
          <div class={styles.warningBox}>
            <strong>Switch to Local Mode</strong>
            <p style="margin-top: 8px; color: var(--text-secondary); font-size: 13px;">
              Your data will stay in this browser. Your other devices won't see it unless you export
              it here and import it there.
            </p>
            <div class={styles.row}>
              <span class={styles.rowLabel} style="font-size: 13px; color: var(--text-secondary);">
                Migrate all profiles from cloud storage to this browser
              </span>
              <Toggle
                checked={migrateDataEnabled}
                onChange={(v) => setMigrateDataEnabled(v)}
                aria-label="Migrate existing data to browser storage"
              />
            </div>
            <button
              class={styles.btnPrimary}
              onclick={applyStorageMode}
              disabled={migrating()}
              style="margin-top: 12px;"
            >
              {migrating()
                ? 'Migrating...'
                : migrateDataEnabled()
                  ? 'Migrate & Switch'
                  : 'Switch to Local Mode'}
            </button>
          </div>
        )}
        {showStorageWarning() && storageMode() === 'self-hosted' && (
          <div class={styles.warningBox}>
            <strong>Switch to Server Mode</strong>
            <p style="margin-top: 8px; color: var(--text-secondary); font-size: 13px;">
              Your data will be kept in your account, the same on every device you sign in on.
            </p>
            <div class={styles.row}>
              <span class={styles.rowLabel} style="font-size: 13px; color: var(--text-secondary);">
                Migrate all browser profiles to your cloud account
              </span>
              <Toggle
                checked={migrateDataEnabled}
                onChange={(v) => setMigrateDataEnabled(v)}
                aria-label="Migrate existing browser data to cloud storage"
              />
            </div>
            <button
              class={styles.btnPrimary}
              onclick={applyStorageMode}
              disabled={migrating()}
              style="margin-top: 12px;"
            >
              {migrating()
                ? 'Migrating...'
                : migrateDataEnabled()
                  ? 'Migrate & Switch'
                  : 'Switch to Server Mode'}
            </button>
          </div>
        )}
        {!showStorageWarning() && storageMode() === 'serverless' && (
          <p style="margin-top: 12px; color: var(--text-secondary); font-size: 13px;">
            Local mode: your data stays in this browser and works offline.
          </p>
        )}
        {!showStorageWarning() && storageMode() === 'self-hosted' && (
          <p style="margin-top: 12px; color: var(--text-secondary); font-size: 13px;">
            Your data is kept in your account, the same on every device you sign in on.
          </p>
        )}
      </div>
      <Show when={isViewVisible('api', getStorageMode())}>
        <SubviewRow
          icon={<IconApi />}
          title="API access"
          state={apiTokenCountWords()}
          testId="settings-row-api"
          onOpen={() => {
            openView('api')
          }}
        />
      </Show>
      <DangerZone
        profiles={appState.profiles.filter(isOwn)}
        onReset={handleReset}
        onDeleteProfile={handleDeleteProfile}
      />
    </>
  )
}
