/**
 * Local-first's receipt files, as the Worker keeps and answers them (shared/receiptFiles.ts): an
 * upload takes the five receipt types only; a file is answered as one of them or as a download,
 * with nosniff, a sandbox policy and a name that cannot break the header; and a restore keeps each
 * file as what its bytes are, whatever type and name the backup gives it.
 *
 * Against the real `idb` library on fake-indexeddb (src/test-setup.ts). Invented names and bytes.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { getDB, IndexedDBAdapter } from '../idb.js'
import { receiptsGetFile, receiptsGetFileByName, receiptsUpload } from '../localHandlers.js'
import type { ExportData } from '../../../types/storage'

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const PDF = new TextEncoder().encode('%PDF-1.4\n%%EOF\n')
const HTML = new TextEncoder().encode('<!doctype html><script>parent.marker = 1</script>')
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of ['profiles', 'transactions', 'receipts', 'settings']) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Home', created_at: '2026-01-01' })
})

function upload(file: File): Promise<Response> {
  const form = new FormData()
  form.append('receipt', file)
  return receiptsUpload(form)
}

/** A receipt row as an earlier version could have stored it. */
async function stored(name: string, type: string, bytes: Uint8Array): Promise<number> {
  const db = await getDB()
  return (await db.add('receipts', {
    transaction_id: null,
    filename: `1-${name}`,
    original_name: name,
    file_type: type,
    file_size: bytes.length,
    file_data: bytes.buffer.slice(0),
    storage_path: '',
    profile_id: 1,
    uploaded_at: '2026-12-01T10:00:00.000Z',
  })) as number
}

const answers = async (id: number) => {
  const db = await getDB()
  const row = (await db.get('receipts', id)) as { filename: string }
  return [
    await receiptsGetFile({ p1: String(id) }),
    await receiptsGetFileByName({ p1: row.filename }),
  ]
}

describe('a local-first receipt upload', () => {
  it('refuses a type outside the five, as the Worker does', async () => {
    for (const type of ['text/html', 'image/svg+xml', '']) {
      const res = await upload(new File([HTML], 'page.html', { type }))
      expect(res.status, type).toBe(400)
      expect(((await res.json()) as { error: string }).error).toBe(
        `Unsupported file type: ${type || 'unknown'}`
      )
    }
    expect(await (await getDB()).count('receipts')).toBe(0)
  })

  it('keeps a photo, under a name with no text-reversing mark or quote', async () => {
    const res = await upload(new File([PNG], 'til"l\u202Egnp.exe', { type: 'image/png' }))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { original_name: string; file_type: string }
    expect(body).toMatchObject({ original_name: 'tillgnp.exe', file_type: 'image/png' })
  })
})

describe('a local-first receipt file', () => {
  it('of a stored type outside the five is answered as a download, by id and by name', async () => {
    const id = await stored('page.html', 'text/html', HTML)
    for (const res of await answers(id)) {
      expect(Object.fromEntries(res.headers)).toEqual({
        'content-type': 'application/octet-stream',
        'content-disposition': `attachment; filename="page.html"; filename*=UTF-8''page.html`,
        'x-content-type-options': 'nosniff',
        'content-security-policy': 'sandbox',
      })
    }
  })

  it('of one of the five is answered as itself, inline', async () => {
    const id = await stored('scan.pdf', 'application/pdf', PDF)
    for (const res of await answers(id)) {
      expect(res.headers.get('Content-Type')).toBe('application/pdf')
      expect(res.headers.get('Content-Disposition')).toMatch(/^inline;/)
      expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([...PDF])
    }
  })

  it('stored with no type is answered as what its bytes are', async () => {
    const photo = await stored('lunch', '', PNG)
    expect((await answers(photo))[0]!.headers.get('Content-Type')).toBe('image/png')
    const page = await stored('page', 'application/octet-stream', HTML)
    expect((await answers(page))[0]!.headers.get('Content-Type')).toBe('application/octet-stream')
  })

  it('under a stored name that would break the header, answers a safe one', async () => {
    const id = await stored('a"b\r\nSet-Cookie: x=1.pdf', 'application/pdf', PDF)
    const [res] = await answers(id)
    expect(res!.headers.get('Content-Disposition')).toBe(
      `inline; filename="abSet-Cookie: x=1.pdf"; filename*=UTF-8''abSet-Cookie%3A%20x%3D1.pdf`
    )
  })
})

describe('a local-first restore', () => {
  it('keeps each receipt file as what its bytes are, and its name without breaking marks', async () => {
    const adapter = new IndexedDBAdapter()
    const files = [
      { id: 1, name: 'a-photo.html', type: 'text/html', bytes: PNG },
      { id: 2, name: 'b-page.png', type: 'image/png', bytes: HTML },
      { id: 3, name: '../c\r\n"scan\u202E', type: '', bytes: PDF },
      { id: 4, name: 'd-blank.png', type: 'image/png', bytes: new Uint8Array(0) },
    ]
    const data = {
      version: '2.0.0',
      export_date: '2026-12-01T10:00:00.000Z',
      settings: {},
      profiles: [{ id: 1, name: 'Home', created_at: '2026-01-01' }],
      transactions: [],
      categories: [],
      accounts: [],
      budgets: [],
      goals: [],
      loans: [],
      receipts: files.map((file) => ({
        id: file.id,
        transaction_id: null,
        filename: `f${file.id}`,
        original_name: file.name,
        file_type: file.type,
        file_size: file.bytes.length,
        storage_path: '',
        profile_id: 1,
      })),
      receiptFiles: files.map((file) => ({
        receipt_id: file.id,
        content_type: file.type,
        data_base64: b64(file.bytes),
      })),
    } as unknown as ExportData

    const outcome = await adapter.importData(data)
    expect(outcome.receipts_without_file).toEqual(['d-blank.png'])

    const rows = (await (await getDB()).getAll('receipts')) as Array<{
      id: number
      original_name: string
      file_type: string
      file_data: ArrayBuffer
    }>
    rows.sort((a, b) => a.original_name.localeCompare(b.original_name))
    expect(rows.map((row) => [row.original_name, row.file_type])).toEqual([
      ['a-photo.html', 'image/png'],
      ['b-page.png', 'application/octet-stream'],
      ['cscan', 'application/pdf'],
      ['d-blank.png', 'application/octet-stream'],
    ])
    // A file that is none of the five is kept, and answered only as a download.
    expect([...new Uint8Array(rows[1]!.file_data)]).toEqual([...HTML])
    const [page] = await answers(rows[1]!.id)
    expect(page!.headers.get('Content-Type')).toBe('application/octet-stream')
    expect(page!.headers.get('Content-Disposition')).toMatch(/^attachment;/)
  })
})
