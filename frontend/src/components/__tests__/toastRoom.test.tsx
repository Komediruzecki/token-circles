/**
 * The messages' height is the room the page keeps at its foot when it scrolls to a focused control
 * (--message-room, Layout.module.css): set while one is open, gone with the last.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ToastContainer from '../ToastContainer'

let resized: (() => void)[] = []
let height = 0
let stop = () => {}

const room = () => document.documentElement.style.getPropertyValue('--message-room')

describe('the room the page keeps for its messages', () => {
  beforeEach(() => {
    resized = []
    height = 0
    stop = () => {}
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly read: () => void) {}
        observe() {
          resized.push(this.read)
        }
        disconnect() {
          resized = resized.filter((read) => read !== this.read)
        }
      }
    )
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => height)
  })

  afterEach(() => {
    stop()
    document.body.replaceChildren()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const show = () => {
    const dispose = render(() => <ToastContainer />, document.body)
    stop = () => {
      dispose()
      stop = () => {}
    }
  }
  const to = (px: number) => {
    height = px
    for (const read of resized) read()
  }

  it('is their height and a gap, and none once the last has gone', () => {
    show()
    expect(resized).toHaveLength(1)
    expect(room()).toBe('')
    to(58)
    expect(room()).toBe('66px')
    to(120)
    expect(room()).toBe('128px')
    to(0)
    expect(room()).toBe('')
  })

  it('goes with the container', () => {
    show()
    to(58)
    stop()
    expect(room()).toBe('')
    expect(resized).toHaveLength(0)
  })
})
