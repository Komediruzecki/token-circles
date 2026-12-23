import { expect, test } from '@playwright/test'
import { login, navigateToRoute } from './test-helpers'

/**
 * The Dashboard's Summary card as direction A ("Ledger rows"), measured in the real app.
 *
 * Before it, at 1280 px the change line under Net worth was cut ("↑ €1,874.91 vs N..."), the row
 * labels sat 17 px right of the card's title, the figures were 16.64 px (off the type ramp) in the
 * money colour, the chosen row had a tint, a border and a side bar, and on a phone each row's "i"
 * sat 10 px after the figure with a negative margin, away from the label it explains.
 *
 * On a tablet held upright the card stands beside the chart in about 210 px. Until 23 December 2026
 * the label gave way there, and its "i" lay over "Net worth", "Income" and "Expenses".
 */
const SIZES = [
  { name: 'a window', use: { viewport: { width: 1280, height: 800 } } },
  {
    name: 'a phone',
    use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  },
  {
    name: 'a tablet held upright',
    use: { viewport: { width: 834, height: 1194 }, isMobile: true, hasTouch: true },
  },
]

for (const size of SIZES) {
  test.describe(`on ${size.name}`, () => {
    test.use(size.use)

    test('the Summary card keeps one edge, whole change lines and an "i" by each label', async ({
      page,
    }) => {
      await login(page)
      await navigateToRoute(page, 'dashboard')
      const card = page.getByTestId('dashboard-metrics')
      await expect(card.getByTestId('summary-select-kept')).toBeVisible({ timeout: 30000 })
      await card.scrollIntoViewIfNeeded()

      const faults = await card.evaluate((card) => {
        const out: string[] = []
        const border =
          card.getBoundingClientRect().left + parseFloat(getComputedStyle(card).borderLeftWidth)
        const textLeft = (el: Element) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          return range.getBoundingClientRect().left
        }
        const title = card.querySelector('h2')!
        const titleEdge = textLeft(title) - border
        if (Math.abs(titleEdge - 16) > 0.5)
          out.push(`title ${titleEdge.toFixed(1)} px from the border`)
        const primary = getComputedStyle(title).color
        for (const row of card.querySelectorAll<HTMLElement>(
          '[data-test-id^="dashboard-metric-"]'
        )) {
          if (!row.querySelector('[role="radio"]')) continue
          const id = row.dataset.testId
          const label = row.querySelector('[data-summary-label]')!
          const edge = textLeft(label) - border
          if (Math.abs(edge - titleEdge) > 0.5)
            out.push(`${id}: label at ${edge.toFixed(1)}, title at ${titleEdge.toFixed(1)}`)
          const change = row.querySelector<HTMLElement>('[data-test-id="dashboard-metric-change"]')!
          if (change.scrollWidth > change.clientWidth + 0.5) out.push(`${id}: change line cut`)
          if (/[↑↓→]/.test(change.textContent ?? '')) out.push(`${id}: a typed arrow`)
          const figure = row.querySelector('[role="radio"] [class*="value"]')!
          const size = getComputedStyle(figure).fontSize
          if (size !== '20px') out.push(`${id}: figure ${size}`)
          if (getComputedStyle(figure).color !== primary) out.push(`${id}: figure in a colour`)
          for (const el of row.querySelectorAll<HTMLElement>('*')) {
            const px = parseFloat(getComputedStyle(el).fontSize)
            if (
              el.childElementCount === 0 &&
              el.textContent?.trim() &&
              ![12, 14, 16, 20, 24].includes(px)
            )
              out.push(`${id}: ${px} px text "${el.textContent.trim()}"`)
          }
          // The "i": its glyph 4 px after the label's last letter, on the label's line, and its
          // 44 px box hit at every corner, so nothing lies over it and it lies over nothing.
          const tip = row.querySelector<HTMLElement>('[data-info-tip]')!
          const glyph = tip.querySelector('svg')!.getBoundingClientRect()
          const range = document.createRange()
          range.selectNodeContents(label)
          const words = range.getBoundingClientRect()
          const gap = glyph.left - words.right
          if (Math.abs(gap - 4) > 1) out.push(`${id}: glyph ${gap.toFixed(1)} px after its label`)
          const dy = (glyph.top + glyph.bottom) / 2 - (words.top + words.bottom) / 2
          if (Math.abs(dy) > 1.5) out.push(`${id}: glyph ${dy.toFixed(1)} px off its label's line`)
          const box = tip.getBoundingClientRect()
          if (box.width < 44 || box.height < 44)
            out.push(`${id}: "i" box ${box.width}x${box.height}`)
          for (const [x, y] of [
            [box.left + 1, box.top + 1],
            [box.right - 1, box.top + 1],
            [box.left + 1, box.bottom - 1],
            [box.right - 1, box.bottom - 1],
          ] as const) {
            const hit = document.elementFromPoint(x, y)
            if (!hit || !tip.contains(hit))
              out.push(`${id}: "i" corner ${x.toFixed(0)},${y.toFixed(0)} hits ${hit?.tagName}`)
          }
          const glyphStyle = getComputedStyle(tip.querySelector('svg')!)
          if (glyphStyle.boxShadow !== 'none') out.push(`${id}: a disc around the glyph`)
        }
        // One tint marks the choice: no border on it and no bar beside it.
        const chosen = card.querySelector<HTMLElement>('[data-selected="true"]')!
        if (parseFloat(getComputedStyle(chosen).borderTopWidth) > 0)
          out.push('the chosen row has a border')
        if (card.querySelector('[data-test-id="summary-selected-mark"]')) out.push('a side bar')
        return out
      })
      expect(faults).toEqual([])
      await expect(card.getByTestId('summary-today')).toHaveText('Today')
    })

    test('a press on a label chooses its row, and the "i" opens without choosing', async ({
      page,
    }) => {
      await login(page)
      await navigateToRoute(page, 'dashboard')
      const card = page.getByTestId('dashboard-metrics')
      await expect(card.getByTestId('summary-select-kept')).toHaveAttribute(
        'aria-checked',
        'true',
        {
          timeout: 30000,
        }
      )
      await card.getByTestId('dashboard-metric-income').locator('[data-summary-label]').click()
      await expect(card.getByTestId('summary-select-income')).toHaveAttribute(
        'aria-checked',
        'true'
      )
      await expect(page.getByTestId('dashboard-charts').locator('h2').first()).toHaveText(
        'Income each month'
      )
      await card.getByTestId('dashboard-scope-expenses').click()
      await expect(page.getByTestId('dashboard-scope-expenses-panel')).toBeVisible()
      await expect(card.getByTestId('summary-select-income')).toHaveAttribute(
        'aria-checked',
        'true'
      )
    })
  })
}

test('on a tablet held upright the chart takes the height the Summary adds', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 834, height: 1194 },
    isMobile: true,
    hasTouch: true,
  })
  const page = await context.newPage()
  await login(page)
  await navigateToRoute(page, 'dashboard')
  const chart = page.getByTestId('dashboard-charts')
  await expect(chart.getByTestId('overview-hero-bars')).toBeVisible({ timeout: 30000 })
  // Under the plot the card keeps the air it has beside a Summary of the usual height, 43 px.
  const under = () =>
    chart.evaluate((card) => {
      const plot = card.querySelector('[data-test-id="overview-hero-bars"] svg, svg')!
      return card.getBoundingClientRect().bottom - plot.getBoundingClientRect().bottom
    })
  await expect.poll(under).toBeLessThan(60)
  // Turned on its side the Summary is short again, and so is the plot.
  await page.setViewportSize({ width: 1194, height: 834 })
  await expect
    .poll(() => chart.evaluate((card) => card.getBoundingClientRect().height))
    .toBeLessThan(400)
  await context.close()
})
