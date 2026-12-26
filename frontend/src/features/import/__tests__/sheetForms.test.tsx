/**
 * The two places a Google Sheet's link is typed, on the form kit, against the real local-first
 * router on fake-indexeddb. Only Google's side is stubbed: `fetch` answers for the sheets below.
 *
 * Connected Sources' "Add a sheet" (sheetSourceForm.ts) used to keep its button disabled until a
 * link was typed, send any link it was given, and end every failure in a toast ("Could not fetch
 * that sheet", "Could not save the source") with nothing marked. The Import page's link
 * (sheetLinkForm.ts) said its failures in the banner at the top of the page ("Please enter a Google
 * Sheets URL", "Invalid Google Sheets URL or ID"). Now a link that is not a sheet's, and a name too
 * long to keep, are marked at their field before anything is sent, in the words both runtimes use
 * (shared/importSourceSchema.ts); a sheet that cannot be read is marked at the link in the
 * runtime's words; and a refusal the server sends is marked at the field it names.
 */
import { createRoot } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { IMPORT_SOURCE_MESSAGES as M } from '../../../../../shared/importSourceSchema.messages'
import { asked as askedFor } from '../../../components/lineForm/testing'
import { setPage } from '../../../core/appStore'
import { __resetDataVersionsForTest } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { removeToast, toasts } from '../../../core/toastStore'
import type { apiFetch as ApiFetch } from '../../../core/apiFetch'
import type { ImportFlow } from '../importFlow'

/** What reached the router, what it answered, and an answer to give instead of its own, once. */
const net = vi.hoisted(() => ({
  sent: [] as string[],
  answers: [] as Array<{ path: string; status: number; body: unknown }>,
  answerOnce: null as null | { path: string; response: () => Response },
}))

vi.mock('../../../core/apiFetch', async (importOriginal) => {
  const real = await importOriginal<{ apiFetch: typeof ApiFetch }>()
  return {
    ...real,
    apiFetch: async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      if (method !== 'GET') net.sent.push(`${method} ${url}`)
      if (net.answerOnce && method !== 'GET' && url === net.answerOnce.path) {
        const { response } = net.answerOnce
        net.answerOnce = null
        return response()
      }
      const answer = await real.apiFetch(url, init)
      if (method !== 'GET') {
        const body: unknown = await answer
          .clone()
          .json()
          .catch(() => null)
        net.answers.push({ path: url, status: answer.status, body })
      }
      return answer
    },
  }
})

/** A sheet anyone with the link can read, and one shared with nobody. */
const LEDGER = 'https://docs.google.com/spreadsheets/d/ledger-sheet/edit#gid=0'
const PRIVATE = 'https://docs.google.com/spreadsheets/d/private-sheet/edit'
const EMPTY = 'https://docs.google.com/spreadsheets/d/empty-sheet/edit'
/** A link from Publish to web: its id comes after /d/e/, and neither runtime can fetch it. */
const PUBLISHED = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vExampleOnly/pubhtml'
const CSV = 'Date,Amount,Description\n2026-08-01,-5.00,Coffee\n2026-08-02,-12.40,Lunch\n'
const GVIZ = `/*O_o*/
google.visualization.Query.setResponse(${JSON.stringify({
  table: {
    cols: [
      { id: 'A', label: 'Date' },
      { id: 'B', label: 'Amount' },
      { id: 'C', label: 'Description' },
    ],
    rows: [
      { c: [{ v: '2026-08-01' }, { v: -5 }, { v: 'Coffee' }] },
      { c: [{ v: '2026-08-02' }, { v: -12.4 }, { v: 'Lunch' }] },
    ],
  },
})});`

