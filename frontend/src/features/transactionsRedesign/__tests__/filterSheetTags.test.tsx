/**
 * The phone's filter sheet and its tags: "No tags created yet." only once a read says so.
 * It stood there while the tags were still out, and for good after a read that failed.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TransactionFilterSheet from '../TransactionFilterSheet'
import type { ReadState } from '../../../components/Figure'
import type { Tag } from '../../../types/models'

let host: HTMLDivElement
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
})

function mount(read: ReadState) {
  host = document.createElement('div')
  document.body.appendChild(host)
  const [tags, setTags] = createSignal<Tag[]>([])
  const [tagsRead, setTagsRead] = createSignal<ReadState>(read)
  const onRetryTags = vi.fn(() => setTagsRead('waiting'))
  dispose = render(
    () => (
      <TransactionFilterSheet
        categories={[]}
        accounts={[]}
        tags={tags()}
        categoriesRead={read}
        accountsRead={read}
        tagsRead={tagsRead()}
        onRetryCategories={() => {}}
        onRetryAccounts={() => {}}
        onRetryTags={onRetryTags}
        selectedCategories={[]}
        selectedAccountIds={[]}
        selectedTags={[]}
        showReconciled={false}
        matchCount={0}
        onCategoriesChange={() => {}}
        onAccountsChange={() => {}}
        onTagsChange={() => {}}
        onToggleReconciled={() => {}}
        onResetFilters={() => {}}
        onClose={() => {}}
      />
    ),
    host
  )
  return { setTags, setTagsRead, onRetryTags }
}

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const group = () => byTestId('filter-sheet-tag')!

describe('the sheet', () => {
  it('filters and nothing else: the tools are in the menu of the page', () => {
    mount('ready')
    const sheet = byTestId('tx-filter-sheet')!
    expect(sheet.querySelector('h2')!.textContent?.trim()).toBe('Filters')
    // The cross, "All" of each list there is, the switch and the foot's two.
    expect(
      [...sheet.querySelectorAll('button, input')].map(
        (b) => b.getAttribute('aria-label') ?? b.textContent?.trim()
      )
    ).toEqual([
      'Close filters',
      'All categories',
      'All accounts',
      'Show reconciled transactions',
      'Reset filters',
      'Show 0 entries',
    ])
  })
})

describe('the tags in the filter sheet', () => {
  it('are loading until a read answers, and then there are none or the tags', () => {
    const { setTags, setTagsRead } = mount('waiting')
    expect(group().textContent).toContain('Loading tags...')
    expect(group().textContent).not.toContain('No tags created yet.')

    setTagsRead('ready')
    expect(group().textContent).toContain('No tags created yet.')

    setTags([{ id: 4, name: 'Holiday', color: '#6e9bff', profile_id: 1 } as Tag])
    expect(byTestId('filter-sheet-tag-4')!.textContent).toContain('Holiday')
    expect(group().textContent).not.toContain('No tags created yet.')
  })

  it("say so when they didn't load, with Try again, and focus stays with them", () => {
    const { onRetryTags } = mount('failed')
    expect(byTestId('filter-sheet-tags-failed')!.textContent).toContain("Your tags didn't load.")
    expect(group().textContent).not.toContain('No tags created yet.')

    const retry = byTestId('filter-sheet-tags-retry')!
    retry.focus()
    retry.click()
    expect(onRetryTags).toHaveBeenCalledOnce()
    expect(group().textContent).toContain('Loading tags...')
    expect(document.activeElement).toBe(group())
  })
})
