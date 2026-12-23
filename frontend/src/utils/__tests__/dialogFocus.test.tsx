/**
 * dialogFocus: whatever opens over or into the page after it loaded takes focus when it opens and
 * gives it back when it shuts.
 *
 * `autofocus` cannot do the first: the browser applies it only while a page loads, never to a
 * node put on the page later. Opened on 19 Nov, Add bill and New Goal left focus on their buttons,
 * behind the dialog, and the loan form did the same until it focused its name itself.
 */
import { createRoot, createSignal, onCleanup, onMount, Show } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { dialogFocus, dialogFocusWhile, dialogOpen, firstField } from '../dialogFocus'
import type { JSX } from 'solid-js'

let host: HTMLDivElement | undefined
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  host = undefined
})

const settle = () => new Promise((r) => setTimeout(r, 0))

function mount(ui: () => JSX.Element) {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(ui, host)
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)!

describe('dialogFocus, as the ref of a dialog put on the page when it opens', () => {
  it('focuses the first field when it opens, and gives focus back to the opener when it shuts', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <>
        <button data-test-id="opener" onClick={() => setOpen(true)}>
          Add bill
        </button>
        <Show when={open()}>
          <div role="dialog" data-test-id="dialog" ref={dialogFocus}>
            <h3>Add bill</h3>
            <input data-test-id="name" />
            <input data-test-id="amount" />
            <button data-test-id="cancel" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </Show>
      </>
    ))
    byTestId('opener').focus()
    byTestId('opener').click()
    await settle()
    expect(document.activeElement).toBe(byTestId('name'))

    byTestId('cancel').focus()
    byTestId('cancel').click()
    await settle()
    expect(document.activeElement).toBe(byTestId('opener'))
  })

  it('gives focus back the same way when the dialog is shown with cond() && (...)', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <>
        <button data-test-id="opener">Add</button>
        {open() && (
          <div role="dialog" ref={dialogFocus}>
            <input data-test-id="name" />
          </div>
        )}
      </>
    ))
    byTestId('opener').focus()
    setOpen(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('name'))
    setOpen(false)
    await settle()
    expect(document.activeElement).toBe(byTestId('opener'))
  })

  it('passes over a hidden input, a disabled field and one that is not drawn', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <Show when={open()}>
        <div role="dialog" ref={dialogFocus}>
          <input type="hidden" value="1" />
          <input data-test-id="disabled" disabled />
          <div style={{ display: 'none' }}>
            <input data-test-id="not-drawn" />
          </div>
          <select data-test-id="type">
            <option>Expense</option>
          </select>
        </div>
      </Show>
    ))
    setOpen(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('type'))
  })

  it('focuses the dialog itself when it has no field, and still gives focus back', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <>
        <button data-test-id="opener">Delete</button>
        <Show when={open()}>
          <div
            role="alertdialog"
            aria-label="Delete this loan?"
            data-test-id="dialog"
            ref={dialogFocus}
          >
            <p>This loan and its extra payments go.</p>
            <button data-test-id="cancel" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </Show>
      </>
    ))
    byTestId('opener').focus()
    setOpen(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('dialog'))
    expect(byTestId('dialog').getAttribute('tabindex')).toBe('-1')
    setOpen(false)
    await settle()
    expect(document.activeElement).toBe(byTestId('opener'))
  })

  it('leaves focus where something inside the dialog already put it', async () => {
    // As Tags.tsx does: a field that focuses itself as it mounts, before the dialog's turn comes.
    function SelfFocusing() {
      let field: HTMLInputElement | undefined
      onMount(() => field?.focus())
      return <input data-test-id="tag" ref={field} />
    }
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <Show when={open()}>
        <div role="dialog" ref={dialogFocus}>
          <input data-test-id="name" />
          <SelfFocusing />
        </div>
      </Show>
    ))
    setOpen(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('tag'))
  })

  it('focuses what `first` names instead of the first field', async () => {
    const [open, setOpen] = createSignal(false)
    let rate: HTMLInputElement | undefined
    mount(() => (
      <Show when={open()}>
        <div
          role="dialog"
          ref={(el) => {
            dialogFocus(el, { first: () => rate })
          }}
        >
          <input data-test-id="name" />
          <input data-test-id="rate" ref={rate} />
        </div>
      </Show>
    ))
    setOpen(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('rate'))
  })

  it('gives focus to `returnTo` when the opener left the page as the dialog opened', async () => {
    // Goals' Add Funds button is taken off the page while its form is open, and a new one is
    // made when the form shuts.
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <>
        <Show when={!open()}>
          <button data-test-id="add-funds" onClick={() => setOpen(true)}>
            Add Funds
          </button>
        </Show>
        <Show when={open()}>
          <form
            ref={(el) => {
              dialogFocus(el, { returnTo: () => byTestId('add-funds') })
            }}
          >
            <input data-test-id="amount" />
          </form>
        </Show>
      </>
    ))
    byTestId('add-funds').focus()
    byTestId('add-funds').click()
    await settle()
    expect(document.activeElement).toBe(byTestId('amount'))
    setOpen(false)
    await settle()
    expect(document.activeElement).toBe(byTestId('add-funds'))
  })

  it('leaves focus alone when it moved out of the dialog before the dialog shut', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <>
        <button data-test-id="opener">Add</button>
        <button data-test-id="elsewhere">Elsewhere</button>
        <Show when={open()}>
          <div role="dialog" ref={dialogFocus}>
            <input data-test-id="name" />
          </div>
        </Show>
      </>
    ))
    byTestId('opener').focus()
    setOpen(true)
    await settle()
    byTestId('elsewhere').focus()
    setOpen(false)
    await settle()
    expect(document.activeElement).toBe(byTestId('elsewhere'))
  })

  it('focuses the dialog container instead of auto-focusing a text field on touch-primary devices', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })

    const [open, setOpen] = createSignal(false)
    mount(() => (
      <>
        <button data-test-id="opener" onClick={() => setOpen(true)}>
          Edit account
        </button>
        <Show when={open()}>
          <div role="dialog" data-test-id="dialog" ref={dialogFocus}>
            <input data-test-id="name" />
            <button data-test-id="cancel" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </Show>
      </>
    ))
    byTestId('opener').focus()
    byTestId('opener').click()
    await settle()
    expect(document.activeElement).toBe(byTestId('dialog'))
    expect(byTestId('dialog').getAttribute('tabindex')).toBe('-1')
    setOpen(false)
    await settle()
    expect(document.activeElement).toBe(byTestId('opener'))
  })

  it('skips an explicit editable `first` target on touch-primary devices unless inPlace is set', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })

    const [open, setOpen] = createSignal(false)
    let rateInput: HTMLInputElement | undefined
    mount(() => (
      <>
        <button data-test-id="opener" onClick={() => setOpen(true)}>
          Add loan
        </button>
        <Show when={open()}>
          <div
            role="dialog"
            data-test-id="dialog"
            ref={(el) => {
              dialogFocus(el, { first: () => rateInput })
            }}
          >
            <input data-test-id="name" />
            <input data-test-id="rate" ref={rateInput} />
          </div>
        </Show>
      </>
    ))
    byTestId('opener').focus()
    byTestId('opener').click()
    await settle()
    expect(document.activeElement).toBe(byTestId('dialog'))
    expect(document.activeElement).not.toBe(byTestId('rate'))
    setOpen(false)
    await settle()
    expect(document.activeElement).toBe(byTestId('opener'))
  })
})

