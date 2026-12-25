/**
 * The Dashboard's filter by a tag: an icon beside the sliders, over which the device's own list lies
 * unseen. It used to be the first thing in Views, before the cards that panel is opened for.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DashboardTagFilter from '../DashboardTagFilter'
import type * as Models from '../../../types/models'

let host: HTMLDivElement | undefined
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  host = undefined
})

const TAGS = [
  { id: 3, name: 'Household' },
  { id: 7, name: 'Trip to Rome' },
] as Models.Tag[]

function mount(tags: Models.Tag[], start: number | null = null) {
  const [chosen, setChosen] = createSignal(start)
  const onSelectTag = vi.fn((id: number | null) => setChosen(id))
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => <DashboardTagFilter tags={tags} selectedTagId={chosen()} onSelectTag={onSelectTag} />,
    host
  )
  const list = () => host!.querySelector<HTMLSelectElement>('[data-test-id="dashboard-tag-filter"]')
  const choose = (value: string) => {
    list()!.value = value
    list()!.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const lit = () => /iconBtnActive/.test(list()!.parentElement!.className)
  return { onSelectTag, list, choose, lit }
}

describe("the Dashboard's filter by a tag", () => {
  it('chooses a tag by its id, is lit while one is chosen, and lets go of it', () => {
    const { onSelectTag, list, choose, lit } = mount(TAGS)
    expect(list()!.getAttribute('aria-label')).toBe('Filter Dashboard by tag')
    expect([...list()!.options].map((option) => option.textContent)).toEqual([
      'All tags',
      'Household',
      'Trip to Rome',
    ])
    expect(lit()).toBe(false)
    choose('7')
    expect(onSelectTag).toHaveBeenLastCalledWith(7)
    expect(lit()).toBe(true)
    expect(list()!.selectedOptions[0]!.textContent).toBe('Trip to Rome')
    choose('')
    expect(onSelectTag).toHaveBeenLastCalledWith(null)
    expect(lit()).toBe(false)
  })

  it('opens on the tag its address names', () => {
    const { list, lit } = mount(TAGS, 3)
    expect(list()!.selectedOptions[0]!.textContent).toBe('Household')
    expect(lit()).toBe(true)
  })

  it('is not there for a profile without tags, unless a tag is still chosen', () => {
    expect(mount([]).list()).toBeNull()
    dispose!()
    host!.remove()
    const { list, choose, onSelectTag } = mount([], 3)
    expect(list()).not.toBeNull()
    choose('')
    expect(onSelectTag).toHaveBeenCalledWith(null)
  })
})
