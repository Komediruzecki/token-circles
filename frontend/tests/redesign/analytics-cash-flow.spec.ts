/**
 * The cash flow chart on Analytics, Flow & Heatmap, measured as the browser draws it: at 390 and
 * 360 px (two ranked lists) and at 1280 px (the drawing), in the light and the dark theme, for each
 * month a case lives in. Both sides add up to the cent and to the summary above them, no text is
 * under 12 px or outside the card, nothing scrolls sideways, rows are 44 px tall on a phone, and
 * text reaches 4.5:1 on the card.
 *
 * Its own two profiles, so the figures are this spec's alone. Invented names and amounts only.
 * Set FLOW_MEASURE_OUT to a file path to have every case's numbers written there as JSON lines.
 */
import { expect, test } from '@playwright/test'
import { appendFileSync } from 'fs'
import { E2E_BASE } from '../e2e-constants'
import { firstProfileId, login } from '../test-helpers'
import type { APIRequestContext, Page } from '@playwright/test'

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 360, height: 800 },
  { width: 1280, height: 800 },
]
const THEMES = ['light', 'dark'] as const

type Row = [description: string, category: string, type: 'income' | 'expense', amount: number]

/** The next month on this machine's calendar, as the app's period and as a day in it. */
function nextMonth(): { key: string; day: string; name: string } {
  const now = new Date()
  const first = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  const key = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}`
  return { key, day: `${key}-03`, name: first.toLocaleString('en-GB', { month: 'long' }) }
}
const NEXT = nextMonth()

const LONG = 'Home insurance and the building maintenance fund'
const TWENTY_IN: Row[] = Array.from({ length: 20 }, (_, i) => [
  `Sample invoice ${i + 1}`,
  `Client ${String.fromCharCode(65 + i)}`,
  'income',
  Math.round((150 + i * 13.37) * 100) / 100,
])
const TWENTY_OUT: Row[] = Array.from({ length: 20 }, (_, i) => [
  `Sample bill ${i + 1}`,
  i === 19 ? LONG : `Spending ${String.fromCharCode(65 + i)}`,
  'expense',
  Math.round((90 + i * 7.11) * 100) / 100,
])

/** Each case: the month it lives in, its rows, and what the summary above the chart says. */
const CASES: {
  name: string
  period: string
  rows: Row[]
  other?: Row[]
  household?: boolean
  includeExcluded?: boolean
  summary: string
  left?: string[]
  right?: string[]
  /** The hash's period, when it is not a month: `period=2015` or `from=…&to=…`. */
  hash?: string
}[] = [
  {
    name: 'one source',
    period: '2015-01',
    rows: [
      ['Sample pay', 'Salary', 'income', 3200],
      ['Sample rent', 'Rent', 'expense', 1100],
      ['Sample market', 'Groceries', 'expense', 420.35],
      ['Sample bus', 'Transport', 'expense', 96.4],
    ],
    summary: '€3,200.00 in, €1,616.75 out, €1,583.25 kept.',
    left: ['Salary'],
    right: ['Rent', 'Groceries', 'Transport', 'Kept'],
  },
  {
    name: 'three sources',
    period: '2015-02',
    rows: [
      ['Sample pay', 'Salary', 'income', 2800],
      ['Sample gig', 'Side work', 'income', 640.5],
      ['Sample interest', 'Interest', 'income', 12.75],
      ['Sample rent', 'Rent', 'expense', 1100],
      ['Sample market', 'Groceries', 'expense', 380],
    ],
    summary: '€3,453.25 in, €1,480.00 out, €1,973.25 kept.',
    left: ['Salary', 'Side work', 'Interest'],
    right: ['Rent', 'Groceries', 'Kept'],
  },
  {
    name: 'one source dominating',
    period: '2015-03',
    rows: [
      ['Sample pay', 'Salary', 'income', 9700],
      ['Sample cashback', 'Cashback', 'income', 12],
      ['Sample interest', 'Interest', 'income', 3.5],
      ['Sample refund', 'Refund', 'income', 40],
      ['Sample rent', 'Rent', 'expense', 1200],
    ],
    summary: '€9,755.50 in, €1,200.00 out, €8,555.50 kept.',
    left: ['Salary', '3 more'],
    right: ['Rent', 'Kept'],
  },
  {
    name: 'twenty sources and twenty categories',
    period: '2015-04',
    rows: [...TWENTY_IN, ...TWENTY_OUT],
    summary: '€5,540.30 in, €3,150.90 out, €2,389.40 kept.',
    left: [
      ...TWENTY_IN.slice(14)
        .map((r) => r[1])
        .reverse(),
      '14 more',
    ],
    right: [
      ...TWENTY_OUT.slice()
        .sort((a, b) => b[3] - a[3])
        .slice(0, 6)
        .map((r) => r[1]),
      '14 more',
      'Kept',
    ],
  },
  {
    name: 'no income',
    period: '2015-05',
    rows: [
      ['Sample rent', 'Rent', 'expense', 900],
      ['Sample market', 'Groceries', 'expense', 210.6],
    ],
    summary: 'No income in May 2015. €1,110.60 out, from savings.',
    left: ['From savings'],
    right: ['Rent', 'Groceries'],
  },
  {
    name: 'overspent',
    period: '2015-06',
    rows: [
      ['Sample pay', 'Salary', 'income', 1000],
      ['Sample rent', 'Rent', 'expense', 2400],
      ['Sample market', 'Groceries', 'expense', 600],
    ],
    summary: '€1,000 in, €3,000 out, €2,000 from savings.',
    left: ['Salary', 'From savings'],
    right: ['Rent', 'Groceries'],
  },
  {
    name: 'a household of two profiles',
    period: '2015-07',
    rows: [
      ['Sample pay', 'Salary', 'income', 2500],
      ['Sample market', 'Groceries', 'expense', 300],
    ],
    other: [
      ['Sample pay too', 'Salary', 'income', 2100],
      ['Sample market too', 'Groceries', 'expense', 180],
    ],
    household: true,
    summary: '€4,600 in, €480 out, €4,120 kept.',
    left: ['Salary'],
    right: ['Groceries', 'Kept'],
  },
  {
    name: 'excluded categories off',
    period: '2015-08',
    rows: [
      ['Sample pay', 'Salary', 'income', 2000],
      ['Sample rent', 'Rent', 'expense', 900],
      ['Sample loan to a friend', 'Lent out', 'expense', 500],
    ],
    summary: '€2,000 in, €900 out, €1,100 kept.',
    left: ['Salary'],
    right: ['Rent', 'Kept'],
  },
  {
    name: 'excluded categories on',
    period: '2015-08',
    rows: [],
    includeExcluded: true,
    summary: '€2,000 in, €1,400 out, €600 kept.',
    left: ['Salary'],
    right: ['Rent', 'Lent out', 'Kept'],
  },
  {
    name: 'a year',
    period: '2015',
    hash: 'period=2015',
    rows: [],
    summary: '€27,449.05 in, €12,758.25 out, €14,690.80 kept.',
  },
  {
    name: 'a range',
    period: '2015-05',
    hash: 'from=2015-05-01&to=2015-06-30',
    rows: [],
    summary: '€1,000.00 in, €4,110.60 out, €3,110.60 from savings.',
    left: ['Salary', 'From savings'],
    right: ['Rent', 'Groceries'],
  },
  {
    name: 'a future month with rows already entered',
    period: NEXT.key,
    rows: [
      ['Sample pay ahead', 'Salary', 'income', 1500],
      ['Sample rent ahead', 'Rent', 'expense', 700],
    ],
    summary: '€1,500 in, €700 out, €800 kept.',
    left: ['Salary'],
    right: ['Rent', 'Kept'],
  },
]

const dayOf = (period: string) => (period === NEXT.key ? NEXT.day : `${period}-14`)

async function seed(
  request: APIRequestContext,
  profile: number,
  rows: readonly (Row & { date?: string })[],
  dates: string[]
): Promise<void> {
  const headers = { 'Content-Type': 'application/json', 'X-Profile-Id': String(profile) }
  // A new profile starts with the default categories: reuse those of the same name and type.
  const listed = await request.get(`${E2E_BASE}/api/categories`, { headers })
  expect(listed.ok(), await listed.text()).toBeTruthy()
  const ids = new Map<string, number>(
    ((await listed.json()) as { id: number; name: string; type: string }[]).map((c) => [
      `${c.type}:${c.name}`,
      c.id,
    ])
  )
  for (const [i, [description, category, type, amount]] of rows.entries()) {
    const key = `${type}:${category}`
    if (!ids.has(key)) {
      const made = await request.post(`${E2E_BASE}/api/categories`, {
        headers,
        data: {
          name: category,
          type,
          color: '#5c6bc0',
          icon: 'tag',
          ...(category === 'Lent out' ? { exclude_from_totals: true } : {}),
        },
      })
      expect(made.ok(), `category ${category}: ${await made.text()}`).toBeTruthy()
      ids.set(key, ((await made.json()) as { id: number }).id)
    }
    const tx = await request.post(`${E2E_BASE}/api/transactions`, {
      headers,
      data: { description, amount, type, date: dates[i], category_id: ids.get(key) },
    })
    expect(tx.ok(), `${description}: ${await tx.text()}`).toBeTruthy()
  }
}

async function newProfile(request: APIRequestContext, home: number, name: string) {
  const made = await request.post(`${E2E_BASE}/api/profiles`, {
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(home) },
    data: { name },
  })
  expect(made.ok(), await made.text()).toBeTruthy()
  return ((await made.json()) as { id: number }).id
}

/** What the card draws, measured: boxes, fonts, contrast, and each side's amounts in cents. */
async function measure(page: Page) {
  return page.getByTestId('analytics-flow-card').evaluate((card) => {
    const parse = (c: string) => {
      const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 1]
      return { r: m[0]!, g: m[1]!, b: m[2]!, a: m[3] ?? 1 }
    }
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const f = (v: number) => {
        const s = v / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
    }
    const background = (el: Element) => {
      for (let at: Element | null = el; at; at = at.parentElement) {
        const c = parse(window.getComputedStyle(at).backgroundColor)
        if (c.a > 0.5) return c
      }
      return { r: 255, g: 255, b: 255, a: 1 }
    }
    const ratio = (
      fg: { r: number; g: number; b: number },
      bg: { r: number; g: number; b: number }
    ) => {
      const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x)
      return (a! + 0.05) / (b! + 0.05)
    }
    const cardBox = card.getBoundingClientRect()
    const cardStyle = window.getComputedStyle(card)
    const inner = {
      left: cardBox.left + parseFloat(cardStyle.paddingLeft) - 0.5,
      right: cardBox.right - parseFloat(cardStyle.paddingRight) + 0.5,
    }
    const texts: { text: string; font: number; contrast: number; cut: boolean; out: boolean }[] = []
    const textEls = [
      ...card.querySelectorAll('svg text'),
      ...[...card.querySelectorAll('h2, h3, p, button span, button')].filter((el) =>
        [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim() !== '')
      ),
    ]
    for (const el of textEls) {
      const s = window.getComputedStyle(el)
      const svgText = el instanceof SVGElement
      const fg = parse(svgText ? s.fill : s.color)
      const b = el.getBoundingClientRect()
      const html = el as HTMLElement
      texts.push({
        text: (el.textContent ?? '').trim().slice(0, 40),
        font: parseFloat(s.fontSize),
        contrast: Math.round(ratio(fg, background(el)) * 100) / 100,
        cut: !svgText && html.scrollWidth > html.clientWidth + 1 && s.overflow !== 'visible',
        out: b.left < inner.left || b.right > inner.right,
      })
    }
    const svg = card.querySelector('svg[data-test-id="analytics-flow-drawing"]')
    const svgBox = svg?.getBoundingClientRect()
    const svgOut = svg
      ? [...svg.querySelectorAll('text, rect')].filter((el) => {
          const b = el.getBoundingClientRect()
          return (
            b.left < svgBox!.left - 0.5 ||
            b.right > svgBox!.right + 0.5 ||
            b.top < svgBox!.top - 0.5 ||
            b.bottom > svgBox!.bottom + 0.5
          )
        }).length
      : 0
    // Labels of one side that overlap each other.
    let clashes = 0
    if (svg) {
      const lists = [...svg.querySelectorAll('[role="list"]')]
      for (const list of lists) {
        const boxes = [...list.querySelectorAll('text')].map((t) => t.getBoundingClientRect())
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i]!
            const b = boxes[j]!
            if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
              clashes++
          }
      }
    }
    const rows = [...card.querySelectorAll('[data-flow-side]')]
    const side = (s: string) =>
      rows
        .filter((r) => r.getAttribute('data-flow-side') === s)
        .map((r) => {
          const label = r.getAttribute('aria-label') ?? ''
          const name = label.split(', ')[0]!
          const amount = (/€([\d,.]+)/.exec(label)?.[1] ?? '0').replace(/[,.]$/, '')
          return { name, cents: Math.round(Number(amount.replace(/,/g, '')) * 100) }
        })
    // Every amount as written in the card: with its cents, or all of them without.
    const written = new Set(
      ((card.textContent ?? '').match(/€[\d,]+(?:\.\d\d)?/g) ?? []).map((a) => a.includes('.'))
    )
    const targets = rows
      .filter((r) => r instanceof HTMLElement)
      .map((r) => Math.round(r.getBoundingClientRect().height))
    return {
      mode: svg ? 'drawing' : 'lists',
      card: { width: Math.round(cardBox.width), height: Math.round(cardBox.height) },
      svg: svgBox ? { width: Math.round(svgBox.width), height: Math.round(svgBox.height) } : null,
      svgOut,
      clashes,
      minFont: Math.min(...texts.map((t) => t.font)),
      minContrast: Math.min(...texts.map((t) => t.contrast)),
      lowContrast: texts.filter((t) => t.contrast < 4.5).map((t) => `${t.text} ${t.contrast}`),
      cut: texts.filter((t) => t.cut).map((t) => t.text),
      outOfCard: texts.filter((t) => t.out).map((t) => t.text),
      minTarget: targets.length ? Math.min(...targets) : null,
      forms: written.size,
      left: side('left'),
      right: side('right'),
      sideways: document.documentElement.scrollWidth - window.innerWidth,
      summary: card.querySelector('[data-test-id="analytics-flow-summary"]')?.textContent ?? '',
      // Income and Expenses in the figures above the tabs: the value under each label.
      kpi: ['income', 'expense'].map(
        (k) =>
          document.querySelector(`[data-test-id="analytics-monthly-${k}"]`)?.children[1]
            ?.textContent ?? ''
      ),
    }
  })
}

test.describe('the cash flow chart', () => {
  test.describe.configure({ mode: 'serial' })
  let profileA = 0
  let profileB = 0

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000)
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    await login(page)
    const home = await firstProfileId(page.context())
    const tag = Date.now().toString(36)
    profileA = await newProfile(ctx.request, home, `Sample Flow A ${tag}`)
    profileB = await newProfile(ctx.request, home, `Sample Flow B ${tag}`)
    const mine = CASES.flatMap((c) => c.rows.map((r) => ({ row: r, date: dayOf(c.period) })))
    await seed(
      ctx.request,
      profileA,
      mine.map((m) => m.row),
      mine.map((m) => m.date)
    )
    const theirs = CASES.flatMap((c) =>
      (c.other ?? []).map((r) => ({ row: r, date: dayOf(c.period) }))
    )
    await seed(
      ctx.request,
      profileB,
      theirs.map((m) => m.row),
      theirs.map((m) => m.date)
    )
    await ctx.close()
  })

  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      test(`${viewport.width} px, ${theme}: every case adds up and fits`, async ({ page }) => {
        test.setTimeout(240_000)
        await page.setViewportSize(viewport)
        await page.goto(`${E2E_BASE}/#analytics`, { waitUntil: 'domcontentloaded' })
        for (const c of CASES) {
          // Storage first, then a load that reads it: several init scripts run in no set order.
          await page.evaluate(
            ([a, b, household, t, hash]) => {
              localStorage.setItem('currentProfileId', String(a))
              sessionStorage.removeItem('tc:tab-profile')
              localStorage.setItem('selectedProfileIds', JSON.stringify(household ? [a, b] : [a]))
              localStorage.setItem('finance-theme', t)
              window.location.hash = `analytics?${hash}`
            },
            [
              profileA,
              profileB,
              Boolean(c.household),
              theme,
              c.hash ?? `period=${c.period}`,
            ] as const
          )
          await page.reload({ waitUntil: 'domcontentloaded' })
          await page.getByTestId('analytics-tab-flow').click()
          const summary = page.getByTestId('analytics-flow-summary')
          if (c.includeExcluded) {
            // The page's data scope glyph holds the switch.
            await page
              .getByTestId('analytics-header')
              .getByRole('button', { name: /data scope/ })
              .first()
              .click({ timeout: 30_000 })
            await page.getByTestId('data-scope-toggle-excluded').first().click()
            await page.keyboard.press('Escape')
          }
          await expect(summary, c.name).toHaveText(c.summary, { timeout: 30_000 })
          const m = await measure(page)
          if (process.env.FLOW_MEASURE_OUT) {
            appendFileSync(
              process.env.FLOW_MEASURE_OUT,
              `${JSON.stringify({ viewport: viewport.width, theme, case: c.name, ...m })}\n`
            )
          }
          const phone = viewport.width < 600
          expect(m.mode, c.name).toBe(phone ? 'lists' : 'drawing')
          if (c.left)
            expect(
              m.left.map((r) => r.name),
              c.name
            ).toEqual(c.left)
          if (c.right)
            expect(
              m.right.map((r) => r.name),
              c.name
            ).toEqual(c.right)
          const sum = (side: { cents: number }[]) => side.reduce((t, r) => t + r.cents, 0)
          expect(sum(m.left), `${c.name}: both sides add up`).toBe(sum(m.right))
          // And to the figures beside them, which show whole euros.
          const savings = m.left.find((r) => r.name === 'From savings')?.cents ?? 0
          const kept = m.right.find((r) => r.name === 'Kept')?.cents ?? 0
          const whole = (cents: number) => `€${Math.round(cents / 100).toLocaleString('en-GB')}`
          // They come from a read of their own, which can land after the chart's.
          await expect
            .poll(async () => (await measure(page)).kpi, {
              message: `${c.name}: Income and Expenses beside it`,
            })
            .toEqual([whole(sum(m.left) - savings), whole(sum(m.right) - kept)])
          expect(m.forms, `${c.name}: amounts with and without cents in one card`).toBe(1)
          expect(m.minFont, `${c.name}: text under 12 px`).toBeGreaterThanOrEqual(12)
          expect(m.lowContrast, `${c.name}: text under 4.5:1`).toEqual([])
          expect(m.cut, `${c.name}: cut text`).toEqual([])
          expect(m.outOfCard, `${c.name}: text outside the card`).toEqual([])
          expect(m.svgOut, `${c.name}: drawn outside the drawing`).toBe(0)
          expect(m.clashes, `${c.name}: labels on top of each other`).toBe(0)
          expect(m.sideways, `${c.name}: sideways scroll`).toBeLessThanOrEqual(0)
          if (phone) expect(m.minTarget!, `${c.name}: rows under 44 px`).toBeGreaterThanOrEqual(44)
        }
      })
    }
  }

  test('a press opens the entries the figures count, and "N more" opens what it folds', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript((a) => {
      localStorage.setItem('currentProfileId', String(a))
      sessionStorage.removeItem('tc:tab-profile')
      localStorage.setItem('selectedProfileIds', JSON.stringify([a]))
    }, profileA)
    await page.goto(`${E2E_BASE}/#analytics?period=2015-03`, { waitUntil: 'domcontentloaded' })
    await page.getByTestId('analytics-tab-flow').click()
    const more = page.getByTestId('analytics-flow-row-left-more')
    await expect(more).toHaveAttribute('aria-expanded', 'false', { timeout: 30_000 })
    await more.click()
    await expect(page.getByTestId('analytics-flow-row-left-category:Refund')).toBeFocused()
    await page.getByTestId('analytics-flow-row-right-category:Rent').click()
    const drawer = page.getByTestId('trace-drawer')
    await expect(drawer.getByTestId('trace-drawer-title')).toHaveText('Rent (March 2015)')
    await expect(
      drawer.getByTestId('trace-drawer-tx-row').filter({ hasText: 'Sample rent' })
    ).toHaveCount(1, { timeout: 15_000 })
  })

  test('the drawing is reached by keyboard and read as two lists', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.addInitScript((a) => {
      localStorage.setItem('currentProfileId', String(a))
      sessionStorage.removeItem('tc:tab-profile')
      localStorage.setItem('selectedProfileIds', JSON.stringify([a]))
    }, profileA)
    await page.goto(`${E2E_BASE}/#analytics?period=2015-01`, { waitUntil: 'domcontentloaded' })
    await page.getByTestId('analytics-tab-flow').click()
    const drawing = page.getByTestId('analytics-flow-drawing')
    await expect(drawing).toBeVisible({ timeout: 30_000 })
    const came = page.getByRole('list', { name: 'Where it came from' })
    const went = page.getByRole('list', { name: 'Where it went' })
    await expect(came.getByRole('listitem')).toHaveCount(1)
    await expect(went.getByRole('listitem')).toHaveCount(4)
    const rent = went.getByRole('button', { name: /^Rent, €1,100/ })
    await rent.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('trace-drawer-title')).toHaveText('Rent (January 2015)')
  })
})
