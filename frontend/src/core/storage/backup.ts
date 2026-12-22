import { mappingsBackupProblem } from '../../../../shared/filing/remembered'
import { LOAN_PAYMENT_ROLES } from '../../../../shared/loanHistory/types'
import { personNameKey, readLoanRole } from '../../../../shared/peopleLedger'
import {
  belongsToOneProfile,
  splitLocalProfileSettingKey,
} from '../../../../shared/profileSettings'
import type { LoanPaymentRole } from '../../../../shared/loanHistory/types'
import type { ExportData, ExportReceiptFile } from '../../types/storage'

export const BACKUP_VERSION = '3.0.0'
export const BACKUP_EXTENSION_SETTINGS_KEY = '__backup_v3_extensions__'

export interface BackupExtensions {
  budgetsZeroBased: Record<string, unknown>[]
  retirementGoals: Record<string, unknown>[]
  emergencyFundConfig: Record<string, unknown>[]
  customReports: Record<string, unknown>[]
  settingsRows: Record<string, unknown>[]
  /** What the restore gave this browser, by key, as text. Null after a restore that did not say. */
  givenSettings: Record<string, string> | null
}

export function receiptBytesFrom(value: unknown): Uint8Array | null {
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  // IndexedDB structured clones can come from a different JS realm in tests and
  // embedded browsers, so `instanceof ArrayBuffer` is not sufficient.
  if (Object.prototype.toString.call(value) === '[object ArrayBuffer]') {
    return new Uint8Array(value as ArrayBuffer)
  }
  return null
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

export function decodeBase64(value: string): ArrayBuffer {
  let binary: string
  try {
    binary = atob(value)
  } catch {
    throw new Error('Backup contains invalid receipt file data')
  }
  const bytes = new Uint8Array(binary.length)
  for (let offset = 0; offset < binary.length; offset++) {
    bytes[offset] = binary.charCodeAt(offset)
  }
  return bytes.buffer
}

export function exportReceiptFiles(receipts: Record<string, unknown>[]): {
  metadata: Record<string, unknown>[]
  files: ExportReceiptFile[]
} {
  const metadata: Record<string, unknown>[] = []
  const files: ExportReceiptFile[] = []
  for (const receipt of receipts) {
    const id = Number(receipt.id)
    if (!Number.isSafeInteger(id) || id <= 0)
      throw new Error('Receipt backup contains an invalid id')
    const bytes = receiptBytesFrom(receipt.file_data)
    if (!bytes) {
      const label =
        typeof receipt.original_name === 'string'
          ? receipt.original_name
          : typeof receipt.filename === 'string'
            ? receipt.filename
            : id.toString()
      throw new Error(`Receipt "${label}" has no file bytes; full backup aborted`)
    }
    const row = { ...receipt }
    delete row.file_data
    metadata.push(row)
    files.push({
      receipt_id: id,
      content_type:
        typeof receipt.file_type === 'string' ? receipt.file_type : 'application/octet-stream',
      data_base64: encodeBase64(bytes),
    })
  }
  return { metadata, files }
}

/** A setting as the Worker stores one: text. */
const settingText = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value)

export function readBackupExtensions(value: unknown): BackupExtensions {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const list = (key: keyof BackupExtensions): Record<string, unknown>[] =>
    Array.isArray(source[key]) ? (source[key] as Record<string, unknown>[]) : []
  const given = source.givenSettings
  return {
    budgetsZeroBased: list('budgetsZeroBased'),
    retirementGoals: list('retirementGoals'),
    emergencyFundConfig: list('emergencyFundConfig'),
    customReports: list('customReports'),
    settingsRows: list('settingsRows'),
    givenSettings: given && typeof given === 'object' ? (given as Record<string, string>) : null,
  }
}

export function backupExtensionsFrom(data: ExportData): BackupExtensions {
  return {
    budgetsZeroBased: data.budgetsZeroBased ?? [],
    retirementGoals: data.retirementGoals ?? [],
    emergencyFundConfig: data.emergencyFundConfig ?? [],
    customReports: data.customReports ?? [],
    settingsRows: data.settingsRows ?? [],
    givenSettings: Object.fromEntries(
      Object.entries(data.settings)
        .filter(([key]) => !belongsToOneProfile(key))
        .map(([key, value]) => [key, settingText(value)])
    ),
  }
}

