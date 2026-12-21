/**
 * shared/receiptFiles.ts: what a receipt file may be, and the headers its file answers carry, in
 * both runtimes. The Worker's routes and restore run it too (worker/test/receipt-files.test.ts).
 */
import { describe, expect, it } from 'vitest'
import {
  allowedReceiptType,
  receiptContentDisposition,
  receiptFileHeaders,
  receiptPreview,
  receiptTypeOfBytes,
  safeReceiptName,
} from '../../../../shared/receiptFiles'

const bytes = (...values: Array<number | string>) =>
  Uint8Array.from(
    values.flatMap((value) =>
      typeof value === 'number' ? [value] : Array.from(value, (char) => char.charCodeAt(0))
    )
  )

describe('allowedReceiptType', () => {
  it('takes the five receipt types, whatever their case and parameters', () => {
    expect(allowedReceiptType('image/jpeg')).toBe('image/jpeg')
    expect(allowedReceiptType('IMAGE/PNG')).toBe('image/png')
    expect(allowedReceiptType('application/pdf; name=x')).toBe('application/pdf')
    expect(allowedReceiptType(' image/webp ')).toBe('image/webp')
  })

  it('refuses every other type', () => {
    for (const type of [
      'text/html',
      'image/svg+xml',
      'application/xhtml+xml',
      'text/xml',
      'application/octet-stream',
      'image/png+html',
      '',
      null,
      42,
    ]) {
      expect(allowedReceiptType(type), String(type)).toBeNull()
    }
  })
})

describe('receiptTypeOfBytes', () => {
  it('reads each of the five from its first bytes', () => {
    expect(receiptTypeOfBytes(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg')
    expect(receiptTypeOfBytes(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe('image/png')
    expect(receiptTypeOfBytes(bytes('GIF89a', 1))).toBe('image/gif')
    expect(receiptTypeOfBytes(bytes('GIF87a', 1))).toBe('image/gif')
    expect(receiptTypeOfBytes(bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8 '))).toBe('image/webp')
    expect(receiptTypeOfBytes(bytes('%PDF-1.7\n'))).toBe('application/pdf')
    // A PDF reader finds the header within the first 1024 bytes.
    expect(receiptTypeOfBytes(bytes(' '.repeat(1000), '%PDF-1.4'))).toBe('application/pdf')
  })

  it('reads none from a page, a drawing or a short file', () => {
    expect(receiptTypeOfBytes(bytes('<!doctype html><script>x()</script>'))).toBeNull()
    expect(receiptTypeOfBytes(bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(receiptTypeOfBytes(bytes(0xff, 0xd8))).toBeNull()
    expect(receiptTypeOfBytes(bytes('RIFF', 0, 0, 0, 0, 'WAVE'))).toBeNull()
    expect(receiptTypeOfBytes(bytes(' '.repeat(1024), '%PDF-1.4'))).toBeNull()
    expect(receiptTypeOfBytes(new Uint8Array(0))).toBeNull()
  })
})

describe('safeReceiptName', () => {
  it('keeps the last path segment, without control or text-reversing characters or quotes', () => {
    expect(safeReceiptName('../../etc/receipt.pdf')).toBe('receipt.pdf')
    expect(safeReceiptName('C:\\scans\\till.png')).toBe('till.png')
    expect(safeReceiptName('a"b\r\nc\u0000d.pdf')).toBe('abcd.pdf')
    expect(safeReceiptName('receipt\u202Efdp.exe')).toBe('receiptfdp.exe')
    expect(safeReceiptName('\u2066x\u2069\u2028.png')).toBe('x.png')
    expect(safeReceiptName('...hidden.png')).toBe('hidden.png')
    expect(safeReceiptName('račun €.pdf')).toBe('račun €.pdf')
  })

  it('falls back when nothing is left, and caps the length', () => {
    expect(safeReceiptName('\r\n')).toBe('receipt')
    expect(safeReceiptName('../')).toBe('receipt')
    expect(safeReceiptName(undefined)).toBe('receipt')
    expect(safeReceiptName(7, 'scan')).toBe('scan')
    expect(Array.from(safeReceiptName('é'.repeat(300)))).toHaveLength(120)
  })
})

describe('receiptContentDisposition', () => {
  it('names the file twice: an ASCII stand-in, and the name itself as UTF-8', () => {
    expect(receiptContentDisposition('inline', 'račun 1.pdf')).toBe(
      `inline; filename="ra_un 1.pdf"; filename*=UTF-8''ra%C4%8Dun%201.pdf`
    )
    expect(receiptContentDisposition('attachment', `it's (copy) 100%*.png`)).toBe(
      `attachment; filename="it's (copy) 100_*.png"; filename*=UTF-8''it%27s%20%28copy%29%20100%25%2A.png`
    )
  })

  it('cannot be broken by the name', () => {
    const header = receiptContentDisposition('attachment', 'x"; filename="evil.html\r\nX: 1')
    expect(header).not.toMatch(/[\r\n]/)
    expect(header.match(/"/g)).toHaveLength(2)
    expect(header).toBe(
      `attachment; filename="x; filename=evil.htmlX: 1"; filename*=UTF-8''x%3B%20filename%3Devil.htmlX%3A%201`
    )
  })
})

describe('receiptFileHeaders', () => {
  it('answers the five as themselves, inline, and anything else as a download', () => {
    expect(receiptFileHeaders('image/png', 'a.png')).toEqual({
      'Content-Type': 'image/png',
      'Content-Disposition': `inline; filename="a.png"; filename*=UTF-8''a.png`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': 'sandbox',
    })
    expect(receiptFileHeaders('text/html', 'a.html')).toEqual({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="a.html"; filename*=UTF-8''a.html`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': 'sandbox',
    })
  })
})

describe('receiptPreview', () => {
  it('shows a photo, a PDF, and offers anything else as a download', () => {
    expect(receiptPreview('image/gif')).toBe('image')
    expect(receiptPreview('application/pdf')).toBe('pdf')
    expect(receiptPreview('image/svg+xml')).toBe('download')
    expect(receiptPreview('text/html')).toBe('download')
    expect(receiptPreview('')).toBe('download')
    expect(receiptPreview(undefined)).toBe('download')
  })
})
