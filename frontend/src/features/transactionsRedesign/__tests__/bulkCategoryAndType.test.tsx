/**
 * The bulk bar's Category and Type dialogs. Category opened on "No category", so Apply with
 * nothing picked took the category off every selected row, and that was all it could do when the
 * categories had not loaded. Both open with nothing picked now, and Apply waits for a pick.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BulkBar from '../BulkBar'
import type { ReadState } from '../../../components/Figure'

const CATEGORIES = [
  { id: 4, name: 'Groceries' },
  { id: 9, name: 'Parking' },
]

let host: HTMLDivElement
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

function mount(read: ReadState = 'ready') {
  host = document.createElement('div')
  document.body.appendChild(host)
  const [categories, setCategories] = createSignal(read === 'ready' ? CATEGORIES : [])
  const [categoriesRead, setCategoriesRead] = createSignal(read)
  const calls = {
    onChangeCategory: vi.fn(),
    onChangeType: vi.fn(),
    onRetryCategories: vi.fn(),
  }
  dispose = render(
    () => (
      <BulkBar
        selectedCount={3}
        mobileSelectMode={false}
        categories={categories()}
        tags={[]}
        categoriesRead={categoriesRead()}
        tagsRead="ready"
        onRetryCategories={calls.onRetryCategories}
        onRetryTags={() => {}}
        onClearSelection={() => {}}
        onExitMobileSelectMode={() => {}}
        onDeleteSelected={() => {}}
        onReconcileSelected={() => {}}
        onChangeCategory={calls.onChangeCategory}
        onChangeType={calls.onChangeType}
        onApplyTags={() => {}}
        onCreateTag={() => Promise.resolve(null)}
      />
    ),
    host
  )
  return { ...calls, setCategories, setCategoriesRead }
}

const byTestId = (id: string) => host.querySelector<HTMLButtonElement>(`[data-test-id="${id}"]`)
const select = () => host.querySelector<HTMLSelectElement>('select')

function pick(value: string) {
  select()!.value = value
  select()!.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('Change category', () => {
  it('opens with nothing picked, and Apply waits for a pick', () => {
    const { onChangeCategory } = mount()
    byTestId('bulk-category-btn')!.click()
    expect(select()!.selectedOptions[0]!.textContent).toBe('Select category...')
    expect(byTestId('bulk-category-apply')!.disabled).toBe(true)

    pick('9')
    byTestId('bulk-category-apply')!.click()
    expect(onChangeCategory).toHaveBeenCalledWith(9)
    expect(onChangeCategory).toHaveBeenCalledTimes(1)
  })

  it('takes the category off only when "No category" is picked', () => {
    const { onChangeCategory } = mount()
    byTestId('bulk-category-btn')!.click()
    pick('none')
    byTestId('bulk-category-apply')!.click()
    expect(onChangeCategory).toHaveBeenCalledWith(null)
  })

  it('does not open on the last pick, which was for other rows', () => {
    mount()
    byTestId('bulk-category-btn')!.click()
    pick('9')
    byTestId('bulk-category-apply')!.click()
    byTestId('bulk-category-btn')!.click()
    expect(select()!.value).toBe('')
    expect(byTestId('bulk-category-apply')!.disabled).toBe(true)
  })

  it("says the categories didn't load, and offers them once they have", () => {
    const { onRetryCategories, setCategories, setCategoriesRead } = mount('failed')
    byTestId('bulk-category-btn')!.click()
    expect(byTestId('bulk-categories-failed')!.textContent).toContain(
      "Your categories didn't load."
    )
    expect(select()).toBeNull()
    expect(byTestId('bulk-category-apply')!.disabled).toBe(true)

    byTestId('bulk-categories-retry')!.click()
    expect(onRetryCategories).toHaveBeenCalledTimes(1)
    setCategoriesRead('ready')
    setCategories(CATEGORIES)
    expect(select()!.options).toHaveLength(4)
  })
})

describe('Change type', () => {
  it('opens with nothing picked each time, and Apply waits for a pick', () => {
    const { onChangeType } = mount()
    byTestId('bulk-more')!.click()
    document.querySelector<HTMLElement>('[data-test-id="bulk-type-btn"]')!.click()
    expect(byTestId('bulk-type-apply')!.disabled).toBe(true)
    pick('income')
    byTestId('bulk-type-apply')!.click()
    expect(onChangeType).toHaveBeenCalledWith('income')

    byTestId('bulk-more')!.click()
    document.querySelector<HTMLElement>('[data-test-id="bulk-type-btn"]')!.click()
    expect(select()!.value).toBe('')
    expect(byTestId('bulk-type-apply')!.disabled).toBe(true)
  })
})
