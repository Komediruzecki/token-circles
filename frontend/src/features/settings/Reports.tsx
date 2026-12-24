/**
 * Settings, PDF reports: moved out of features/Settings.tsx as it was (no change in behaviour).
 */
import { createSignal, For } from 'solid-js'
import { monthName } from '../../../../shared/dateFormat'
import { toast } from '../../core/api.js'
import { apiFetch } from '../../core/apiFetch'
import { profileReadScope, profileRequestHeaders } from '../../core/apiProfileScope'
import { getProfileVersion } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { refetchOnActive } from '../../core/pageVisibility'
import { period } from '../../core/periodStore'
import { loadChartExportSettings } from '../../utils/chartExportSettings'
import { toYYYYMM } from '../../utils/period'
import { annualSpan, spanMonths } from '../../utils/reportSpan'
import { saveFile } from '../../utils/saveFile'
import styles from '../SettingsPage.module.css'
import { REPORTS } from './reports.messages'

export function Reports() {
  // Seed from the global focus period so Reports opens on the period you were just
  // viewing; the report-type + full-year (month 0) selects stay report-specific.
  const [seedYear, seedMonth] = toYYYYMM(period()).split('-').map(Number)
  const [reportYear, setReportYear] = createSignal(seedYear)
  const [reportMonth, setReportMonth] = createSignal(seedMonth)
  const [reportType, setReportType] = createSignal<'monthly' | 'tax' | 'pl' | 'annual'>('monthly')
  const [reportLoading, setReportLoading] = createSignal<string | null>(null)
  const [availableYears, setAvailableYears] = createSignal<number[]>([new Date().getFullYear()])
  // The year the picker shows is the year a report is made for. A seeded year it does not offer
  // (one without transactions) left the select on its first option while the report used the
  // seed, so such a year gives way to this one, which is always offered.
  const year = () =>
    availableYears().includes(reportYear()) ? reportYear() : new Date().getFullYear()
  /** This year's annual report runs to the current month; the picker says how far. */
  const soFar = () => {
    const full = reportType() === 'annual' || (reportType() === 'monthly' && reportMonth() === 0)
    const span = annualSpan(year())
    return full && span.soFar ? REPORTS.soFar({ year: year(), months: spanMonths(span) }) : null
  }

  // The years come from the transactions table, so any transaction write can add or remove one.
  // Settings stays open over a switch of profile, so the last one's years go as the read starts.
  let yearsOf: string | null = null
  refetchOnActive(
    'settings',
    () => [getProfileVersion(), entityVersion('transactions')],
    () => {
      const currentYear = new Date().getFullYear()
      const scope = profileReadScope()
      if (scope !== yearsOf) setAvailableYears([currentYear])
      yearsOf = scope
      // Use the shared builder rather than reading the two localStorage keys by hand: hand-rolled
      // copies passed `selectedProfileIds` straight through, so they reproduced the split-brain
      // (a read set that omits the profile being written to) even after it was fixed at the seam.
      const headers: Record<string, string> = profileRequestHeaders('household')
      apiFetch('/api/analytics/distinct-years', { credentials: 'include', headers })
        .then((r) => r.json())
        .then((data) => {
          if (scope !== yearsOf) return
          const years: number[] = data.years || []
          if (!years.includes(currentYear)) years.unshift(currentYear)
          setAvailableYears(years.sort((a, b) => b - a))
        })
        .catch(() => {
          if (scope === yearsOf) setAvailableYears([currentYear])
        })
    }
  )

  // Rich PDFs (charts) are always composed client-side with jsPDF + Chart.js —
  // the worker cannot render canvas, so its /api/reports/*-pdf endpoints are
  // text-only. In self-hosted mode the generators fetch their DATA from the API.
  const reportIsDark = (): boolean => {
    const exportSettings = loadChartExportSettings()
    if (exportSettings.background === 'dark') return true
    if (exportSettings.background === 'theme') {
      return document.documentElement.getAttribute('data-theme') === 'dark'
    }
    return false
  }

  const downloadReport = async (make: () => Promise<Blob>, filename: string) => {
    setReportLoading(filename)
    try {
      saveFile(await make(), filename)
    } catch (err) {
      console.error('Report generation failed:', err)
      toast(REPORTS.failed, 'error')
    } finally {
      setReportLoading(null)
    }
  }

  const handleGenerate = async () => {
    const y = year()
    const dark = reportIsDark()
    const pdf = await import('../../core/storage/clientPdfReports')

    if (reportType() === 'monthly') {
      const m = reportMonth()
      if (m === 0) {
        // "All Months" selected — generate annual report instead
        void downloadReport(() => pdf.generateAnnualPdf(y, dark), `annual-report-${y}.pdf`)
        return
      }
      const mStr = String(m).padStart(2, '0')
      void downloadReport(
        () => pdf.generateMonthlyPdf(`${y}-${mStr}`, dark),
        `report-${y}-${mStr}.pdf`
      )
    } else if (reportType() === 'annual') {
      void downloadReport(() => pdf.generateAnnualPdf(y, dark), `annual-report-${y}.pdf`)
    } else if (reportType() === 'tax') {
      void downloadReport(() => pdf.generateTaxSummaryPdf(y, dark), `tax-summary-${y}.pdf`)
    } else {
      void downloadReport(() => pdf.generatePlSummaryPdf(y, dark), `pl-summary-${y}.pdf`)
    }
  }

  return (
    <>
      <div class={styles.formGroup}>
        <label class={styles.formLabel}>{REPORTS.type}</label>
        <select
          class={styles.formControl}
          value={reportType()}
          onchange={(e) =>
            setReportType(e.currentTarget.value as 'monthly' | 'tax' | 'pl' | 'annual')
          }
          style="max-width: 250px;"
        >
          <option value="monthly">{REPORTS.monthly}</option>
          <option value="annual">{REPORTS.annual}</option>
          <option value="tax">{REPORTS.tax}</option>
          <option value="pl">{REPORTS.profitAndLoss}</option>
        </select>
      </div>
      <div class={styles.formGroup}>
        <label class={styles.formLabel}>{REPORTS.year}</label>
        <select
          class={styles.formControl}
          value={year()}
          onchange={(e) => setReportYear(Number(e.currentTarget.value))}
          style="max-width: 250px;"
        >
          <For each={availableYears()}>{(y) => <option value={y}>{y}</option>}</For>
        </select>
        {soFar() && (
          <small class={styles.rowHint} data-test-id="report-so-far">
            {soFar()}
          </small>
        )}
      </div>
      {reportType() === 'monthly' && (
        <div class={styles.formGroup}>
          <label class={styles.formLabel}>{REPORTS.month}</label>
          <select
            class={styles.formControl}
            value={reportMonth()}
            onchange={(e) => setReportMonth(Number(e.currentTarget.value))}
            style="max-width: 250px;"
          >
            <option value="0">{REPORTS.allMonths}</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option value={i + 1}>{monthName(i + 1, 'long')}</option>
            ))}
          </select>
        </div>
      )}
      <button
        class={styles.btnPrimary}
        onclick={handleGenerate}
        disabled={reportLoading() !== null}
        style="margin-top: 8px;"
      >
        {reportLoading() ? REPORTS.generating : REPORTS.generate}
      </button>
    </>
  )
}
