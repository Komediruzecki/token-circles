/**
 * The window a form on a line stands in: what shuts it, and what doesn't. Invented answers.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createForm } from '../../form'
import { FormDialog, LineForm, LineIcon, TextLine } from '../index'
import { asked, type } from '../testing'

let host: HTMLDivElement
let dispose: () => void
const shut = vi.fn()

beforeEach(() => {
  shut.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  dispose = render(() => {
    const form = createForm({ initial: { name: '' }, send: async () => {}, failure: 'Not saved.' })
    return (
      <FormDialog
        form={form}
        title="Add a bill"
        titleId="example-title"
        testId="example"
        overlayTestId="beside"
        closeLabel="Close"
        onClose={shut}
        submit="Add"
      >
        <LineForm start>
          <TextLine
            form={form}
            name="name"
            label="Name"
            icon={<LineIcon name="name" />}
            value={form.values.name}
            onInput={(name) => form.set('name', name)}
          />
        </LineForm>
      </FormDialog>
    )
  }, host)
  type(asked(host, 'Name'), 'Example rent')
})
afterEach(() => {
  dispose()
  host.remove()
})

const beside = () => host.querySelector<HTMLElement>('[data-test-id="beside"]')!

/** A press goes down on one thing and is let go on another. The browser clicks what both are in. */
function press(from: Element, to: Element): void {
  from.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  to.dispatchEvent(new Event('pointerup', { bubbles: true }))
  const both = from.contains(to) ? from : to
  both.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

describe('the window of a form', () => {
  it('shuts when the ground beside it is pressed', () => {
    press(beside(), beside())
    expect(shut).toHaveBeenCalledTimes(1)
  })

  it('stays when its name is selected and the mouse let go beside it', () => {
    press(asked(host, 'Name'), beside())
    expect(shut).not.toHaveBeenCalled()
    // That press is over: the next one beside it shuts it.
    press(beside(), beside())
    expect(shut).toHaveBeenCalledTimes(1)
  })

  it('stays when a press beside it is let go in it', () => {
    press(beside(), asked(host, 'Name'))
    expect(shut).not.toHaveBeenCalled()
  })

  it('shuts on a click with no press before it, whatever the last press was', () => {
    // Let go outside the browser: there is no click for that one.
    asked(host, 'Name').dispatchEvent(new Event('pointerdown', { bubbles: true }))
    press(beside(), beside())
    expect(shut).toHaveBeenCalledTimes(1)
    press(asked(host, 'Name'), beside())
    beside().click()
    expect(shut).toHaveBeenCalledTimes(2)
  })

  it('stays when it opened under a finger that is let go beside it', () => {
    // A second tap on the button that opened it: the press went down before it was there.
    beside().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    expect(shut).not.toHaveBeenCalled()
    beside().dispatchEvent(new Event('pointerup', { bubbles: true }))
    beside().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    expect(shut).not.toHaveBeenCalled()
    press(beside(), beside())
    expect(shut).toHaveBeenCalledTimes(1)
  })

  it('stays when it is pressed itself', () => {
    press(asked(host, 'Name'), asked(host, 'Name'))
    expect(shut).not.toHaveBeenCalled()
  })
})
