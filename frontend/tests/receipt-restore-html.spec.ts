/**
 * A backup can name any type for a receipt file. One restored with an HTML page as a receipt, then
 * opened in the receipt viewer, never runs the page's script: not in the app, and not in a frame of
 * its own. The page tells the app it ran by posting a message to its parent, which reaches the app
 * from any frame, sandboxed or not, and by setting a mark on the app's window, which it can do only
 * from the app's origin.
 *
 * In both storage modes: signed in (the Worker restores the file and answers it) and local-first
 * (the IndexedDB router does). The signed-in case uses an account of its own, as a restore
 * replaces every profile of the account it runs on. A restored PDF still opens in the viewer's PDF
 * frame, an <object> typed application/pdf, and a receipt restored with no file is counted in
 * Settings once the restore's reload is done.
 */
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { bootSignedIn, deleteAccount, signUpAndIn } from './own-account'
import { E2E_BASE, gotoServerless } from './test-helpers'
import type { Page } from '@playwright/test'

const MARK = 'receipt-script-ran'
const PAGE = `<!doctype html><p>Statement</p><script>
parent.postMessage('${MARK}', '*');
try { parent.__receiptScriptRan = true; parent.document.title = '${MARK}' } catch (e) {}
</script>`
const DESCRIPTION = 'LANTERN HARDWARE 0042'

interface Backup {
  profiles: Array<{ id: number }>
  transactions: Array<Record<string, unknown>>
  receipts?: Array<Record<string, unknown>>
  receiptFiles?: Array<Record<string, unknown>>
}

/** A file to attach as a receipt: the HTML page, typed as a page, unless another is given. */
interface ReceiptFile {
  name: string
  type: string
  bytes: Buffer
}
const HTML_RECEIPT: ReceiptFile = {
  name: 'statement.html',
  type: 'text/html',
  bytes: Buffer.from(PAGE),
}

/** Attaches `file` to `transaction` as its receipt. */
function withReceipt(
  backup: Backup,
  transaction: Record<string, unknown>,
  file: ReceiptFile = HTML_RECEIPT
): Backup {
  const receiptId = 9_042
  transaction.receipt_id = receiptId
  backup.receipts = [
    ...(backup.receipts ?? []),
    {
      id: receiptId,
      transaction_id: transaction.id,
      filename: file.name,
      original_name: file.name,
      file_type: file.type,
      file_size: file.bytes.length,
      storage_path: '',
      profile_id: transaction.profile_id,
      uploaded_at: new Date().toISOString(),
    },
  ]
  backup.receiptFiles = [
    ...(backup.receiptFiles ?? []),
    { receipt_id: receiptId, content_type: file.type, data_base64: file.bytes.toString('base64') },
  ]
  return backup
}

/** Records, from the first page on, whether the receipt's script told the app it ran. */
async function watchForTheScript(page: Page): Promise<void> {
  await page.addInitScript((mark) => {
    window.addEventListener('message', (event) => {
      if (event.data === mark)
        (window as unknown as Record<string, unknown>).__receiptScriptRan = true
    })
  }, MARK)
}

async function leaveOnboarding(page: Page): Promise<void> {
  await page.addLocatorHandler(page.getByTestId('onboarding-wizard'), async () => {
    await page.getByTestId('onboarding-skip').click()
    const confirm = page.getByTestId('confirm-accept')
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click()
  })
}

/** Opens the receipt of the one transaction that has one, and checks the page never ran. */
async function openTheReceiptAndCheck(page: Page): Promise<void> {
  await page.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('transactions-header')).toBeVisible({ timeout: 30_000 })
  const view = page.getByRole('button', { name: 'View receipt' })
  await expect(view).toHaveCount(1, { timeout: 30_000 })
  await view.click()
  const modal = page.getByTestId('receipt-modal')
  await expect(modal).toBeVisible()
  await expect(modal.getByTestId('receipt-download')).toBeVisible()
  // Time for a frame to load the page and run it, had the viewer given it one.
  await page.waitForTimeout(2_000)

  expect(
    await page.evaluate(
      () => (window as unknown as Record<string, unknown>).__receiptScriptRan ?? false
    )
  ).toBe(false)
  expect(await page.title()).not.toBe(MARK)
  await expect(modal.locator('iframe, object, embed')).toHaveCount(0)
}

