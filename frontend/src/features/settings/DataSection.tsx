/**
 * Settings, Data: backup and export, PDF reports, chart export, storage, API access (a
 * subview) and, last, the Danger zone.
 */
import { Show } from 'solid-js'
import DangerZone from '../../components/DangerZone'
import Toggle from '../../components/Toggle'
import { SwitchToOwnProfile } from '../../components/TotalsOnlyPage'
import { PAGES } from '../../core/pages.messages'
import { activeIsTotalsOnly, isOwn } from '../../core/profileAccess'
import { isViewVisible } from '../../core/settingsStore'
import { SHARED_PROFILE } from '../../core/sharedProfile.messages'
import { getStorageMode } from '../../core/storage/storageFactory'
import { saveChartExportSettings } from '../../utils/chartExportSettings'
import styles from '../SettingsPage.module.css'
import { DATA } from './data.messages'
import { KeptHere } from './KeptHere'
import { Reports } from './Reports'
import { SETTINGS } from './settings.messages'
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
import type { ExportKind, SettingsState } from './settingsState'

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
  const exportable = (): { type: ExportKind; label: string }[] => [
    { type: 'transactions', label: PAGES.transactions },
    { type: 'categories', label: PAGES.categories },
    { type: 'budgets', label: PAGES.budgets },
    { type: 'accounts', label: PAGES.accounts },
    { type: 'loans', label: PAGES.loans },
    { type: 'recurring', label: DATA.recurring },
  ]
  return (
    <>
      <div class={styles.card} data-test-id="settings-backup">
        <CardHead
          icon={<IconDownload />}
          title={DATA.backup}
          info={{
            // In local-first it says how long the browser keeps the data too: one "i" per card
            // keeps KeptHere's rows on one line at 320 px.
            text:
              getStorageMode() === 'serverless'
                ? `${DATA.backupInfo} ${DATA.keptInfo}`
                : DATA.backupInfo,
            testId: 'settings-backup-info',
          }}
        />
        {/* Data only in this browser: whether it keeps it, and the last backup's date. */}
        <Show when={getStorageMode() === 'serverless'}>
          <KeptHere />
        </Show>
        <div class={styles.actionsRow}>
          <button class={styles.btnSecondary} onclick={handleExport}>
            {DATA.exportBackup}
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
            {restoringBackup() ? DATA.restoring : DATA.restoreBackup}
          </button>
        </div>
      </div>

      <div class={styles.card} data-test-id="settings-export">
        <CardHead
          icon={<IconFileText />}
          title={DATA.export}
          info={{
            text: DATA.exportInfo,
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
                {SHARED_PROFILE.totalsOnly}
              </span>
              <SwitchToOwnProfile class={styles.btnSecondary} testId="export-totals-only-switch" />
            </div>
          }
        >
          <div class={styles.actionsRow} style="margin-bottom: 12px;">
            <label class={styles.rowLabel} for="settings-export-format">
              {DATA.format}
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
              <span class={styles.rowLabel}>{DATA.prettyJson}</span>
              <Toggle
                checked={prettyPrintJson}
                onChange={setPrettyPrintJson}
                aria-label={DATA.prettyJson}
              />
            </Show>
          </div>
          <div class={styles.actionsRow}>
            {exportable().map(({ type, label }) => (
              <button
                class={styles.btnSecondary}
                onclick={() => handleCsvExport(type)}
                disabled={csvExporting() === type}
              >
                {csvExporting() === type
                  ? DATA.exporting
                  : `${label} (${exportFormat().toUpperCase()})`}
              </button>
            ))}
          </div>
        </Show>
      </div>

      <div class={styles.card}>
        <CardHead icon={<IconFileText />} title={DATA.pdfReports} />
        <Reports />
      </div>
      <div class={styles.card}>
        <CardHead
          icon={<IconImage />}
          title={DATA.chartExport}
          info={{
            text: DATA.chartExportInfo,
            testId: 'settings-chart-export-info',
          }}
        />
        <div class={styles.formGroup}>
          <label class={styles.formLabel}>{DATA.background}</label>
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
            <option value="transparent">{DATA.transparent}</option>
            <option value="white">{DATA.white}</option>
            <option value="dark">{DATA.dark}</option>
            <option value="theme">{DATA.matchTheme}</option>
          </select>
        </div>
      </div>
      <div class={styles.card} data-tour="settings-storage">
        <CardHead icon={<IconDatabase />} title={DATA.storage} />
        <select
          class={styles.formControl}
          value={storageMode()}
          onchange={handleStorageModeChange}
          disabled={migrating()}
          style="max-width: 340px;"
        >
          <option value="self-hosted">{DATA.onServer}</option>
          <option value="serverless">{DATA.inBrowser}</option>
        </select>
        {showStorageWarning() && storageMode() === 'serverless' && (
          <div class={styles.warningBox}>
            <strong>{DATA.toLocal}</strong>
            <p style="margin-top: 8px; color: var(--text-secondary); font-size: 13px;">
              {DATA.toLocalInfo}
            </p>
            <div class={styles.row}>
              <span class={styles.rowLabel} style="font-size: 13px; color: var(--text-secondary);">
                {DATA.takeToBrowser}
              </span>
              <Toggle
                checked={migrateDataEnabled}
                onChange={(v) => setMigrateDataEnabled(v)}
                aria-label={DATA.takeToBrowserLabel}
              />
            </div>
            <button
              class={styles.btnPrimary}
              onclick={applyStorageMode}
              disabled={migrating()}
              style="margin-top: 12px;"
            >
              {migrating()
                ? DATA.migrating
                : migrateDataEnabled()
                  ? DATA.migrateAndSwitch
                  : DATA.toLocal}
            </button>
          </div>
        )}
        {showStorageWarning() && storageMode() === 'self-hosted' && (
          <div class={styles.warningBox}>
            <strong>{DATA.toServer}</strong>
            <p style="margin-top: 8px; color: var(--text-secondary); font-size: 13px;">
              {DATA.toServerInfo}
            </p>
            <div class={styles.row}>
              <span class={styles.rowLabel} style="font-size: 13px; color: var(--text-secondary);">
                {DATA.takeToAccount}
              </span>
              <Toggle
                checked={migrateDataEnabled}
                onChange={(v) => setMigrateDataEnabled(v)}
                aria-label={DATA.takeToAccountLabel}
              />
            </div>
            <button
              class={styles.btnPrimary}
              onclick={applyStorageMode}
              disabled={migrating()}
              style="margin-top: 12px;"
            >
              {migrating()
                ? DATA.migrating
                : migrateDataEnabled()
                  ? DATA.migrateAndSwitch
                  : DATA.toServer}
            </button>
          </div>
        )}
        {!showStorageWarning() && storageMode() === 'serverless' && (
          <p style="margin-top: 12px; color: var(--text-secondary); font-size: 13px;">
            {DATA.localNow}
          </p>
        )}
        {!showStorageWarning() && storageMode() === 'self-hosted' && (
          <p style="margin-top: 12px; color: var(--text-secondary); font-size: 13px;">
            {DATA.serverNow}
          </p>
        )}
      </div>
      <Show when={isViewVisible('api', getStorageMode())}>
        <SubviewRow
          icon={<IconApi />}
          title={SETTINGS.apiAccess}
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