/** A sheet with categories and an account column, read the same either way in. */
const TYPED = 'https://docs.google.com/spreadsheets/d/typed-sheet/edit'
const TYPED_ROWS = [
  ['Date', 'Amount', 'Description', 'Category', 'Means of Payment'],
  ['2026-08-01', '12.00', 'Example shop', 'Groceries', 'Example Card'],
  ['2026-08-02', '2500.00', 'Example pay', 'Salary', 'Example Card'],
]
const TYPED_CSV = `${TYPED_ROWS.map((row) => row.join(',')).join('\n')}\n`
const TYPED_GVIZ = `/*O_o*/
google.visualization.Query.setResponse(${JSON.stringify({
  table: {
    cols: TYPED_ROWS[0].map((label, i) => ({ id: String.fromCharCode(65 + i), label })),
    rows: TYPED_ROWS.slice(1).map((row) => ({ c: row.map((v) => ({ v })) })),
  },
})});`

/** Google, as local-first's sheet reader meets it: every way in to the ledger works. */
async function google(input: RequestInfo | URL): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input)
  if (url.includes('/d/typed-sheet/')) {
    return new Response(url.includes('/gviz/') ? TYPED_GVIZ : TYPED_CSV, { status: 200 })
  }
  if (url.includes('/d/ledger-sheet/')) {
    return new Response(url.includes('/gviz/') ? GVIZ : CSV, { status: 200 })
  }
  if (url.includes('/d/empty-sheet/')) {
    return new Response(url.includes('/gviz/') ? GVIZ.replace(/"rows":\[.*\]/, '"rows":[]') : '', {
      status: 200,
    })
  }
  return new Response('<!DOCTYPE html><title>Sign in</title>', { status: 401 })
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../ConnectedSources'),
    import('../ImportDataEntry'),
    import('../../../core/storage/localApiRouter'),
  ])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Household', created_at: '2026-01-01T00:00:00.000Z' })
  for (const toast of toasts()) removeToast(toast.id)
  net.sent.length = 0
  net.answers.length = 0
  net.answerOnce = null
  vi.stubGlobal('fetch', vi.fn(google))
  Element.prototype.scrollIntoView = () => {}
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
})

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

const describedBy = (el: HTMLElement): string =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' | ')

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

/** Every address local-first asked, Google's or another's. */
const asked = () =>
  vi
    .mocked(globalThis.fetch)
    .mock.calls.map(([input]) => String(input instanceof Request ? input.url : input))
const inputOf = (id: string) => byTestId(id) as HTMLInputElement
const buttonOf = (id: string) => byTestId(id) as HTMLButtonElement

const labelOf = (control: HTMLElement) =>
  host.querySelector<HTMLLabelElement>(`label[for="${control.id}"]`)?.textContent