describe('a dialog with a part still loading, put on the page once that is in', () => {
  /** Made with its owner, as Solid makes a dialog whose lazy part holds the whole of it back. */
  function made() {
    const dialog = document.createElement('div')
    dialog.append(document.createElement('input'))
    let shut = () => {}
    createRoot((dispose) => {
      shut = dispose
      dialogFocus(dialog)
    })
    return { dialog, field: dialog.firstElementChild, shut }
  }
  const frames = (n: number) => new Promise((r) => setTimeout(r, n * 20))

  it('takes focus as it comes in, from wherever focus is by then', async () => {
    mount(() => (
      <>
        <button data-test-id="opener">Add</button>
        <button data-test-id="elsewhere">Menu</button>
      </>
    ))
    byTestId('opener').focus()
    const { dialog, field, shut } = made()
    await settle()
    expect(document.activeElement).toBe(byTestId('opener'))
    byTestId('elsewhere').focus()
    await frames(15)
    host!.append(dialog)
    await frames(3)
    expect(document.activeElement).toBe(field)
    shut()
  })

  it('takes none when it was shut before it came in', async () => {
    mount(() => <button data-test-id="opener">Add</button>)
    byTestId('opener').focus()
    const { dialog, shut } = made()
    await settle()
    shut()
    host!.append(dialog)
    await frames(3)
    expect(document.activeElement).toBe(byTestId('opener'))
  })
})

describe('dialogFocusWhile, for a dialog that stays on the page and is shown by a class', () => {
  it('focuses the first field each time it opens and gives focus back each time it shuts', async () => {
    const [open, setOpen] = createSignal(false)
    let form: HTMLDivElement | undefined

    function Page() {
      dialogFocusWhile(open, () => form)
      return (
        <>
          <button data-test-id="opener">Add transaction</button>
          <div
            role="dialog"
            ref={form}
            style={{ display: open() ? 'flex' : 'none' }}
            data-test-id="form"
          >
            <select data-test-id="type">
              <option>Expense</option>
            </select>
          </div>
        </>
      )
    }
    mount(() => <Page />)
    for (let round = 0; round < 2; round++) {
      byTestId('opener').focus()
      setOpen(true)
      await settle()
      expect(document.activeElement).toBe(byTestId('type'))
      setOpen(false)
      await settle()
      expect(document.activeElement).toBe(byTestId('opener'))
    }
  })

  it('does not focus into a form that shut again before focus could move', async () => {
    const [open, setOpen] = createSignal(false)
    let form: HTMLDivElement | undefined

    function Page() {
      dialogFocusWhile(open, () => form)
      return (
        <div role="dialog" ref={form}>
          <input data-test-id="name" />
        </div>
      )
    }
    mount(() => <Page />)
    setOpen(true)
    setOpen(false)
    await settle()
    expect(document.activeElement).not.toBe(byTestId('name'))
  })
})