/** Local-first: exports this browser's backup, attaches `file` to a transaction, and restores it. */
async function restoreLocallyWith(page: Page, file: ReceiptFile): Promise<void> {
  await leaveOnboarding(page)
  await gotoServerless(page, 'settings', 'settings-header')
  await page.getByTestId('settings-tab-data').click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export full backup (JSON)' }).click()
  const backup = JSON.parse(await readFile((await (await downloading).path())!, 'utf8')) as Backup
  // The newest transaction of the profile that is open: a restore opens on it again, and its list
  // shows the row first. The newest of all three is another profile's on some days.
  const open = await page.evaluate(() => Number(localStorage.getItem('currentProfileId')))
  const newest = backup.transactions
    .filter((t) => t.profile_id === open)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0]!
  withReceipt(backup, newest, file)

  const restored = page.waitForEvent('load')
  await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByTestId('confirm-accept').click()
  await restored
}

test.describe('a restored receipt', () => {
  test('local-first: opened in the viewer, it never runs', async ({ page }) => {
    test.setTimeout(120_000)
    await watchForTheScript(page)
    await restoreLocallyWith(page, HTML_RECEIPT)
    await openTheReceiptAndCheck(page)
  })

  test('local-first: a restored PDF still shows in the viewer, as a PDF', async ({ page }) => {
    test.setTimeout(120_000)
    await restoreLocallyWith(page, {
      name: 'till.pdf',
      type: 'application/pdf',
      bytes: Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n'),
    })
    await page.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'View receipt' }).click()
    const pdf = page.getByTestId('receipt-modal').getByTestId('receipt-pdf')
    await expect(pdf).toBeVisible()
    await expect(pdf).toHaveAttribute('type', 'application/pdf')
    await expect(pdf).toHaveAttribute('data', /^blob:/)
  })

  test('local-first: a restored receipt with no file is counted in Settings', async ({ page }) => {
    test.setTimeout(120_000)
    await restoreLocallyWith(page, { name: 'blank.png', type: 'image/png', bytes: Buffer.alloc(0) })
    await expect(page.getByText('1 receipt came back without its file.')).toBeVisible({
      timeout: 15_000,
    })
  })

  test('signed in: opened in the viewer, it never runs', async ({ page }) => {
    test.setTimeout(120_000)
    const ctx = page.context()
    const { email } = await signUpAndIn(ctx)
    try {
      const profiles = (await (await ctx.request.get(`${E2E_BASE}/api/profiles`)).json()) as Array<{
        id: number
      }>
      const headers = {
        'Content-Type': 'application/json',
        'X-Profile-Id': String(profiles[0]!.id),
      }
      const today = new Date().toISOString().slice(0, 10)
      const made = await ctx.request.post(`${E2E_BASE}/api/transactions`, {
        headers,
        data: { description: DESCRIPTION, amount: 18.4, type: 'expense', date: today },
      })
      expect(made.ok(), await made.text()).toBeTruthy()

      const backup = (await (await ctx.request.get(`${E2E_BASE}/api/export`)).json()) as Backup
      const transaction = backup.transactions.find((row) => row.description === DESCRIPTION)!
      const restore = await ctx.request.post(`${E2E_BASE}/api/import`, {
        headers: { 'Content-Type': 'application/json' },
        data: withReceipt(backup, transaction),
      })
      expect(restore.ok(), await restore.text()).toBeTruthy()

      await bootSignedIn(ctx)
      await watchForTheScript(page)
      await leaveOnboarding(page)
      await openTheReceiptAndCheck(page)
    } finally {
      await deleteAccount(ctx, email)
    }
  })
})
