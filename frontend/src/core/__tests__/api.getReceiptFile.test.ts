/**
 * api.getReceiptFile hands the receipt viewer a Blob of one of the five receipt types or of
 * application/octet-stream, typed by the app itself: an answer naming a page type (an older Worker,
 * a restored file from before the fix) never makes a Blob the viewer would open as a page.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../api'
import { apiFetch } from '../apiFetch'

vi.mock('../apiFetch', () => ({ apiFetch: vi.fn() }))
const apiFetchMock = vi.mocked(apiFetch)

afterEach(() => {
  apiFetchMock.mockReset()
})

function answer(type: string | null, body = 'bytes'): void {
  apiFetchMock.mockResolvedValue(
    new Response(body, { status: 200, headers: type === null ? {} : { 'content-type': type } })
  )
}

describe('api.getReceiptFile', () => {
  it('types the Blob as one of the five when the answer names one', async () => {
    for (const type of ['image/png', 'IMAGE/JPEG', 'application/pdf; x=1']) {
      answer(type)
      expect((await api.getReceiptFile(1)).type, type).toBe(
        type.split(';')[0]!.trim().toLowerCase()
      )
    }
  })

  it('types the Blob as a download for any other answer, the bytes kept', async () => {
    for (const type of ['text/html', 'text/html; charset=utf-8', 'image/svg+xml', null]) {
      answer(type, '<script>parent.marker = 1</script>')
      const blob = await api.getReceiptFile(1)
      expect(blob.type, String(type)).toBe('application/octet-stream')
      expect(await blob.text()).toBe('<script>parent.marker = 1</script>')
    }
  })
})