describe('a dialog that fades in from visibility: hidden', () => {
  /** A field a browser will not focus yet: `focus()` does nothing for the first `refusals` calls. */
  function refusing(el: HTMLElement, refusals: number) {
    const focus = el.focus.bind(el)
    const calls = { count: 0 }
    el.focus = (options?: FocusOptions) => {
      calls.count += 1
      if (calls.count > refusals) focus(options)
    }
    return calls
  }
  const frames = async (n: number) => {
    for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 40))
  }

  function Page(props: { open: () => boolean }) {
    let panel: HTMLDivElement | undefined
    dialogFocusWhile(props.open, () => panel)
    return (
      <>
        <button data-test-id="opener">Auto</button>
        <button data-test-id="elsewhere">Filter</button>
        <div role="dialog" ref={panel}>
          <select data-test-id="choice">
            <option>Food</option>
          </select>
        </div>
      </>
    )
  }

  it('takes focus on a later frame, once it is drawn', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => <Page open={open} />)
    refusing(byTestId('choice'), 2)
    byTestId('opener').focus()
    setOpen(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('opener'))

    await frames(4)
    expect(document.activeElement).toBe(byTestId('choice'))
  })

  it('leaves focus where someone moved it while the dialog was coming in', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => <Page open={open} />)
    refusing(byTestId('choice'), 1)
    byTestId('opener').focus()
    setOpen(true)
    await settle()
    byTestId('elsewhere').focus()

    await frames(3)
    expect(document.activeElement).toBe(byTestId('elsewhere'))
  })

  it('stops trying after ten frames', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => <Page open={open} />)
    const calls = refusing(byTestId('choice'), Infinity)
    byTestId('opener').focus()
    setOpen(true)

    await frames(16)
    expect(calls.count).toBe(11)
  })
})

describe('firstField', () => {
  it('finds no field in a dialog of buttons', () => {
    const div = document.createElement('div')
    div.innerHTML = '<button>Cancel</button><button>Delete</button>'
    expect(firstField(div)).toBeNull()
  })
})

/**
 * Escape shuts a dialog the way its own Cancel or Close does (`onEscape`), so a question about
 * unsaved work still comes first. Only the dialog on top hears it: Escape in Add Category, opened
 * over Add bill, shuts Add Category and leaves Add bill as it was.
 */
