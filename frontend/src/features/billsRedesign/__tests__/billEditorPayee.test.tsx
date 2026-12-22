/**
 * The payee words a bill learned, in its editor. A link from the subscription scan, or the first
 * charge linked to a bill, teaches it a payee's words, and from then on only charges with those
 * words pay it. A wrong one (review finding 1: "Netflix" taught 'example cloud') had nothing to
 * undo it once the scan's toast was gone. The editor says what the bill goes by and forgets it.
 */
import { Suspense } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBillForm } from '../../billForm'
import { createCategoryForm } from '../../categoryForm'
import BillEditorDialog from '../BillEditorDialog'

const apiMocks = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn() }))

vi.mock('../../../core/api', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  return { ...real, apiGet: apiMocks.apiGet, apiPost: apiMocks.apiPost, apiPut: apiMocks.apiPut }
})

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  apiMocks.apiGet.mockReset()
  apiMocks.apiPost.mockReset()
  apiMocks.apiPut.mockReset()
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

function mountEditor() {
  const form = createBillForm({ onSaved: () => {} })
  form.open({
    id: 7,
    name: 'Rent',
    amount: 950,
    due_date: '2026-12-01',
    frequency: 'monthly',
    type: 'bill',
    autopay: false,
  })
  dispose = render(
    () => (
      <Suspense fallback={<p data-test-id="page-loader">Loading...</p>}>
        <p data-test-id="page-behind">Recurring</p>
        <BillEditorDialog
          open
          form={form}
          editing
          billId={7}
          profileId={1}
          categories={[]}
          onClose={() => {}}
          categoryForm={createCategoryForm({ color: '#2266aa', onSaved: () => {} })}
          categoryOpen={false}
          onAddCategory={() => {}}
          onCloseCategory={() => {}}
        />
      </Suspense>
    ),
    host
  )
}

const payee = () => host.querySelector('[data-test-id="bill-editor-payee"]')

describe('the payee words a bill goes by', () => {
  it('are shown, and Forget takes them off the bill in its own profile', async () => {
    let pattern: string | null = 'bramble lettings'
    apiMocks.apiGet.mockImplementation(async () => ({
      id: 7,
      name: 'Rent',
      payee_pattern: pattern,
    }))
    // Review S3: Forget payee takes back the payments only those words made, on the runtime.
    apiMocks.apiPost.mockImplementation(async () => {
      pattern = null
      return { ok: true, dropped: 0 }
    })
    mountEditor()
    await vi.waitFor(() => {
      expect(payee()?.textContent).toContain('Charges that say "bramble lettings" pay this bill')
    })

    payee()!.querySelector<HTMLButtonElement>('button')!.click()
    await vi.waitFor(() => {
      expect(payee()).toBeNull()
    })
    expect(apiMocks.apiPost).toHaveBeenCalledWith('/api/bills/7/forget-payee', {}, { profileId: 1 })
    expect(apiMocks.apiPut).not.toHaveBeenCalled()
  })

  it('are not mentioned for a bill that has none', async () => {
    apiMocks.apiGet.mockResolvedValue({ id: 7, name: 'Rent', payee_pattern: null })
    mountEditor()
    await vi.waitFor(() => {
      expect(apiMocks.apiGet).toHaveBeenCalled()
    })
    expect(payee()).toBeNull()
  })
})

describe('the editor, while the saved bill is read', () => {
  it('opens over its page, which stays on screen behind it', () => {
    apiMocks.apiGet.mockReturnValue(new Promise(() => {}))
    mountEditor()
    expect(host.querySelector('[data-test-id="page-loader"]')).toBeNull()
    expect(host.querySelector('[data-test-id="page-behind"]')).not.toBeNull()
    expect(host.querySelector<HTMLInputElement>('input[value="Rent"], input')).not.toBeNull()
  })
})
