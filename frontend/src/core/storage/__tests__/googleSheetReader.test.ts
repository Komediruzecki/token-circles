/**
 * Local-first reads a Google Sheet from the browser (handlers/importFlow.ts importGoogleSheet). It
 * starts every way in at once and takes the first that works, in order. A way that fails after an
 * earlier one has answered is a failure no one is waiting for any more, and is not left as an
 * unhandled rejection. Google is the only one it asks: the sheet goes through no other service.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { importGoogleSheet } from '../handlers/importFlow'

const SHEET = 'https://docs.google.com/spreadsheets/d/ledger-sheet/edit'
const CSV = 'Date,Amount,Description\n2026-08-01,-5.00,Coffee\n'
const GVIZ = `/*O_o*/
google.visualization.Query.setResponse(${JSON.stringify({
  table: {
    cols: [
      { id: 'A', label: 'Date' },
      { id: 'B', label: 'Amount' },
      { id: 'C', label: 'Description' },
    ],
    rows: [{ c: [{ v: '2026-08-01' }, { v: -5 }, { v: 'Coffee' }] }],
  },
})});`

/**
 * The Visualization API's answer for a sheet in which Google found no row of names, as it can when
 * every cell is text: the columns come without a name, and all the sheet's rows as rows.
 */
const nameless = (rows: (string | number | null)[][]): string => `/*O_o*/
google.visualization.Query.setResponse(${JSON.stringify({
  table: {
    cols: ['A', 'B', 'C'].map((id) => ({ id, label: '' })),
    rows: rows.map((row) => ({ c: row.map((v) => (v === null ? null : { v })) })),
    parsedNumHeaders: 0,
  },
})});`

/**
 * Google, answering the ways in named here and refusing the others with its sign-in page, as it does
 * for a sheet that is not shared. Returns every address asked, whoever's it is.
 */
function google(answers: { gviz?: string; export?: string }): string[] {
  const asked: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) => {
      asked.push(input)
      const { pathname } = new URL(input)
      const body = pathname.endsWith('/gviz/tq')
        ? answers.gviz
        : pathname.endsWith('/export')
          ? answers.export
          : undefined
      return Promise.resolve(
        body === undefined
          ? new Response('<!DOCTYPE html><title>Sign in</title>', { status: 401 })
          : new Response(body)
      )
    })
  )
  return asked
}

let unhandled: unknown[] = []
const onUnhandled = (reason: unknown) => {
  unhandled.push(reason)
}

beforeEach(() => {
  unhandled = []
  process.on('unhandledRejection', onUnhandled)
})

afterEach(() => {
  process.off('unhandledRejection', onUnhandled)
  vi.unstubAllGlobals()
})

describe("local-first's Google Sheet reader", () => {
  it('takes the first way in that works, and leaves no rejection behind', async () => {
    const failLater: (() => void)[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string) => {
        if (input.includes('/pub?')) return Promise.resolve(new Response(CSV))
        // The other ways in fail, once the first has answered.
        return new Promise<Response>((_, reject) => {
          failLater.push(() => {
            reject(new TypeError('Failed to fetch'))
          })
        })
      })
    )

    const res = await importGoogleSheet({ url: SHEET })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      headers: ['Date', 'Amount', 'Description'],
      rows: [['2026-08-01', '-5.00', 'Coffee']],
    })

    expect(failLater).toHaveLength(2)
    for (const fail of failLater) fail()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(unhandled).toEqual([])
  })

  // Publish to web answers for a published sheet only, so these two are what reads one shared as
  // "Anyone with the link", in this order.
  it.each([
    ['the Visualization API', { gviz: GVIZ, export: CSV }, '-5'],
    ['the CSV export, if that is refused too', { export: CSV }, '-5.00'],
  ])('reads a sheet shared by its link through %s', async (_way, answers, amount) => {
    google(answers)
    const res = await importGoogleSheet({ url: SHEET })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      headers: ['Date', 'Amount', 'Description'],
      rows: [['2026-08-01', amount, 'Coffee']],
    })
  })

  it.each([
    ['its first row', [['Date', 'Amount', 'Description ']], 'Description'],
    ['the first row under empty ones', [[null], ['', ' '], ['Date', 'Amount', 'Note']], 'Note'],
    ['a row that names only some columns', [['Date', 'Amount']], ''],
  ])('takes the names Google did not find from %s', async (_where, top, third) => {
    google({
      gviz: nameless([...top, ['01.08.2026', '-5,00', 'Coffee'], ['02.08.2026', '-7,50', 'Lunch']]),
    })
    expect(await (await importGoogleSheet({ url: SHEET })).json()).toMatchObject({
      headers: ['Date', 'Amount', third],
      rows: [
        ['01.08.2026', '-5,00', 'Coffee'],
        ['02.08.2026', '-7,50', 'Lunch'],
      ],
    })
  })

  // Every entry the import can bring in has an amount it can read. So a first row with one may be an
  // entry, and stays one.
  it.each([
    ['text', '-5,00'],
    ['a number', -5],
  ])('keeps the first entry of a sheet that has no names, its amount %s', async (_kind, amount) => {
    google({
      gviz: nameless([
        ['01.08.2026', amount, 'Coffee'],
        ['02.08.2026', -7.5, 'Lunch'],
      ]),
    })
    expect(await (await importGoogleSheet({ url: SHEET })).json()).toMatchObject({
      headers: ['', '', ''],
      rows: [
        ['01.08.2026', String(amount), 'Coffee'],
        ['02.08.2026', '-7.5', 'Lunch'],
      ],
    })
  })

  it('keeps an empty first row where no names were found', async () => {
    google({
      gviz: nameless([
        [null, null, null],
        ['01.08.2026', -5, 'Coffee'],
      ]),
    })
    expect(await (await importGoogleSheet({ url: SHEET })).json()).toMatchObject({
      headers: ['', '', ''],
      rows: [
        ['', '', ''],
        ['01.08.2026', '-5', 'Coffee'],
      ],
    })
  })

  it('reads a sheet without a single row as it did', async () => {
    google({ gviz: nameless([]) })
    const res = await importGoogleSheet({ url: SHEET })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ headers: ['', '', ''], rows: [] })
  })

  it('leaves the names Google found alone, and a first row without an amount under them', async () => {
    google({ gviz: GVIZ.replace('"v":-5', '"v":null') })
    expect(await (await importGoogleSheet({ url: SHEET })).json()).toMatchObject({
      headers: ['Date', 'Amount', 'Description'],
      rows: [['2026-08-01', '', 'Coffee']],
    })
  })

  it('asks no one but Google for a sheet that is not shared, and says how to share it', async () => {
    const asked = google({})
    const res = await importGoogleSheet({ url: SHEET })
    expect(res.status).toBe(422)
    expect((await res.json()).error).toMatch(/^Couldn't read that sheet\. .*"Anyone with the link"/)
    expect(asked.map((url) => new URL(url).host)).toEqual([
      'docs.google.com',
      'docs.google.com',
      'docs.google.com',
    ])
  })
})