describe('Escape, through onEscape', () => {
  /** Escape pressed where focus is, as a browser sends it. */
  const escape = (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
      ...init,
    })
    ;(document.activeElement ?? document.body).dispatchEvent(event)
    return event
  }

  /** jsdom lays nothing out; in a browser a modal on screen has a box. */
  const onScreen = (el: HTMLElement) => {
    el.getClientRects = () => [{}] as unknown as DOMRectList
  }

  function Dialog(props: {
    open: () => boolean
    onEscape?: () => void
    name: string
    children?: JSX.Element
  }) {
    return (
      <Show when={props.open()}>
        <div
          role="dialog"
          data-test-id={props.name}
          ref={(el) => {
            dialogFocus(el, { onEscape: props.onEscape })
          }}
        >
          <input data-test-id={`${props.name}-field`} />
          {props.children}
        </div>
      </Show>
    )
  }

  it('runs what the dialog says Escape does, and focus goes back to the opener', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <>
        <button data-test-id="opener">Add bill</button>
        <Dialog open={open} name="bill" onEscape={() => setOpen(false)} />
      </>
    ))
    byTestId('opener').focus()
    setOpen(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('bill-field'))

    const event = escape()
    expect(open()).toBe(false)
    // Spent, so a page that also shuts something on Escape leaves its own open.
    expect(event.defaultPrevented).toBe(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('opener'))
  })

  it('does the same for a dialog that stays on the page while shut', async () => {
    const [open, setOpen] = createSignal(false)
    let panel: HTMLDivElement | undefined

    function Page() {
      dialogFocusWhile(open, () => panel, { onEscape: () => setOpen(false) })
      return (
        <>
          <button data-test-id="opener">Scan</button>
          <div role="dialog" ref={panel} style={{ display: open() ? 'block' : 'none' }}>
            <input data-test-id="field" />
          </div>
        </>
      )
    }
    mount(() => <Page />)
    byTestId('opener').focus()
    setOpen(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('field'))

    escape()
    expect(open()).toBe(false)
    await settle()
    expect(document.activeElement).toBe(byTestId('opener'))
  })

  it('shuts only the dialog on top: Add Category first, then Add bill', async () => {
    const [bill, setBill] = createSignal(false)
    const [category, setCategory] = createSignal(false)
    mount(() => (
      <>
        <button data-test-id="add-bill">Add bill</button>
        <Dialog open={bill} name="bill" onEscape={() => setBill(false)}>
          <button data-test-id="add-category">Add Category</button>
        </Dialog>
        <Dialog open={category} name="category" onEscape={() => setCategory(false)} />
      </>
    ))
    byTestId('add-bill').focus()
    setBill(true)
    await settle()
    byTestId('add-category').focus()
    setCategory(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('category-field'))

    escape()
    expect(category()).toBe(false)
    expect(bill()).toBe(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('add-category'))

    escape()
    expect(bill()).toBe(false)
    await settle()
    expect(document.activeElement).toBe(byTestId('add-bill'))
  })

  it('leaves the dialog below alone when the one on top handles Escape itself', async () => {
    const [bill, setBill] = createSignal(false)
    const [guide, setGuide] = createSignal(false)

    function Guide() {
      // Shuts itself on Escape and says nothing (no preventDefault), as the shortcuts guide does.
      onMount(() => {
        const onKey = (e: KeyboardEvent) => {
          if (e.key === 'Escape') setGuide(false)
        }
        document.addEventListener('keydown', onKey)
        onCleanup(() => {
          document.removeEventListener('keydown', onKey)
        })
      })
      return (
        <div role="dialog" ref={dialogFocus}>
          <button data-test-id="guide-close">Close</button>
        </div>
      )
    }
    mount(() => (
      <>
        <button data-test-id="add-bill">Add bill</button>
        <Dialog open={bill} name="bill" onEscape={() => setBill(false)} />
        <Show when={guide()}>
          <Guide />
        </Show>
      </>
    ))
    byTestId('add-bill').focus()
    setBill(true)
    await settle()
    setGuide(true)
    await settle()

    escape()
    expect(guide()).toBe(false)
    expect(bill()).toBe(true)
  })

  it('does not run onEscape for a dialog that shut itself on the way', async () => {
    const [open, setOpen] = createSignal(false)
    let escapes = 0
    mount(() => (
      <Dialog
        open={open}
        name="bill"
        onEscape={() => {
          escapes += 1
        }}
      >
        <button
          data-test-id="inside"
          onKeyDown={(e) => {
            // Shuts the dialog on Escape and says nothing.
            if (e.key === 'Escape') setOpen(false)
          }}
        >
          Close
        </button>
      </Dialog>
    ))
    setOpen(true)
    await settle()
    byTestId('inside').focus()

    escape()
    expect(open()).toBe(false)
    expect(escapes).toBe(0)
  })

  it('leaves an Escape that something inside already spent', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <Dialog open={open} name="bill" onEscape={() => setOpen(false)}>
        <select
          data-test-id="list"
          onKeyDown={(e) => {
            // A list that shuts on Escape, and says so.
            if (e.key === 'Escape') e.preventDefault()
          }}
        />
      </Dialog>
    ))
    setOpen(true)
    await settle()
    byTestId('list').focus()

    escape()
    expect(open()).toBe(true)
  })

  it('leaves Escape to an open (i) panel, which shuts without saying so', async () => {
    const [open, setOpen] = createSignal(false)
    const [tip, setTip] = createSignal(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTip(false)
    }
    document.addEventListener('keydown', onKey)
    onTestFinished(() => {
      document.removeEventListener('keydown', onKey)
    })
    mount(() => (
      <Dialog open={open} name="bill" onEscape={() => setOpen(false)}>
        <Show when={tip()}>
          <div role="tooltip">What a due day is</div>
        </Show>
      </Dialog>
    ))
    setOpen(true)
    setTip(true)
    await settle()

    escape()
    expect(tip()).toBe(false)
    expect(open()).toBe(true)
  })

  it('leaves Escape to an open modal it does not know, such as the command bar', async () => {
    const [open, setOpen] = createSignal(false)
    const [bar, setBar] = createSignal(false)
    mount(() => (
      <>
        <Dialog open={open} name="bill" onEscape={() => setOpen(false)} />
        <Show when={bar()}>
          <div role="dialog" aria-modal="true" ref={onScreen}>
            <input data-test-id="bar-input" />
          </div>
        </Show>
      </>
    ))
    setOpen(true)
    await settle()
    setBar(true)
    byTestId('bar-input').focus()

    escape()
    expect(open()).toBe(true)
    // Nor with focus dropped to the page while the bar is open.
    byTestId('bar-input').blur()
    escape()
    expect(open()).toBe(true)
  })

  it('still shuts while a modal that stays on the page sits shut beside it', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <>
        <Dialog open={open} name="bill" onEscape={() => setOpen(false)} />
        {/* The scan, faded out and taking no clicks, and Auto Categorize, hidden: each still has
            a box. A dialog on a page not shown has none. */}
        <div role="dialog" aria-modal="true" ref={onScreen} style={{ 'pointer-events': 'none' }} />
        <div role="dialog" aria-modal="true" ref={onScreen} style={{ visibility: 'hidden' }} />
        <div role="dialog" aria-modal="true" />
      </>
    ))
    setOpen(true)
    await settle()

    escape()
    expect(open()).toBe(false)
  })

  it('gives Escape to a form open in place only while focus is in it', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <>
        <button data-test-id="elsewhere">Edit</button>
        <Show when={open()}>
          <form
            ref={(el) => {
              dialogFocus(el, { inPlace: true, onEscape: () => setOpen(false) })
            }}
          >
            <input data-test-id="rename" />
            <button type="button" data-test-id="save">
              Save
            </button>
          </form>
        </Show>
      </>
    ))
    setOpen(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('rename'))

    // Not over the page: Escape on the page around it is not its own.
    byTestId('elsewhere').focus()
    escape()
    expect(open()).toBe(true)
    // From any control in it.
    byTestId('save').focus()
    escape()
    expect(open()).toBe(false)
  })

  it('hears nothing while shut, or once its page has gone', async () => {
    const [open, setOpen] = createSignal(false)
    let escapes = 0
    let panel: HTMLDivElement | undefined

    function Page() {
      dialogFocusWhile(open, () => panel, {
        onEscape: () => {
          escapes += 1
        },
      })
      return (
        <div role="dialog" ref={panel}>
          <input />
        </div>
      )
    }
    mount(() => <Page />)
    escape()
    expect(escapes).toBe(0)

    setOpen(true)
    await settle()
    dispose?.()
    dispose = undefined
    escape()
    expect(escapes).toBe(0)
  })

  it('leaves Escape to an input method that is composing', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => <Dialog open={open} name="bill" onEscape={() => setOpen(false)} />)
    setOpen(true)
    await settle()

    escape({ isComposing: true })
    expect(open()).toBe(true)
  })
})

