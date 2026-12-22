/**
 * Prints on Progress (first week, phase 4): every twelve tracked months in a row make a print, the
 * year drawn as a seal, large in its sheet at `#progress/prints/<month>`. In both storage modes: local-first on the example profiles or on a new
 * space, signed in on a new profile of the fixture account. Round invented values, and five-digit
 * ones where a test looks for an amount that leaked.
 */
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { addCalendarMonths } from '../../shared/calendarMonths'
import { aSpaceOnly, go } from './circles-fixture'
import { caseStamp, MODES, sweepProfiles, viaApp } from './form-errors-helpers'
import {
  aMonth,
  monthName,
  monthsAgo,
  monthsBack,
  toastSaying,
  toPrints,
  write,
} from './prints-fixture'
import { gotoServerless } from './test-helpers'
import type { Page } from '@playwright/test'

const cloud = MODES[0]

interface Row {
  id: number
  date: string
}

/** The stamp of the profile a signed-in case made, swept after it. */
let stamp = ''
test.afterEach(async ({ page }) => {
  if (stamp) await sweepProfiles(page, cloud, stamp)
  stamp = ''
})

/** A new profile on the fixture account, open on Progress. */
async function signedIn(page: Page): Promise<void> {
  stamp = caseStamp()
  await cloud.open(page, 'progress', (p) => p.getByTestId('progress-header'), `Prints ${stamp}`)
}

/** A year of entries, from twelve months ago to last month; the shops spend more each month. */
const aYear = () => monthsBack(12).flatMap((m, i) => aMonth(m, 4, 3000, 1000, 150 + 10 * i))

/** Opens the print or plate on the page in its sheet. */
async function openPrint(page: Page): Promise<void> {
  await page.getByTestId('prints-seal').click()
  await expect(page.getByTestId('prints-figure')).toBeVisible()
}

/** Taps the petal in slot `m` where a finger would: halfway out along its sector. */
async function tapPetal(page: Page, m: number): Promise<void> {
  const box = (await page.getByTestId('prints-figure').boundingBox())!
  const angle = -Math.PI / 2 + ((m + 0.5) * Math.PI) / 6
  const r = box.width * 0.3
  await page.mouse.click(
    box.x + box.width / 2 + r * Math.cos(angle),
    box.y + box.height / 2 + r * Math.sin(angle)
  )
}

/** "2025", or "October 2025 to September 2026": how the page names a print from `from` on. */
const yearName = (from: string): string =>
  from.endsWith('-01')
    ? from.slice(0, 4)
    : `${monthName(from)} to ${monthName(addCalendarMonths(`${from}-01`, 11).slice(0, 7))}`

const thisMonthCount = () => {
  const now = new Date()
  return (now.getFullYear() - 2000) * 12 + now.getMonth() + 1
}

test.describe('Prints @smoke', () => {
  test('local-first: the example profile shows its newest print, every year it kept, and the next plate', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await gotoServerless(page, 'progress/prints', 'progress-header')
    // Every month from January 2000 to this one holds entries: a print for each whole twelve.
    const months = thisMonthCount()
    const prints = Math.floor(months / 12)
    const plate = months % 12
    const newest = `${1999 + prints}`
    await expect(page.getByTestId('prints-title')).toHaveText(newest, { timeout: 60_000 })
    await expect(page.getByTestId('prints-seal')).toHaveAttribute('data-kind', 'print')
    // One year under the finger at a time, on the line of all of them.
    const range = page.getByTestId('progress-year-range')
    await expect(range).toHaveAttribute('max', String(prints - 1))
    await range.focus()
    await page.keyboard.press('Home')
    await expect(page.getByTestId('progress-year-row')).toContainText('2000')
    await page.getByTestId('progress-year-row').click()
    await expect(page.getByRole('dialog', { name: '2000' })).toBeVisible()
    await expect(page.getByTestId('sheet-previous')).toBeDisabled()
    await page.goBack()
    await expect(page.getByTestId('progress-sheet')).toHaveCount(0)
    // Past the newest print, the next one's plate.
    await openPrint(page)
    await page.getByTestId('sheet-next').click()
    await expect(page.getByRole('dialog', { name: 'Next print' })).toBeVisible()
    await expect(page.getByTestId('prints-readout')).toContainText(
      plate > 0 ? `${plate} of 12 months` : `Starts with ${monthName(monthsAgo(-1))}.`
    )
  })

  test('signed in: a year of entries makes the first print, named in the A year toast', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await signedIn(page)
    const year = monthsBack(12)
    // Eleven months first: the profile's first evaluation, which counts its badges at once.
    await write(page, aYear().slice(0, 44))
    await toPrints(page)
    await expect(page.getByTestId('prints-title')).toHaveText(
      `11 of 12 months, up to ${monthName(year[10])}`,
      { timeout: 30_000 }
    )
    // The twelfth: the A year badge, and the first print with it.
    await write(page, aYear().slice(44))
    const toast = toastSaying(page, 'Badge unlocked: A year. Your first print is on Progress.')
    await expect(toast).toBeVisible({ timeout: 30_000 })
    await go(page, 'dashboard')
    await expect(page.getByTestId('dashboard-header')).toBeVisible()
    await toast.getByRole('button', { name: 'See my print' }).click()
    await expect(page).toHaveURL(/#progress\/prints(\?|$)/)
    await expect(page.getByTestId('prints-title')).toHaveText(yearName(year[0]))
  })
})