/**
 * A backup's settings as the Worker has them: a row for each setting of each profile.
 *
 * The cloud keeps a currency, the mail choices and whether setup is done for each profile, and this
 * browser one value for all of its profiles. A restore of a cloud backup gives the browser the first
 * profile's settings and parks every profile's rows, so that the next backup carries them on. Until
 * a setting is changed here, its parked rows stand. From then on this browser's value, the only one
 * the person sees, is every profile's. A profile made here since has no parked rows and takes all of
 * the browser's settings, but no choice about mail: the browser sends none and asks about none.
 *
 * What belongs to one profile (its plan, its badges) is kept current here, under its own key.
 *
 * `settings` are the browser's as the app reads them, `stored` the keys it holds: any other is a
 * default nobody chose.
 */
export function backupSettingsRows(
  profileIds: readonly number[],
  settings: Readonly<Record<string, unknown>>,
  stored: ReadonlySet<string>,
  { settingsRows, givenSettings }: Pick<BackupExtensions, 'settingsRows' | 'givenSettings'>
): Record<string, unknown>[] {
  const parked = settingsRows.filter((row) => !belongsToOneProfile(String(row.key)))
  const parkedKeys = new Set(parked.map((row) => String(row.key)))
  const changedHere = ([key, value]: [string, unknown]) => {
    if (!stored.has(key)) return false
    return givenSettings ? givenSettings[key] !== settingText(value) : !parkedKeys.has(key)
  }
  const browsers = Object.entries(settings).filter(([key]) => !splitLocalProfileSettingKey(key))
  return profileIds.flatMap((id) => {
    const rows = parked.filter((row) => Number(row.profile_id) === id)
    const taken = rows.length > 0 ? browsers.filter(changedHere) : browsers
    const mailToo = parked.length === 0
    const own = Object.entries(settings).filter(
      ([key]) => splitLocalProfileSettingKey(key)?.profileId === id
    )
    const here = [...taken.filter(([key]) => mailToo || !key.startsWith('email_')), ...own]
    const keys = new Set(here.map(([key]) => key))
    return [
      ...rows.filter((row) => !keys.has(String(row.key))),
      ...here.map(([key, value]) => ({ key, value: settingText(value), profile_id: id })),
    ]
  })
}

const REQUIRED_ARRAYS = [
  'profiles',
  'categories',
  'transactions',
  'accounts',
  'budgets',
  'goals',
  'loans',
] as const

const OPTIONAL_ARRAYS = [
  'people',
  'retirementGoals',
  'portfolioHoldings',
  'bills',
  'recurring',
  'tags',
  'tagRules',
  'housings',
  'categoryMappings',
  'receipts',
  'receiptFiles',
  'balanceHistoryRows',
  'importLogs',
  'importSources',
  'importChoices',
  'budgetsZeroBased',
  'emergencyFundConfig',
  'loanRatePeriods',
  'loanPrepayments',
  'loanInsurances',
  'loanFees',
  'transactionTags',
  'transactionSources',
  'transferReviews',
  'billPayments',
  'billMatchDecisions',
  'loanPayments',
  'loanMatchDecisions',
  'customReports',
  'settingsRows',
] as const

const PROFILE_SCOPED_ARRAYS = [
  'categories',
  'people',
  'transactions',
  'accounts',
  'budgets',
  'goals',
  'loans',
  'retirementGoals',
  'portfolioHoldings',
  'bills',
  'recurring',
  'tags',
  'tagRules',
  'housings',
  'categoryMappings',
  'receipts',
  'importLogs',
  'importSources',
  'importChoices',
  'transactionSources',
  'transferReviews',
  'billPayments',
  'billMatchDecisions',
  'loanPayments',
  'loanMatchDecisions',
  'budgetsZeroBased',
  'emergencyFundConfig',
  'settingsRows',
] as const

