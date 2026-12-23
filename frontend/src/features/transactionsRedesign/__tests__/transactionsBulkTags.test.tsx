/**
 * Bulk tagging from the shipped page's bulk bar (BulkBar): the bar appears once rows are
 * selected, its Tag dialog adds or removes the picked tags across the selection, follows the tag
 * list it is handed, and creates a tag inline (or picks the one that already reads the same).
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BulkBar from '../BulkBar'
import type { ReadState } from '../../../components/Figure'

let host: HTMLDivElement
let dispose: () => void

afterEach(() => {
  dispose?.()
  host?.remove()
})

const TAGS = [
  { id: 1, name: 'Company', color: '#6e9bff' },
  { id: 2, name: 'Travel', color: '#f0a860' },
]

const flush = () => new Promise((r) => setTimeout(r, 0))

function mount() {
  host = document.createElement('div')
  document.body.appendChild(host)
  const [count, setCount] = createSignal(0)
  const [tagList, setTagList] = createSignal(TAGS)
  const [tagsRead, setTagsRead] = createSignal<ReadState>('ready')
  const onRetryTags = vi.fn()
  const onApplyTags = vi.fn()
  const onCreateTag = vi.fn(async (name: string) => ({ id: 99, name, color: '#123456' }))
  dispose = render(
    () => (
      <BulkBar
        selectedCount={count()}
        mobileSelectMode={false}
        categories={[]}
        tags={tagList()}
        categoriesRead="ready"
        tagsRead={tagsRead()}
        onRetryCategories={() => {}}
        onRetryTags={onRetryTags}
        onClearSelection={() => {}}
        onExitMobileSelectMode={() => {}}
        onDeleteSelected={() => {}}
        onReconcileSelected={() => {}}
        onChangeCategory={() => {}}
        onChangeType={() => {}}
        onApplyTags={onApplyTags}
        onCreateTag={onCreateTag}
      />
    ),
    host
  )
  return { setCount, setTagList, setTagsRead, onRetryTags, onApplyTags, onCreateTag }
}

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const buttonById = (id: string) => byTestId(id) as HTMLButtonElement | null
const inputById = (id: string) => byTestId(id) as HTMLInputElement | null
const buttonReading = (text: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === text
  )!
const chips = () =>
  host.querySelectorAll<HTMLButtonElement>('[data-test-id="bulk-tag-chips"] button')

describe('bulk tagging', () => {
  it('appears once a selection exists, having started empty', () => {
    // The bar mounts while nothing is selected (that is how the page renders it) and must still
    // show up when the user selects rows: otherwise every bulk action, Tag included, is
    // unreachable in the real app no matter how well the handler works.
    const { setCount } = mount()
    expect(byTestId('bulk-action-bar')).toBeNull()

    setCount(3)
    expect(byTestId('bulk-action-bar')).not.toBeNull()
    expect(byTestId('bulk-tag-btn')).not.toBeNull()
  })

  it('adds the picked tags across the selection', () => {
    const { setCount, onApplyTags } = mount()
    setCount(2)
    byTestId('bulk-tag-btn')!.click()

    expect(chips()).toHaveLength(2)
    chips()[0]!.click()

    const apply = buttonById('bulk-tag-apply')!
    expect(apply.textContent?.trim()).toBe('Add tags')
    apply.click()
    expect(onApplyTags).toHaveBeenCalledWith([1], 'add')
  })

  it('switches to remove mode', () => {
    const { setCount, onApplyTags } = mount()
    setCount(2)
    byTestId('bulk-tag-btn')!.click()
    buttonReading('Remove').click()
    chips()[1]!.click()
    const apply = buttonById('bulk-tag-apply')!
    expect(apply.textContent?.trim()).toBe('Remove tags')
    apply.click()
    expect(onApplyTags).toHaveBeenCalledWith([2], 'remove')
  })

  it('does not apply when no tag is picked', () => {
    const { setCount, onApplyTags } = mount()
    setCount(2)
    byTestId('bulk-tag-btn')!.click()
    const apply = buttonById('bulk-tag-apply')!
    expect(apply.disabled).toBe(true)
    apply.click()
    expect(onApplyTags).not.toHaveBeenCalled()
  })

  it('does not reopen a dialog that was open when the selection emptied', () => {
    const { setCount } = mount()
    setCount(2)
    byTestId('bulk-tag-btn')!.click()
    expect(byTestId('bulk-tag-modal')).not.toBeNull()

    // Clearing the selection hides the bar and its dialog...
    setCount(0)
    expect(byTestId('bulk-tag-modal')).toBeNull()

    // ...and selecting again must show the bar WITHOUT springing the dialog back open.
    setCount(3)
    expect(byTestId('bulk-action-bar')).not.toBeNull()
    expect(byTestId('bulk-tag-modal')).toBeNull()
  })

  it('picks up a tag created elsewhere without remounting', () => {
    // The reported bug: a tag created on the Tags page did not reach this dialog, which kept
    // saying "No tags yet". The page-level cause was a mount-only fetch (now keyed on
    // tagsVersion); this pins the component half: the chip list must track the prop, not latch
    // whatever it was handed first.
    const { setCount, setTagList } = mount()
    setTagList([])
    setCount(1)
    byTestId('bulk-tag-btn')!.click()
    expect(byTestId('bulk-tag-chips')).toBeNull()
    expect(host.textContent).toContain('No tags yet')

    setTagList([{ id: 5, name: 'Company', color: '#6e9bff' }])
    expect(chips()).toHaveLength(1)
    expect(chips()[0]!.textContent).toContain('Company')
  })

  it('says there are no tags only once a read says so, and a failed read offers Try again', () => {
    const { setCount, setTagList, setTagsRead, onRetryTags } = mount()
    setTagList([])
    setTagsRead('waiting')
    setCount(1)
    byTestId('bulk-tag-btn')!.click()
    const said = () => byTestId('bulk-tag-modal')!.textContent
    expect(said()).toContain('Loading tags...')
    expect(said()).not.toContain('No tags yet')

    setTagsRead('failed')
    expect(byTestId('bulk-tags-failed')!.textContent).toContain("Your tags didn't load.")
    expect(said()).not.toContain('No tags yet')
    buttonById('bulk-tags-retry')!.click()
    expect(onRetryTags).toHaveBeenCalledOnce()

    // The retry takes the button away: a keyboard's focus stays on the list, not on the page.
    buttonById('bulk-tags-retry')!.focus()
    setTagsRead('waiting')
    expect(document.activeElement).not.toBe(document.body)
    expect(byTestId('bulk-tag-modal')!.contains(document.activeElement)).toBe(true)

    setTagsRead('ready')
    expect(said()).toContain('No tags yet')
  })

  it('creates a tag inline and pre-selects it', async () => {
    const { setCount, onCreateTag, onApplyTags } = mount()
    setCount(1)
    byTestId('bulk-tag-btn')!.click()
    const input = inputById('bulk-tag-new-input')!
    input.value = 'Freelance'
    // Solid delegates input/click at the document root, so the event has to bubble to be seen.
    input.dispatchEvent(new Event('input', { bubbles: true }))
    buttonReading('Create').click()
    await flush()
    expect(onCreateTag).toHaveBeenCalledWith('Freelance')
    // The new tag is selected straight away, so Add tags applies it without a second click.
    byTestId('bulk-tag-apply')!.click()
    expect(onApplyTags).toHaveBeenCalledWith([99], 'add')
  })

  it('picks the existing tag when the typed name matches one in any case', async () => {
    // Creating "company" beside "Company" made a second tag that reads the same; creating
    // "Company" again was refused by the Worker and reported as a failure.
    const { setCount, onCreateTag, onApplyTags } = mount()
    setCount(1)
    byTestId('bulk-tag-btn')!.click()
    const input = inputById('bulk-tag-new-input')!
    input.value = ' company '
    input.dispatchEvent(new Event('input', { bubbles: true }))
    buttonReading('Create').click()
    await flush()

    expect(onCreateTag).not.toHaveBeenCalled()
    expect(input.value).toBe('')
    byTestId('bulk-tag-apply')!.click()
    expect(onApplyTags).toHaveBeenCalledWith([1], 'add')
  })
})