test.describe('Prints', () => {
  test('local-first: a new space shows an empty plate that says how a month counts', async ({
    page,
  }) => {
    await aSpaceOnly(page)
    await toPrints(page)
    await expect(page.getByTestId('prints-seal')).toHaveAttribute('data-kind', 'empty')
    await expect(page.getByTestId('progress-prints').first()).toContainText('Your first print')
    await openPrint(page)
    await expect(page.getByTestId('prints-readout')).toHaveText(
      'It fills in here, one petal for each month you track. A month counts once it holds three entries.'
    )
    // Nothing on it to read or to share.
    await expect(page.getByTestId('prints-wedge')).toHaveCount(0)
    await expect(page.getByTestId('print-share')).toHaveCount(0)
  })

  test('local-first: six months make a plate at 6 of 12, and a missing month is named with its entries', async ({
    page,
  }) => {
    await aSpaceOnly(page)
    await write(page, [...monthsBack(7, 2).flatMap((m) => aMonth(m)), ...aMonth(monthsAgo(1), 2)])
    await toPrints(page)
    await expect(page.getByTestId('prints-title')).toHaveText(
      `6 of 12 months, up to ${monthName(monthsAgo(2))}`,
      { timeout: 30_000 }
    )
    await openPrint(page)
    await expect(page.getByTestId('prints-readout')).toContainText(
      `${monthName(monthsAgo(1))} has 2 entries; a month counts once it holds three.`
    )
    await expect(page.getByTestId('prints-figure')).toHaveAttribute('data-months', '6')
  })

  test('signed in: tapping a petal reads its month, as the month list does', async ({ page }) => {
    test.setTimeout(120_000)
    await signedIn(page)
    await write(page, aYear())
    await toPrints(page)
    await expect(page.getByTestId('prints-seal')).toHaveAttribute('data-kind', 'print', {
      timeout: 30_000,
    })
    await openPrint(page)
    const readout = page.getByTestId('prints-readout')
    // The shops spend 10 more each month, so the first kept the most and the last spent the most.
    const [first, last] = [monthsAgo(12), monthsAgo(1)].map((m) =>
      // The year is said where the print's months are in two of them.
      monthsAgo(12).endsWith('-01') ? monthName(m).split(' ')[0] : monthName(m)
    )
    await expect(readout).toHaveText(`Most kept in ${first}, most spent in ${last}.`)
    await tapPetal(page, 2)
    await expect(readout).toHaveText(
      `${monthName(monthsAgo(10))}: €3,000 in, €1,340 spent, €1,660 kept`
    )
    // Tapped again, it lets go, though the mouse is still on it.
    await tapPetal(page, 2)
    await expect(readout).toHaveText(`Most kept in ${first}, most spent in ${last}.`)
    const list = page.getByTestId('prints-months')
    await list.locator('summary').click()
    await expect(list.locator('tbody tr')).toHaveCount(12)
    await expect(list.locator('tbody tr').nth(2)).toContainText('€1,660')
  })

  test('signed in: an earlier print is a page back in the sheet, and Back leaves it', async ({
    page,
  }) => {
    test.setTimeout(150_000)
    await signedIn(page)
    const years = monthsBack(24)
    await write(
      page,
      years.flatMap((m) => aMonth(m))
    )
    await toPrints(page)
    await expect(page.getByTestId('prints-title')).toHaveText(yearName(years[12]), {
      timeout: 30_000,
    })
    await openPrint(page)
    await page.getByTestId('sheet-previous').click()
    await expect(page.getByTestId('print-title')).toHaveText(yearName(years[0]))
    await expect(page).toHaveURL(new RegExp(`#progress/prints/${years[0]}`))
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('print-title')).toHaveText(yearName(years[0]), {
      timeout: 30_000,
    })
    await page.getByTestId('progress-sheet-close').click()
    await expect(page.getByTestId('progress-sheet')).toHaveCount(0)
  })

  test('local-first: no amount from the statement appears in the drawing or its label', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await aSpaceOnly(page)
    const shops = [10246.5, 11357.25, 12468.75, 13579.5, 14680.25, 15791.75]
    const entries = monthsBack(12).flatMap((m, i) =>
      aMonth(m, 4, 61457.25, 12345.5, shops[i % shops.length])
    )
    await write(page, entries)
    await toPrints(page)
    await expect(page.getByTestId('prints-seal')).toHaveAttribute('data-kind', 'print', {
      timeout: 30_000,
    })
    await openPrint(page)
    const figure = page.getByTestId('prints-figure')
    // Five-digit amounts: any run of five digits, or a thousands group, would be one of them.
    expect(await figure.getAttribute('aria-label')).not.toMatch(/\d{5}|\d[,.]\d{3}|€|\$/)
    const drawings = await page.evaluate(() =>
      ['prints-seal', 'prints-figure'].flatMap((id) =>
        [...document.querySelectorAll(`[data-test-id="${id}"] svg`)].map((s) => s.outerHTML)
      )
    )
    expect(drawings.length).toBeGreaterThanOrEqual(2)
    const digits = new Set(
      entries.flatMap((e) => [String(Math.trunc(e.amount)), String(e.amount).replace('.', '')])
    )
    for (const drawing of drawings) {
      for (const amount of digits) expect(drawing).not.toContain(amount)
    }
  })

  test('signed in: #progress/prints opens Progress at the prints, and a reload keeps it there', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await signedIn(page)
    await write(page, aYear())
    await go(page, 'dashboard')
    await expect(page.getByTestId('dashboard-header')).toBeVisible()
    const atTop = async () => {
      await expect(page.getByTestId('prints-seal')).toHaveAttribute('data-kind', 'print', {
        timeout: 30_000,
      })
      await expect
        .poll(async () => (await page.getByTestId('prints-title').boundingBox())?.y, {
          timeout: 10_000,
        })
        .toBeLessThan(120)
    }
    await go(page, 'progress/prints')
    await atTop()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page).toHaveURL(/#progress\/prints(\?|$)/)
    await atTop()
  })

  test('signed in: deleting a month’s entries takes its print away and keeps the A year badge', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await signedIn(page)
    await write(page, aYear())
    await toPrints(page)
    await expect(page.getByTestId('prints-seal')).toHaveAttribute('data-kind', 'print', {
      timeout: 30_000,
    })
    const aYearBadge = page.getByRole('link', { name: /^A year, earned / })
    await expect(aYearBadge).toBeVisible({ timeout: 30_000 })

    const gone = monthsAgo(6)
    // A list in local-first, a page of rows from the Worker.
    const listed = await viaApp<Row[] | { rows: Row[] }>(
      page,
      'GET',
      `/api/transactions?startDate=${gone}-01&endDate=${gone}-28`
    )
    const rows = Array.isArray(listed) ? listed : listed.rows
    expect(rows).toHaveLength(4)
    for (const row of rows) {
      await viaApp(page, 'DELETE', `/api/transactions/${String(row.id)}`)
    }
    await expect(page.getByTestId('prints-seal')).toHaveAttribute('data-kind', 'plate', {
      timeout: 30_000,
    })
    await expect(page.getByTestId('prints-title')).toHaveText('5 of 12 months')
    await expect(aYearBadge).toBeVisible()
  })

  test('signed in: Share downloads a PNG named for the print’s months', async ({ page }) => {
    test.setTimeout(120_000)
    // No share sheet for files, as on a desktop browser: the print is downloaded.
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'canShare', {
        configurable: true,
        value: () => false,
      })
    })
    await signedIn(page)
    await write(page, aYear())
    await toPrints(page)
    await expect(page.getByTestId('prints-seal')).toHaveAttribute('data-kind', 'print', {
      timeout: 30_000,
    })
    const downloading = page.waitForEvent('download')
    await page.getByTestId('prints-share').click()
    const download = await downloading
    expect(download.suggestedFilename()).toBe(
      `token-circles-print-${monthsAgo(12)}-to-${monthsAgo(1)}.png`
    )
    const png = await readFile((await download.path())!)
    // A PNG, 1200 by 1200: the signature, then the IHDR chunk's width and height.
    expect(png.subarray(1, 4).toString('ascii')).toBe('PNG')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 1200])
    await expect(toastSaying(page, 'Print saved as a PNG.')).toBeVisible()
  })
})
