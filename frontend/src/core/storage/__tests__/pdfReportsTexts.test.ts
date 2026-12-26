/**
 * What the four PDF reports say, in words: each text in English, in the order it is written on the
 * page, and no plain word left in the test language. jsPDF is stood in for by a page that notes what
 * is written on it, and the pictures of the charts by empty ones; the words a chart is handed are
 * noted too.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unmovedTexts } from '../../../__tests__/unmovedTexts'
import { openLanguage } from '../../language'
import {
  generateAnnualPdf,
  generateMonthlyPdf,
  generatePlSummaryPdf,
  generateTaxSummaryPdf,
} from '../clientPdfReports'
import { computeOrbitRings } from '../reportCharts'

const page = vi.hoisted(() => ({ written: [] as string[], rows: [] as unknown[] }))

vi.mock('jspdf', () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 446, getHeight: () => 631 } }
    text = (words: string) => page.written.push(words)
    output = () => new Blob([])
    addPage = () => page.written.push('--')
    addImage = () => {}
    line = () => {}
    rect = () => {}
    roundedRect = () => {}
    setDrawColor = () => {}
    setFillColor = () => {}
    setFont = () => {}
    setFontSize = () => {}
    setLineWidth = () => {}
    setTextColor = () => {}
  },
}))
vi.mock('../../reportFonts', () => ({
  PDF_FONT: { body: 'Inter', display: 'Fraunces' },
  ensurePdfFonts: async () => true,
}))
vi.mock('../../apiFetch', () => ({
  apiFetch: async (url: string) =>
    Response.json(
      url.startsWith('/api/categories') ? CATEGORIES : { rows: page.rows, total: page.rows.length }
    ),
}))

const CATEGORIES = [
  { id: 1, name: 'CATEGORY-A', type: 'income' },
  { id: 2, name: 'CATEGORY-B', type: 'expense', tax_deductible: true },
  { id: 3, name: 'CATEGORY-C', type: 'expense' },
]
const row = (id: number, type: string, category: number | null, amount: number, date: string) => ({
  ...{ id, type, category_id: category, amount, amount_local: amount, date, currency: 'EUR' },
})
const ROWS = [
  row(1, 'income', 1, 3000, '2041-02-01'),
  row(2, 'income', null, 1000, '2041-02-03'),
  row(3, 'expense', 2, 1200, '2041-02-07'),
  row(4, 'expense', 3, 700, '2041-02-11'),
  row(5, 'expense', null, 45.5, '2041-02-12'),
]

/** A chart is asked for with its words in it, and answered with an empty picture. */
class Painter extends EventTarget {
  postMessage({ id, chartData }: { id: number; chartData: ChartWords }) {
    page.written.push(...chartData.labels, ...chartData.datasets.map((set) => set.label ?? '-'))
    queueMicrotask(() =>
      this.dispatchEvent(new MessageEvent('message', { data: { id, blob: new Blob([]) } }))
    )
  }
}
interface ChartWords {
  labels: string[]
  datasets: { label?: string }[]
}

const REPORTS: Readonly<Record<string, () => Promise<Blob>>> = {
  'a month': () => generateMonthlyPdf('2041-02', false),
  'a year gone by': () => generateAnnualPdf(2040, false),
  'the year so far': () => generateAnnualPdf(2041, false),
  'the taxes of a year': () => generateTaxSummaryPdf(2041, false),
  'profit and loss': () => generatePlSummaryPdf(2041, false),
}
const EMPTY: Readonly<Record<string, () => Promise<Blob>>> = {
  'a month without a transaction': REPORTS['a month'],
  'the taxes of a year without one': REPORTS['the taxes of a year'],
  'profit and loss without one': REPORTS['profit and loss'],
}
const SCENES = { ...REPORTS, ...EMPTY }

async function written(name: string): Promise<string[]> {
  page.rows = name in EMPTY ? [] : ROWS
  await SCENES[name]()
  return page.written
}

beforeEach(() => {
  page.written = []
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('currentProfileId', '1')
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2041, 2, 9, 12) })
  vi.stubGlobal('Worker', Painter)
  // jsdom draws no picture: the ring gives way to the doughnut, which the painter answers.
  vi.stubGlobal(
    'Image',
    class {
      onerror = () => {}
      set src(_: string) {
        queueMicrotask(() => {
          this.onerror()
        })
      }
    }
  )
  URL.createObjectURL = () => 'blob:picture'
  URL.revokeObjectURL = () => {}
})
afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
  await openLanguage('en')
})

describe('in English', () => {
  it.each(Object.keys(SCENES))('%s', async (name) => {
    expect(await written(name)).toMatchSnapshot()
  })
  it('the rings past the sixth, and one without a name', () => {
    const rows = Array.from({ length: 9 }, (_, at) => ({
      name: at === 0 ? '' : `CATEGORY-${at}`,
      total: 100 - at,
    }))
    expect(computeOrbitRings(rows).rings.map(({ name }) => name)).toMatchSnapshot()
  })
})

describe('in the test language', () => {
  it.each(Object.keys(SCENES))('%s has no plain word left', async (name) => {
    await openLanguage('en-XA')
    const paper = document.createElement('div')
    for (const words of await written(name))
      paper.append(Object.assign(document.createElement('p'), { textContent: words }))
    expect(paper.childElementCount).toBeGreaterThan(5)
    expect(
      unmovedTexts(paper, ['CATEGORY-A', 'CATEGORY-B', 'CATEGORY-C', 'Token Circles'])
    ).toEqual([])
  })
})