describe('Tab stays inside the dialog on top', () => {
  /** Tab pressed where focus is, as a browser sends it. jsdom moves no focus on its own. */
  const tab = (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
      ...init,
    })
    ;(document.activeElement ?? document.body).dispatchEvent(event)
    return event
  }
  const shiftTab = (init: KeyboardEventInit = {}) => tab({ shiftKey: true, ...init })

  /** A dialog with three stops: a field, Cancel and Save, and whatever `children` adds. */
  function Dialog(props: {
    open: () => boolean
    name: string
    inPlace?: boolean
    before?: JSX.Element
    children?: JSX.Element
  }) {
    return (
      <Show when={props.open()}>
        <div
          role="dialog"
          aria-modal="true"
          data-test-id={props.name}
          ref={(el) => {
            dialogFocus(el, { inPlace: props.inPlace })
          }}
        >
          {props.before}
          <input data-test-id={`${props.name}-field`} />
          <button data-test-id={`${props.name}-cancel`}>Cancel</button>
          <button data-test-id={`${props.name}-save`}>Save</button>
          {props.children}
        </div>
      </Show>
    )
  }

  async function openBill(extra: { before?: JSX.Element; children?: JSX.Element } = {}) {
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <>
        <button data-test-id="behind">Add bill</button>
        <Dialog open={open} name="bill" before={extra.before}>
          {extra.children}
        </Dialog>
      </>
    ))
    setOpen(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('bill-field'))
    return setOpen
  }

  it('goes from the last stop to the first, and on Shift+Tab from the first to the last', async () => {
    await openBill()
    byTestId('bill-save').focus()
    const event = tab()
    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(byTestId('bill-field'))

    expect(shiftTab().defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(byTestId('bill-save'))
  })

  it('leaves Tab between stops to the browser', async () => {
    await openBill()
    expect(tab().defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(byTestId('bill-field'))
    byTestId('bill-cancel').focus()
    expect(shiftTab().defaultPrevented).toBe(false)
    expect(tab().defaultPrevented).toBe(false)
  })

  it('keeps focus on a dialog with nothing to stop on', async () => {
    const [open, setOpen] = createSignal(false)
    mount(() => (
      <Show when={open()}>
        <div role="dialog" aria-modal="true" data-test-id="saved" ref={dialogFocus}>
          <p>Saved</p>
        </div>
      </Show>
    ))
    setOpen(true)
    await settle()
    expect(document.activeElement).toBe(byTestId('saved'))

    expect(tab().defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(byTestId('saved'))
    expect(shiftTab().defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(byTestId('saved'))
  })

  it('brings Tab from the page behind, or from the dialog itself, in at the edge it goes to', async () => {
    await openBill()
    byTestId('behind').focus()
    expect(tab().defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(byTestId('bill-field'))
    byTestId('behind').focus()
    shiftTab()
    expect(document.activeElement).toBe(byTestId('bill-save'))

    const dialog = byTestId('bill')
    dialog.tabIndex = -1
    dialog.focus()
    tab()
    expect(document.activeElement).toBe(byTestId('bill-field'))
    dialog.focus()
    shiftTab()
    expect(document.activeElement).toBe(byTestId('bill-save'))
  })

  it('wraps from something inside that Tab does not stop on, past either edge', async () => {
    await openBill({
      before: (
        <h2 tabIndex={-1} data-test-id="title">
          Add bill
        </h2>
      ),
      children: (
        <p tabIndex={-1} data-test-id="note">
          Due monthly
        </p>
      ),
    })
    byTestId('note').focus()
    tab()
    expect(document.activeElement).toBe(byTestId('bill-field'))
    byTestId('title').focus()
    shiftTab()
    expect(document.activeElement).toBe(byTestId('bill-save'))
    // Between the stops it is the browser's.
    byTestId('title').focus()
    expect(tab().defaultPrevented).toBe(false)
  })

  it.each([
    ['disabled', () => <button disabled>Delete</button>],
    ['out of the tab order', () => <button tabIndex={-1}>Delete</button>],
    ['not drawn', () => <button style={{ display: 'none' }}>Delete</button>],
    ['hidden', () => <button style={{ visibility: 'hidden' }}>Delete</button>],
    [
      'inert',
      () => (
        <div inert>
          <button>Delete</button>
        </div>
      ),
    ],
  ])('passes over a control that is %s at the edges', async (_, control) => {
    await openBill({ before: control(), children: control() })
    // One before the field and one after Save, so both edges pass over one.
    expect(byTestId('bill').querySelectorAll('button').length).toBe(4)
    byTestId('bill-save').focus()
    tab()
    expect(document.activeElement).toBe(byTestId('bill-field'))
    shiftTab()
    expect(document.activeElement).toBe(byTestId('bill-save'))
  })

  it('stops once in a group of radios: on the checked one, or the first when none is', async () => {
    await openBill({
      children: (
        <>
          <input type="radio" name="kind" data-test-id="monthly" />
          <input type="radio" name="kind" data-test-id="yearly" checked />
        </>
      ),
    })
    // The checked one is the group's stop, and the last in the dialog.
    shiftTab()
    expect(document.activeElement).toBe(byTestId('yearly'))
    expect(tab().defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(byTestId('bill-field'))
    // With none checked, the first is.
    ;(byTestId('yearly') as HTMLInputElement).checked = false
    shiftTab()
    expect(document.activeElement).toBe(byTestId('monthly'))
    expect(tab().defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(byTestId('bill-field'))
  })

  it('keeps Tab in the dialog on top only: Add Category over Add bill', async () => {
    const [bill, setBill] = createSignal(false)
    const [category, setCategory] = createSignal(false)
    mount(() => (
      <Dialog open={bill} name="bill">
        <Dialog open={category} name="category" />
      </Dialog>
    ))
    setBill(true)
    await settle()
    setCategory(true)
    await settle()

    byTestId('category-save').focus()
    tab()
    expect(document.activeElement).toBe(byTestId('category-field'))
    shiftTab()
    expect(document.activeElement).toBe(byTestId('category-save'))
    // From the dialog under it, Tab comes up into the one on top.
    byTestId('bill-save').focus()
    tab()
    expect(document.activeElement).toBe(byTestId('category-field'))
  })

  it('keeps no Tab in a form open in place, and keeps it in the dialog around one', async () => {
    const [open, setOpen] = createSignal(false)
    const [step, setStep] = createSignal(false)
    mount(() => (
      <>
        <Dialog open={open} name="amount" inPlace />
        <Dialog open={step} name="signin">
          <Dialog open={step} name="code" inPlace />
        </Dialog>
      </>
    ))
    setOpen(true)
    await settle()
    byTestId('amount-save').focus()
    expect(tab().defaultPrevented).toBe(false)

    setOpen(false)
    setStep(true)
    await settle()
    byTestId('code-save').focus()
    tab()
    expect(document.activeElement).toBe(byTestId('signin-field'))
  })

  it('keeps no Tab in a dialog on a page not shown', async () => {
    await openBill()
    const elsewhere = document.createElement('button')
    document.body.appendChild(elsewhere)
    onTestFinished(() => {
      elsewhere.remove()
    })
    host!.style.display = 'none'
    elsewhere.focus()
    expect(tab().defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(elsewhere)
  })

  it('leaves Tab alone with Ctrl, Alt or Meta held, or while an input method is composing', async () => {
    await openBill()
    for (const held of [
      { ctrlKey: true },
      { altKey: true },
      { metaKey: true },
      { isComposing: true },
    ]) {
      byTestId('bill-save').focus()
      expect(tab(held).defaultPrevented).toBe(false)
      expect(document.activeElement).toBe(byTestId('bill-save'))
    }
  })

  it('leaves a Tab that something inside already spent', async () => {
    await openBill()
    const save = byTestId('bill-save')
    const spend = (e: KeyboardEvent) => {
      e.preventDefault()
    }
    save.addEventListener('keydown', spend)
    save.focus()
    tab()
    save.removeEventListener('keydown', spend)
    expect(document.activeElement).toBe(save)
  })

  it('leaves Tab alone when the dialog shut on its way', async () => {
    const setOpen = await openBill()
    const save = byTestId('bill-save')
    save.addEventListener('keydown', () => setOpen(false))
    save.focus()
    expect(tab().defaultPrevented).toBe(false)
  })

  it.each([
    ['an (i) panel', { role: 'tooltip' }],
    ['a menu', { role: 'menu' }],
    ['a modal it does not know, such as the command bar', { role: 'dialog', 'aria-modal': 'true' }],
    ["a running tour's card", { 'data-tour-card': '' }],
  ])('leaves Tab to %s while focus is in it', async (_, attrs: Record<string, string>) => {
    await openBill()
    const layer = document.createElement('div')
    for (const [name, value] of Object.entries(attrs)) layer.setAttribute(name, value)
    const inside = document.createElement('button')
    layer.appendChild(inside)
    document.body.appendChild(layer)
    onTestFinished(() => {
      layer.remove()
    })
    inside.focus()
    expect(tab().defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(inside)
    expect(shiftTab().defaultPrevented).toBe(false)
  })
})

describe('dialogOpen', () => {
  it('is true while a dialog this file knows is drawn, over the page or in place', async () => {
    const [open, setOpen] = createSignal(false)
    const [inPlace, setInPlace] = createSignal(false)
    mount(() => (
      <>
        <Show when={open()}>
          <div
            ref={(el) => {
              dialogFocus(el, { onEscape: () => setOpen(false) })
            }}
          >
            <button>Save</button>
          </div>
        </Show>
        <Show when={inPlace()}>
          <form
            ref={(el) => {
              dialogFocus(el, { inPlace: true })
            }}
          >
            <input />
          </form>
        </Show>
      </>
    ))
    expect(dialogOpen()).toBe(false)
    setOpen(true)
    await settle()
    expect(dialogOpen()).toBe(true)
    setOpen(false)
    await settle()
    expect(dialogOpen()).toBe(false)
    setInPlace(true)
    await settle()
    expect(dialogOpen()).toBe(true)
    setInPlace(false)
    await settle()
    expect(dialogOpen()).toBe(false)
  })

  it('is false for a known dialog on a page that is not shown', async () => {
    mount(() => (
      <div style={{ display: 'none' }}>
        <div
          ref={(el) => {
            dialogFocus(el)
          }}
        >
          <button>Save</button>
        </div>
      </div>
    ))
    await settle()
    expect(dialogOpen()).toBe(false)
  })

  it('counts a modal it does not know only while it is drawn and takes clicks', () => {
    const [shut, setShut] = createSignal(true)
    mount(() => (
      <div style={{ 'pointer-events': shut() ? 'none' : 'auto' }}>
        <div role="dialog" aria-modal={shut() ? undefined : 'true'} aria-label="Quick entry">
          <input />
        </div>
      </div>
    ))
    expect(dialogOpen()).toBe(false)
    setShut(false)
    expect(dialogOpen()).toBe(true)
  })

  it('is false for a dialog hidden with visibility', () => {
    mount(() => (
      <div role="alertdialog" style={{ visibility: 'hidden' }}>
        Sure?
      </div>
    ))
    expect(dialogOpen()).toBe(false)
  })
})

describe('the dialog on top is drawn on top', () => {
  /** An overlay the way a page's stylesheet makes one: fixed over the screen, on its own layer. */
  const overlay = (layer: number) => ({ position: 'fixed' as const, 'z-index': String(layer) })
  const layerOf = (id: string) => byTestId(id).style.zIndex

  it('takes the layer over the dialog it opened from, when its own is under it', async () => {
    const [loan, setLoan] = createSignal(false)
    mount(() => (
      <>
        <div style={overlay(2000)} data-test-id="scan">
          <div role="dialog" aria-modal="true" ref={dialogFocus}>
            <button data-test-id="opener">This is a loan payment</button>
          </div>
        </div>
        <Show when={loan()}>
          <div style={overlay(1000)} role="dialog" data-test-id="loan" ref={dialogFocus}>
            <input />
          </div>
        </Show>
      </>
    ))
    await settle()
    setLoan(true)
    await settle()
    expect(layerOf('loan')).toBe('2001')
    expect(layerOf('scan')).toBe('2000')
  })

  it('goes by the order they opened in, however many there are', async () => {
    const [top, setTop] = createSignal(false)
    mount(() => (
      <>
        <div style={overlay(1000)} role="dialog" data-test-id="one" ref={dialogFocus} />
        <div style={overlay(3000)} role="dialog" data-test-id="two" ref={dialogFocus} />
        <div style={overlay(2000)} role="dialog" data-test-id="three" ref={dialogFocus} />
        <Show when={top()}>
          <div style={overlay(200)} role="dialog" data-test-id="top" ref={dialogFocus} />
        </Show>
      </>
    ))
    await settle()
    setTop(true)
    await settle()
    expect(['one', 'two', 'three', 'top'].map(layerOf)).toEqual(['1000', '3000', '3001', '3002'])
  })

  it('keeps its own layer when that is over them already', async () => {
    const [question, setQuestion] = createSignal(false)
    mount(() => (
      <>
        <div style={overlay(1000)} role="dialog" ref={dialogFocus} />
        <Show when={question()}>
          <div style={overlay(2000)} role="dialog" data-test-id="higher" ref={dialogFocus} />
          <div style={overlay(2000)} role="dialog" data-test-id="same" ref={dialogFocus} />
        </Show>
      </>
    ))
    await settle()
    setQuestion(true)
    await settle()
    expect(layerOf('higher')).toBe('2000')
    // On one layer the later in the page is drawn over the earlier.
    expect(layerOf('same')).toBe('2000')
  })

  it('is lifted from the same layer when it stands earlier in the page', async () => {
    const [first, setFirst] = createSignal(false)
    mount(() => (
      <>
        <Show when={first()}>
          <div style={overlay(1000)} role="dialog" data-test-id="first" ref={dialogFocus} />
        </Show>
        <div style={overlay(1000)} role="dialog" ref={dialogFocus} />
      </>
    ))
    await settle()
    setFirst(true)
    await settle()
    expect(layerOf('first')).toBe('1001')
  })

  it('goes over a modal this file does not know, such as the setup, while that one is open', async () => {
    const boxes = vi
      .spyOn(HTMLElement.prototype, 'getClientRects')
      .mockReturnValue([{ width: 10, height: 10 }] as unknown as DOMRectList)
    onTestFinished(() => {
      boxes.mockRestore()
    })
    const [shut, setShut] = createSignal(true)
    const [loan, setLoan] = createSignal(false)
    mount(() => (
      <>
        <div style={{ ...overlay(3000), 'pointer-events': shut() ? 'none' : 'auto' }}>
          <div role="dialog" aria-modal="true" aria-label="Token Circles setup" />
        </div>
        <Show when={loan()}>
          <div style={overlay(1000)} role="dialog" data-test-id="loan" ref={dialogFocus} />
        </Show>
      </>
    ))
    setLoan(true)
    await settle()
    expect(layerOf('loan')).toBe('1000')
    setLoan(false)
    setShut(false)
    setLoan(true)
    await settle()
    expect(layerOf('loan')).toBe('3001')
  })

  it('stays under a question that waits for its answer', async () => {
    const [late, setLate] = createSignal(false)
    mount(() => (
      <>
        <div style={overlay(10_000)} role="alertdialog" ref={dialogFocus} />
        <Show when={late()}>
          <div style={overlay(1000)} role="dialog" data-test-id="late" ref={dialogFocus} />
        </Show>
      </>
    ))
    await settle()
    setLate(true)
    await settle()
    expect(layerOf('late')).toBe('1000')
  })

  it('gives a dialog that stays on the page its own layer back as it shuts', async () => {
    const [open, setOpen] = createSignal(false)
    let el: HTMLDivElement | undefined
    const Stays = () => {
      dialogFocusWhile(open, () => el)
      return (
        <div style={overlay(1000)} data-test-id="stays">
          <div role="dialog" ref={el} />
        </div>
      )
    }
    mount(() => (
      <>
        <Stays />
        <div style={overlay(2000)} role="dialog" ref={dialogFocus} />
      </>
    ))
    await settle()
    expect(layerOf('stays')).toBe('1000')
    setOpen(true)
    await settle()
    expect(layerOf('stays')).toBe('2001')
    setOpen(false)
    await settle()
    expect(layerOf('stays')).toBe('1000')
  })

  it('leaves a form open in place, and a dialog inside another overlay, where they are', async () => {
    const [inside, setInside] = createSignal(false)
    mount(() => (
      <>
        <div style={overlay(2000)} role="dialog" data-test-id="around" ref={dialogFocus}>
          <Show when={inside()}>
            <div style={overlay(1000)} role="dialog" data-test-id="within" ref={dialogFocus} />
          </Show>
        </div>
        <Show when={inside()}>
          <div
            style={overlay(1000)}
            data-test-id="place"
            ref={(el) => {
              dialogFocus(el, { inPlace: true })
            }}
          />
        </Show>
      </>
    ))
    await settle()
    setInside(true)
    await settle()
    expect(layerOf('around')).toBe('2000')
    expect(layerOf('within')).toBe('1000')
    expect(layerOf('place')).toBe('1000')
  })
})
