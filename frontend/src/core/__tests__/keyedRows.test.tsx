/** Rows that stay while their list is read again, and the focus with them. */
import { createSignal, For } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { keyedRows } from '../keyedRows'

interface Item {
  id: number
  name: string
}
const A = { id: 1, name: 'Apples' }
const B = { id: 2, name: 'Bread' }

let host: HTMLDivElement
let dispose: () => void
let read: (list: Item[]) => void
const buttons = () => [...host.querySelectorAll('button')]
const settle = () => Promise.resolve()

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  dispose = render(() => {
    const [list, setList] = createSignal<Item[]>([A, B])
    read = setList
    const rows = keyedRows(list, (item) => String(item.id))
    return (
      <For each={rows.keys()}>
        {(key) => {
          const item = rows.row(key)
          return <button>{item().name}</button>
        }}
      </For>
    )
  }, host)
})
afterEach(() => {
  dispose()
  host.remove()
})

describe('rows by their key', () => {
  it('stay, and say what the list says now', () => {
    const before = buttons()
    read([{ ...A, name: 'Apples and pears' }, { ...B }])
    expect(buttons()).toEqual(before)
    expect(buttons().map((button) => button.textContent)).toEqual(['Apples and pears', 'Bread'])
  })

  it.each([1, 0])('keep the focus when they change places: %i', async (at) => {
    const held = buttons()[at]!
    held.focus()
    read([{ ...B }, { ...A }])
    await settle()
    expect(buttons().map((button) => button.textContent)).toEqual(['Bread', 'Apples'])
    expect(document.activeElement).toBe(held)
  })

  it('leave it where one went since, and take none that was elsewhere', async () => {
    const field = host.appendChild(document.createElement('input'))
    buttons()[1]!.focus()
    read([{ ...B }, { ...A }])
    field.focus()
    await settle()
    expect(document.activeElement).toBe(field)
    field.blur()
    read([{ ...A }, { ...B }])
    await settle()
    expect(document.activeElement).toBe(document.body)
  })

  it('let it go with a row that has gone', async () => {
    buttons()[0]!.focus()
    read([{ ...B }])
    await settle()
    expect(document.activeElement).toBe(document.body)
  })
})