function type(control: HTMLInputElement, text: string): void {
  control.value = text
  control.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

function submit(button: HTMLButtonElement): void {
  button.click()
}

async function storedSources(): Promise<Record<string, unknown>[]> {
  return (await (await getDB()).getAll('import_sources')) as Record<string, unknown>[]
}

describe('Connected Sources: Add a sheet', () => {
  const urlInput = () => inputOf('source-url-input')
  const labelInput = () => inputOf('source-label-input')
  const save = () => buttonOf('source-save')

  const addButton = () =>
    Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Add a sheet')

  async function openAdd(): Promise<void> {
    setPage('import')
    const { ConnectedSources } = await import('../ConnectedSources')
    dispose = render(() => <ConnectedSources />, host)
    const add = await vi.waitFor(() => {
      expect(addButton()).toBeDefined()
      return addButton()!
    })
    add.click()
    await vi.waitFor(() => {
      expect(byTestId('source-add-form')).not.toBeNull()
    })
    net.sent.length = 0
  }

  it('asks for the link, and for a name one can leave out', async () => {
    await openAdd()
    const form = byTestId('source-add-form')!
    expect(askedFor(form, 'Google Sheets link')).toBe(urlInput())
    expect(askedFor(form, 'Name')).toBe(labelInput())
    expect(urlInput().required).toBe(true)
    expect(labelInput().required).toBe(false)
  })

  it('opens over the page, and gives the focus back to the button that opened it', async () => {
    await openAdd()
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'Add a sheet'
    )
    // The page stands as it was under it. Safari leaves the focus where it was as a button is pressed.
    expect(addButton()).toBeDefined()
    await vi.waitFor(() => {
      expect(host.textContent).toContain('No saved sheets yet.')
    })
    type(urlInput(), LEDGER)
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await vi.waitFor(() => {
      expect(host.querySelector('[role="dialog"]')).toBeNull()
      expect(document.activeElement).toBe(addButton())
    })
    addButton()!.click()
    await vi.waitFor(() => {
      expect(urlInput().value).toBe('')
    })
  })

  it('is saved, and in the list, when its dialog is closed while the sheet is read', async () => {
    await openAdd()
    type(urlInput(), LEDGER)
    type(labelInput(), 'Bank ledger')
    submit(save())
    buttonOf('source-cancel').click()
    await vi.waitFor(() => {
      expect(host.querySelector('[aria-label="Sync Bank ledger"]')).not.toBeNull()
    })
    expect(byTestId('source-add-form')).toBeNull()
    expect(await storedSources()).toHaveLength(1)
    expect(successToasts()).toEqual(['Saved "Bank ledger". Sync it from here whenever you like.'])
  })

  it('marks a link that is not a sheet, focuses it, and sends nothing', async () => {
    await openAdd()
    for (const link of ['', 'https://example.com/ledger.csv']) {
      type(urlInput(), link)
      submit(save())
      await vi.waitFor(() => {
        expect(urlInput().getAttribute('aria-invalid')).toBe('true')
      })
      expect(describedBy(urlInput())).toContain(M.url)
      expect(document.activeElement).toBe(urlInput())
    }
    expect(net.sent).toEqual([])
    expect(await storedSources()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('marks a link from Publish to web in its own words, and sends nothing', async () => {
    await openAdd()
    type(urlInput(), PUBLISHED)
    submit(save())
    await vi.waitFor(() => {
      expect(urlInput().getAttribute('aria-invalid')).toBe('true')
    })
    expect(describedBy(urlInput())).toContain(M.published)
    expect(describedBy(urlInput())).not.toContain(M.url)
    expect(net.sent).toEqual([])
    expect(asked()).toEqual([])
    expect(await storedSources()).toEqual([])
  })

  it('asks for a sheet shared by its link, not a published one', async () => {
    await openAdd()
    const form = byTestId('source-add-form')?.textContent ?? ''
    expect(form).not.toMatch(/publish/i)
    // How to share it is the link's own info.
    byTestId('source-link-info')!.click()
    const info =
      document.querySelector('[data-test-id="source-link-info-panel"]')?.textContent ?? ''
    expect(info).toContain('Share the sheet so anyone with the link can view it.')
    expect(info).not.toMatch(/publish/i)
  })

  it('marks a name too long to keep, and sends nothing', async () => {
    await openAdd()
    type(urlInput(), LEDGER)
    type(labelInput(), 'x'.repeat(201))
    submit(save())
    await vi.waitFor(() => {
      expect(labelInput().getAttribute('aria-invalid')).toBe('true')
    })
    expect(describedBy(labelInput())).toContain(M.labelLength)
    expect(urlInput().getAttribute('aria-invalid')).toBeNull()
    expect(document.activeElement).toBe(labelInput())
    expect(net.sent).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('marks a sheet it cannot read at its link, saying how to share it or upload it instead', async () => {
    await openAdd()
    type(urlInput(), PRIVATE)
    submit(save())
    await vi.waitFor(() => {
      expect(urlInput().getAttribute('aria-invalid')).toBe('true')
    })
    expect(describedBy(urlInput())).toContain(M.sheetUnreadable)
    expect(net.sent).toEqual(['POST /api/import/googlesheet'])
    const [answer] = net.answers
    expect(answer).toMatchObject({
      path: '/api/import/googlesheet',
      status: 422,
      body: { error: M.sheetUnreadable },
    })
    // The advice is the link's own, to share it by its link, not to publish it: the field refuses
    // the link Publish to web gives (M.published).
    expect(M.sheetUnreadable).toContain(
      'In Google Sheets, choose Share, set General access to "Anyone with the link", and paste that link instead.'
    )
    expect(M.sheetUnreadable).not.toMatch(/publish/i)
    expect(await storedSources()).toEqual([])
    expect(failureToasts()).toEqual([])
    expect(byTestId('source-add-form')).not.toBeNull()
  })

  it('marks a sheet with no header row at its link', async () => {
    await openAdd()
    type(urlInput(), EMPTY)
    submit(save())
    await vi.waitFor(() => {
      expect(describedBy(urlInput())).toContain(M.sheetEmpty)
    })
    expect(await storedSources()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it("marks the field a server's refusal names, its link under the link", async () => {
    await openAdd()
    // As the Worker refuses a source: the link is the source's `config.url`.
    net.answerOnce = {
      path: '/api/import-sources',
      response: () =>
        new Response(JSON.stringify({ error: M.url, fields: { 'config.url': M.url } }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        }),
    }
    type(urlInput(), LEDGER)
    submit(save())
    await vi.waitFor(() => {
      expect(urlInput().getAttribute('aria-invalid')).toBe('true')
    })
    expect(describedBy(urlInput())).toContain(M.url)
    expect(document.activeElement).toBe(urlInput())
    expect(net.sent).toEqual(['POST /api/import/googlesheet', 'POST /api/import-sources'])
    expect(await storedSources()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('saves the sheet with its columns by name, says so, and closes', async () => {
    await openAdd()
    type(urlInput(), ` ${LEDGER} `)
    type(labelInput(), '  Bank ledger ')
    submit(save())
    await vi.waitFor(() => {
      expect(byTestId('source-add-form')).toBeNull()
    })
    expect(net.sent).toEqual(['POST /api/import/googlesheet', 'POST /api/import-sources'])
    expect(await storedSources()).toEqual([
      expect.objectContaining({
        kind: 'google_sheet',
        label: 'Bank ledger',
        // No tab name: the link's gid is the tab, and neither runtime makes one up (finding 11).
        config: { url: LEDGER },
        mapping: expect.objectContaining({
          date: 'Date',
          amount: 'Amount',
          description: 'Description',
        }),
        schedule: 'manual',
      }),
    ])
    expect(successToasts()).toEqual(['Saved "Bank ledger". Sync it from here whenever you like.'])
    expect(failureToasts()).toEqual([])
    await vi.waitFor(() => {
      expect(host.querySelector('[aria-label="Sync Bank ledger"]')).not.toBeNull()
    })
  })

  // Review of 19 Nov, round 4: the daily sync types a sheet's rows as Sync does only where the
  // sheet was saved with types. One saved with none keeps its amounts' signs overnight, as every
  // earlier release synced it, so Add a sheet saves the types a fresh import gives its values.
  it("saves the types a fresh import gives the sheet's categories and accounts", async () => {
    await openAdd()
    type(urlInput(), TYPED)
    submit(save())
    await vi.waitFor(() => {
      expect(byTestId('source-add-form')).toBeNull()
    })
    expect(await storedSources()).toEqual([
      expect.objectContaining({
        category_types: { Groceries: 'expense', Salary: 'income', 'Example Card': 'account' },
      }),
    ])
  })

  // F4: a sheet an import has brought in is saved with the choices that import made
  // (shared/importChoices.ts): Means of Payment left unmapped and Groceries picked as excluded
  // from totals, where a fresh read maps the column and types Groceries an expense.
  it('saves a sheet an import has brought in with the columns and types that import chose', async () => {
    const { apiFetch } = await import('../../../core/apiFetch')
    const remembered = await apiFetch('/api/import-choices', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': '1' },
      body: JSON.stringify({
        url: TYPED,
        mapping: {
          date: 'Date',
          amount: 'Amount',
          description: 'Description',
          category: 'Category',
          means_of_payment: '',
        },
        category_types: { Groceries: 'excluded', Salary: 'income' },
        picked_types: ['Groceries'],
      }),
    })
    expect(remembered.ok).toBe(true)
    await openAdd()
    type(urlInput(), TYPED)
    submit(save())
    await vi.waitFor(() => {
      expect(byTestId('source-add-form')).toBeNull()
    })
    const [saved, ...rest] = await storedSources()
    expect(rest).toEqual([])
    expect(saved.mapping).toEqual({
      date: 'Date',
      amount: 'Amount',
      description: 'Description',
      category: 'Category',
    })
    expect(saved.category_types).toEqual({ Groceries: 'excluded', Salary: 'income' })
  })

  it('names a sheet saved without a name a Google Sheet, and opens empty the next time', async () => {
    await openAdd()
    type(urlInput(), LEDGER)
    submit(save())
    await vi.waitFor(() => {
      expect(byTestId('source-add-form')).toBeNull()
    })
    // Its tab's name is not known, so it is named for what it is (it was "Sheet1", made up).
    expect(await storedSources()).toEqual([expect.objectContaining({ label: 'Google Sheet' })])
    addButton()!.click()
    await vi.waitFor(() => {
      expect(byTestId('source-add-form')).not.toBeNull()
    })
    expect(urlInput().value).toBe('')
    expect(labelInput().value).toBe('')
  })
})

describe("the Import page's Google Sheets link", () => {
  const urlInput = () => inputOf('import-sheet-url')
  const fetchButton = () => buttonOf('import-sheet-fetch')

  async function openSheets(): Promise<ImportFlow> {
    setPage('import')
    const { ImportDataEntry } = await import('../ImportDataEntry')
    const { createImportFlow } = await import('../importFlow')
    let flow!: ImportFlow
    dispose = createRoot((disposeRoot) => {
      flow = createImportFlow({ initialTab: 'google-sheets' })
      flow.init()
      const unmount = render(() => <ImportDataEntry flow={flow} />, host)
      return () => {
        unmount()
        disposeRoot()
      }
    })
    await vi.waitFor(() => {
      expect(byTestId('import-sheet-url')).not.toBeNull()
    })
    net.sent.length = 0
    return flow
  }

  it('labels the link', async () => {
    await openSheets()
    expect(labelOf(urlInput())).toBe('Google Sheets link')
  })

  it('marks a link that is not a sheet, focuses it, sends nothing, and leaves the banner empty', async () => {
    const flow = await openSheets()
    for (const link of ['', 'docs.google.com/my-ledger']) {
      type(urlInput(), link)
      submit(fetchButton())
      await vi.waitFor(() => {
        expect(urlInput().getAttribute('aria-invalid')).toBe('true')
      })
      expect(describedBy(urlInput())).toContain(M.url)
      expect(document.activeElement).toBe(urlInput())
    }
    expect(net.sent).toEqual([])
    expect(flow.error()).toBeNull()
    expect(failureToasts()).toEqual([])
  })

  it('marks a link from Publish to web in its own words, fetches nothing, and leaves the banner empty', async () => {
    const flow = await openSheets()
    type(urlInput(), PUBLISHED)
    submit(fetchButton())
    await vi.waitFor(() => {
      expect(urlInput().getAttribute('aria-invalid')).toBe('true')
    })
    expect(describedBy(urlInput())).toContain(M.published)
    expect(describedBy(urlInput())).not.toContain(M.url)
    expect(document.activeElement).toBe(urlInput())
    expect(net.sent).toEqual([])
    expect(asked()).toEqual([])
    expect(flow.error()).toBeNull()
    expect(failureToasts()).toEqual([])
  })

  it('asks for a sheet shared by its link, not a published one', async () => {
    await openSheets()
    byTestId('import-sheet-help')!.click()
    const help =
      document.querySelector('[data-test-id="import-sheet-help-panel"]')?.textContent ?? ''
    expect(help).toContain('Share the sheet so anyone with the link can view it.')
    expect(help).not.toMatch(/publish/i)
  })

  it('marks a sheet it cannot read at its link, saying how to share it, not in the banner', async () => {
    const flow = await openSheets()
    type(urlInput(), PRIVATE)
    submit(fetchButton())
    await vi.waitFor(() => {
      expect(urlInput().getAttribute('aria-invalid')).toBe('true')
    })
    expect(describedBy(urlInput())).toContain(M.sheetUnreadable)
    expect(net.sent).toEqual(['POST /api/import/googlesheet'])
    expect(flow.error()).toBeNull()
    expect(flow.activeStep()).toBe('upload')
    expect(failureToasts()).toEqual([])
    // Google refused, and no one else was asked.
    expect([...new Set(asked().map((url) => new URL(url).host))]).toEqual(['docs.google.com'])
  })

  it("marks the Worker's answer for a sheet it cannot read, or an empty one, at the link", async () => {
    const flow = await openSheets()
    // As the Worker answers them (fetchGoogleSheetRows in worker/src/routes/imports.ts): 501, its
    // words as `error`, its own reason beside them, and no field named.
    for (const [words, reason] of [
      [M.sheetUnreadable, 'HTTP 404'],
      [M.sheetEmpty, 'No rows found'],
    ]) {
      net.answerOnce = {
        path: '/api/import/googlesheet',
        response: () =>
          new Response(JSON.stringify({ error: words, reason }), {
            status: 501,
            headers: { 'content-type': 'application/json' },
          }),
      }
      type(urlInput(), PRIVATE)
      submit(fetchButton())
      await vi.waitFor(() => {
        expect(describedBy(urlInput())).toContain(words)
      })
      expect(describedBy(urlInput())).not.toContain(reason)
    }
    expect(flow.error()).toBeNull()
    expect(flow.activeStep()).toBe('upload')
    expect(failureToasts()).toEqual([])
  })

  it('takes a sheet it can read to the mapping step, its columns read', async () => {
    const flow = await openSheets()
    type(urlInput(), LEDGER)
    submit(fetchButton())
    await vi.waitFor(() => {
      expect(flow.activeStep()).toBe('mapping')
    })
    expect(flow.currentHeaders()).toEqual(['Date', 'Amount', 'Description'])
    expect(urlInput().getAttribute('aria-invalid')).toBeNull()
    expect(flow.error()).toBeNull()
    expect(failureToasts()).toEqual([])
  })

  it('shows a link the flow was given while the page was being drawn', async () => {
    setPage('import')
    const { ImportDataEntry } = await import('../ImportDataEntry')
    const { createImportFlow } = await import('../importFlow')
    dispose = createRoot((disposeRoot) => {
      const flow = createImportFlow({ initialTab: 'google-sheets' })
      const unmount = render(() => {
        const page = <ImportDataEntry flow={flow} />
        // After the field is made, before its effects first run.
        flow.setSheetUrl(LEDGER)
        return page
      }, host)
      return () => {
        unmount()
        disposeRoot()
      }
    })
    await vi.waitFor(() => {
      expect(urlInput().value).toBe(LEDGER)
    })
  })

  it('empties the link, and its mark, when the flow starts over', async () => {
    const flow = await openSheets()
    type(urlInput(), 'not a link')
    submit(fetchButton())
    await vi.waitFor(() => {
      expect(urlInput().getAttribute('aria-invalid')).toBe('true')
    })
    flow.resetForm()
    await vi.waitFor(() => {
      expect(urlInput().value).toBe('')
    })
    expect(urlInput().getAttribute('aria-invalid')).toBeNull()
  })
})