function objectRow(value: unknown, context: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Backup ${context} must be an object`)
  }
  return value as Record<string, unknown>
}

/** A text or number cell as one part of a key; anything else is no part. */
function keyPart(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

function positiveId(value: unknown, context: string): number {
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error(`Backup ${context} must be a positive integer`)
  }
  return id
}

/**
 * Reject malformed local restores before opening the destructive IndexedDB
 * transaction. In particular, never "repair" an unknown profile reference by
 * silently assigning the row to a different profile.
 */
export function validateBackupForLocalRestore(value: unknown): asserts value is ExportData {
  const data = objectRow(value, 'payload')
  for (const key of REQUIRED_ARRAYS) {
    if (!Array.isArray(data[key])) throw new Error(`Backup ${key} must be an array`)
  }
  for (const key of OPTIONAL_ARRAYS) {
    if (data[key] !== undefined && !Array.isArray(data[key])) {
      throw new Error(`Backup ${key} must be an array`)
    }
  }
  if (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
    throw new Error('Backup settings must be an object')
  }

  const profiles = data.profiles as unknown[]
  if (profiles.length === 0) throw new Error('Backup must contain at least one profile')
  const profileIds = new Set<number>()
  // Names that differ only in case are restored numbered, "Name (2)" (IndexedDBAdapter.importData).
  profiles.forEach((value, index) => {
    const row = objectRow(value, `profiles[${index}]`)
    const id = positiveId(row.id, `profiles[${index}].id`)
    if (profileIds.has(id)) throw new Error(`Backup contains duplicate profile id ${id}`)
    profileIds.add(id)
    const name = typeof row.name === 'string' ? row.name.trim() : ''
    if (!name) throw new Error(`Backup profiles[${index}].name is required`)
  })

  for (const key of PROFILE_SCOPED_ARRAYS) {
    const rows = (data[key] ?? []) as unknown[]
    rows.forEach((value, index) => {
      const row = objectRow(value, `${key}[${index}]`)
      const profileId = positiveId(row.profile_id, `${key}[${index}].profile_id`)
      if (!profileIds.has(profileId)) {
        throw new Error(`${key}[${index}].profile_id references missing profile ${profileId}`)
      }
    })
  }

  // Validate people ids and per-profile unique names, and transaction person_id / loan_role links.
  const personIds = new Set<number>()
  const personProfileById = new Map<number, number>()
  const personNames = new Set<string>()
  const people = (data.people ?? []) as unknown[]
  people.forEach((value, index) => {
    const row = objectRow(value, `people[${index}]`)
    const id = positiveId(row.id, `people[${index}].id`)
    if (personIds.has(id)) throw new Error(`Backup contains duplicate person id ${id}`)
    personIds.add(id)
    const pid = Number(row.profile_id)
    personProfileById.set(id, pid)
    const name = typeof row.name === 'string' ? row.name.trim() : ''
    if (!name) throw new Error(`Backup people[${index}].name is required`)
    const key = JSON.stringify([pid, personNameKey(name)])
    if (personNames.has(key)) {
      throw new Error(`Backup contains duplicate person "${name}" in profile ${row.profile_id}`)
    }
    personNames.add(key)
  })
  ;(data.transactions as unknown[]).forEach((value, index) => {
    const row = objectRow(value, `transactions[${index}]`)
    const parsedLoanRole = readLoanRole(row.loan_role)
    if ('error' in parsedLoanRole) {
      throw new Error(`transactions[${index}].loan_role: ${parsedLoanRole.error}`)
    }
    if (row.person_id === null || row.person_id === undefined || row.person_id === '') return
    const personId = positiveId(row.person_id, `transactions[${index}].person_id`)
    if (!personIds.has(personId)) {
      throw new Error(`transactions[${index}].person_id references missing person ${personId}`)
    }
    if (personProfileById.get(personId) !== Number(row.profile_id)) {
      throw new Error(
        `transactions[${index}].person_id references person ${personId} in another profile`
      )
    }
  })
  // A forgive row names the person whose loan it closes, who must be in the row's own profile.
  ;(data.transactions as unknown[]).forEach((value, index) => {
    const row = objectRow(value, `transactions[${index}]`)
    const raw = row.forgives_person_id
    if (raw === null || raw === undefined || raw === '') return
    const personId = positiveId(raw, `transactions[${index}].forgives_person_id`)
    if (!personIds.has(personId)) {
      throw new Error(
        `transactions[${index}].forgives_person_id references missing person ${personId}`
      )
    }
    if (personProfileById.get(personId) !== Number(row.profile_id)) {
      throw new Error(
        `transactions[${index}].forgives_person_id references person ${personId} in another profile`
      )
    }
  })

  // A source of a deleted row has no transaction; any other names one the file carries.
  const transactionIds = new Set(
    (data.transactions as unknown[]).map((value) => Number(objectRow(value, 'transaction').id))
  )
  // One source per external id within a connection, as the Worker's unique index keeps them.
  const externalIds = new Set<string>()
  const sources = (data.transactionSources ?? []) as unknown[]
  sources.forEach((value, index) => {
    const row = objectRow(value, `transactionSources[${index}]`)
    const externalId = keyPart(row.external_id)
    if (externalId !== '') {
      const key = JSON.stringify([
        Number(row.profile_id),
        keyPart(row.kind),
        keyPart(row.source_ref),
        externalId,
      ])
      if (externalIds.has(key)) {
        throw new Error(`transactionSources[${index}] repeats external id ${externalId}`)
      }
      externalIds.add(key)
    }
    if (row.transaction_id === null || row.transaction_id === undefined) return
    const transactionId = positiveId(
      row.transaction_id,
      `transactionSources[${index}].transaction_id`
    )
    if (!transactionIds.has(transactionId)) {
      throw new Error(
        `transactionSources[${index}].transaction_id references missing transaction ${transactionId}`
      )
    }
  })

  // A review item or decision names rows the file carries, or none once a row was deleted.
  const reviews = (data.transferReviews ?? []) as unknown[]
  reviews.forEach((value, index) => {
    const row = objectRow(value, `transferReviews[${index}]`)
    for (const field of ['first_transaction_id', 'second_transaction_id'] as const) {
      if (row[field] === null || row[field] === undefined) continue
      const transactionId = positiveId(row[field], `transferReviews[${index}].${field}`)
      if (!transactionIds.has(transactionId)) {
        throw new Error(
          `transferReviews[${index}].${field} references missing transaction ${transactionId}`
        )
      }
    }
  })

  // A loan payment names a loan the file carries, of the bill's own profile, as the Worker checks
  // it (worker/src/backup.ts). A restore keeps the loans' ids, so the bill still names its loan.
  const loanProfileById = new Map(
    ((data.loans ?? []) as unknown[]).map((value) => {
      const loan = objectRow(value, 'loan')
      return [Number(loan.id), Number(loan.profile_id)] as const
    })
  )
  // A loan has one payment bill, as the store's unique index on bills.loan_id keeps it (IndexedDB v24).
  const billOfLoan = new Map<number, number>()
  ;((data.bills ?? []) as unknown[]).forEach((value, index) => {
    const bill = objectRow(value, `bills[${index}]`)
    if (bill.loan_id === null || bill.loan_id === undefined || bill.loan_id === '') return
    const loanId = positiveId(bill.loan_id, `bills[${index}].loan_id`)
    const earlier = billOfLoan.get(loanId)
    if (earlier !== undefined) {
      throw new Error(
        `bills[${index}].loan_id names loan ${loanId}, which bills[${earlier}] names already`
      )
    }
    billOfLoan.set(loanId, index)
    const owner = loanProfileById.get(loanId)
    if (owner === undefined) {
      throw new Error(`bills[${index}].loan_id references missing loan ${loanId}`)
    }
    if (owner !== Number(bill.profile_id)) {
      throw new Error(`bills[${index}].loan_id references loan ${loanId} in another profile`)
    }
  })

  // A payment names a bill the file carries, and the transaction that paid it unless it was paid
  // outside the app; one per bill and date, and one per transaction, as the store's unique indexes
  // and the Worker's keep them (worker/src/backup.ts).
  const billIds = new Set(
    ((data.bills ?? []) as unknown[]).map((value) => Number(objectRow(value, 'bill').id))
  )
  const paidDates = new Set<string>()
  const paidBy = new Set<number>()
  const payments = (data.billPayments ?? []) as unknown[]
  payments.forEach((value, index) => {
    const row = objectRow(value, `billPayments[${index}]`)
    const billId = positiveId(row.bill_id, `billPayments[${index}].bill_id`)
    if (!billIds.has(billId)) {
      throw new Error(`billPayments[${index}].bill_id references missing bill ${billId}`)
    }
    const date = JSON.stringify([billId, keyPart(row.occurrence)])
    if (paidDates.has(date))
      throw new Error(`billPayments[${index}] pays a date of bill ${billId} twice`)
    paidDates.add(date)
    if (row.transaction_id === null || row.transaction_id === undefined) return
    const transactionId = positiveId(row.transaction_id, `billPayments[${index}].transaction_id`)
    if (!transactionIds.has(transactionId)) {
      throw new Error(
        `billPayments[${index}].transaction_id references missing transaction ${transactionId}`
      )
    }
    if (paidBy.has(transactionId)) {
      throw new Error(`billPayments[${index}] names transaction ${transactionId} twice`)
    }
    paidBy.add(transactionId)
  })

  // A word or payee once per direction, and only the matches and actions the store knows, as the
  // Worker's table keeps them (worker migration 0073).
  const mappingProblem = mappingsBackupProblem(
    ((data.categoryMappings ?? []) as unknown[]).map((value, index) =>
      objectRow(value, `categoryMappings[${index}]`)
    )
  )
  if (mappingProblem) throw new Error(mappingProblem)

  // A "Not this one" names a bill and a transaction the file carries, once for each pair, as the
  // store's unique index and the Worker's keep it.
  const decided = new Set<string>()
  const decisions = (data.billMatchDecisions ?? []) as unknown[]
  decisions.forEach((value, index) => {
    const row = objectRow(value, `billMatchDecisions[${index}]`)
    const billId = positiveId(row.bill_id, `billMatchDecisions[${index}].bill_id`)
    if (!billIds.has(billId)) {
      throw new Error(`billMatchDecisions[${index}].bill_id references missing bill ${billId}`)
    }
    const transactionId = positiveId(
      row.transaction_id,
      `billMatchDecisions[${index}].transaction_id`
    )
    if (!transactionIds.has(transactionId)) {
      throw new Error(
        `billMatchDecisions[${index}].transaction_id references missing transaction ${transactionId}`
      )
    }
    const pair = JSON.stringify([billId, transactionId])
    if (decided.has(pair)) {
      throw new Error(
        `billMatchDecisions[${index}] names bill ${billId} and transaction ${transactionId} twice`
      )
    }
    decided.add(pair)
  })

  // A loan payment names a loan the file carries, and the transaction that paid it unless it was
  // paid another way; a transaction pays one loan, once per date and role, and never a bill too, and
  // a loan is paid another way once per date and role. A "Not this loan" names both, once per pair
  // (worker migration 0070, worker/src/backup.ts).
  const loanIds = new Set(
    ((data.loans ?? []) as unknown[]).map((value) => Number(objectRow(value, 'loan').id))
  )
  const loanOf = new Map<number, number>()
  const loanKeys = new Set<string>()
  const outsideKeys = new Set<string>()
  ;((data.loanPayments ?? []) as unknown[]).forEach((value, index) => {
    const row = objectRow(value, `loanPayments[${index}]`)
    const loanId = positiveId(row.loan_id, `loanPayments[${index}].loan_id`)
    if (!loanIds.has(loanId)) {
      throw new Error(`loanPayments[${index}].loan_id references missing loan ${loanId}`)
    }
    if (!LOAN_PAYMENT_ROLES.includes(row.role as LoanPaymentRole)) {
      throw new Error(`loanPayments[${index}].role must be one of ${LOAN_PAYMENT_ROLES.join(', ')}`)
    }
    if (row.transaction_id === null || row.transaction_id === undefined) {
      // One "paid another way" per loan, date and role (the Worker's idx_loan_payments_outside).
      const key = JSON.stringify([loanId, keyPart(row.due_date), keyPart(row.role)])
      if (outsideKeys.has(key)) {
        throw new Error(
          `loanPayments[${index}] marks ${String(row.due_date)} of loan ${loanId} as paid another way twice`
        )
      }
      outsideKeys.add(key)
      return
    }
    const transactionId = positiveId(row.transaction_id, `loanPayments[${index}].transaction_id`)
    if (!transactionIds.has(transactionId)) {
      throw new Error(
        `loanPayments[${index}].transaction_id references missing transaction ${transactionId}`
      )
    }
    if (paidBy.has(transactionId)) {
      throw new Error(
        `loanPayments[${index}] names transaction ${transactionId}, which pays a bill`
      )
    }
    const owner = loanOf.get(transactionId)
    if (owner !== undefined && owner !== loanId) {
      throw new Error(`loanPayments[${index}] names transaction ${transactionId} for two loans`)
    }
    loanOf.set(transactionId, loanId)
    const key = JSON.stringify([transactionId, keyPart(row.due_date), keyPart(row.role)])
    if (loanKeys.has(key)) {
      throw new Error(`loanPayments[${index}] names transaction ${transactionId} twice`)
    }
    loanKeys.add(key)
  })
  const loanDecided = new Set<string>()
  ;((data.loanMatchDecisions ?? []) as unknown[]).forEach((value, index) => {
    const row = objectRow(value, `loanMatchDecisions[${index}]`)
    const loanId = positiveId(row.loan_id, `loanMatchDecisions[${index}].loan_id`)
    if (!loanIds.has(loanId)) {
      throw new Error(`loanMatchDecisions[${index}].loan_id references missing loan ${loanId}`)
    }
    const transactionId = positiveId(
      row.transaction_id,
      `loanMatchDecisions[${index}].transaction_id`
    )
    if (!transactionIds.has(transactionId)) {
      throw new Error(
        `loanMatchDecisions[${index}].transaction_id references missing transaction ${transactionId}`
      )
    }
    const pair = JSON.stringify([loanId, transactionId])
    if (loanDecided.has(pair)) {
      throw new Error(
        `loanMatchDecisions[${index}] names loan ${loanId} and transaction ${transactionId} twice`
      )
    }
    loanDecided.add(pair)
  })

  const receipts = (data.receipts ?? []) as unknown[]
  const receiptIds = new Set<number>()
  const receiptsWithInlineBytes = new Set<number>()
  receipts.forEach((value, index) => {
    const row = objectRow(value, `receipts[${index}]`)
    const id = positiveId(row.id, `receipts[${index}].id`)
    if (receiptIds.has(id)) throw new Error(`Backup contains duplicate receipt id ${id}`)
    receiptIds.add(id)
    if (receiptBytesFrom(row.file_data)) receiptsWithInlineBytes.add(id)
  })

  const receiptFileIds = new Set<number>()
  const files = (data.receiptFiles ?? []) as unknown[]
  files.forEach((value, index) => {
    const row = objectRow(value, `receiptFiles[${index}]`)
    const receiptId = positiveId(row.receipt_id, `receiptFiles[${index}].receipt_id`)
    if (!receiptIds.has(receiptId)) {
      throw new Error(`receiptFiles[${index}] references missing receipt ${receiptId}`)
    }
    if (receiptFileIds.has(receiptId)) {
      throw new Error(`Backup contains duplicate file data for receipt ${receiptId}`)
    }
    if (typeof row.data_base64 !== 'string') {
      throw new Error(`Backup receiptFiles[${index}].data_base64 must be a string`)
    }
    decodeBase64(row.data_base64)
    receiptFileIds.add(receiptId)
  })

  for (const receiptId of receiptIds) {
    if (!receiptFileIds.has(receiptId) && !receiptsWithInlineBytes.has(receiptId)) {
      throw new Error(`Backup receipt ${receiptId} has no file bytes`)
    }
  }
}
