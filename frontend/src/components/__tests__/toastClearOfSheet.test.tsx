/**
 * A message that comes while a sheet is open never lies over the sheet's title or its cross: at the
 * top of the screen while there is room over the sheet, and just under its title where there is not.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the stylesheets of src/, no other input. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addToast, removeToast, toasts } from '../../core/toastStore'
import ToastContainer from '../ToastContainer'

/** Where each element stands: left, top, width, height. */
const places = new Map<Element, [number, number, number, number]>()
let stop = () => {}

const messages = () => document.querySelector<HTMLElement>('[data-toast-container]')!
/** The top the messages are given, or '' for their own place at the top of the screen. */
const top = () => messages().style.getPropertyValue('--message-top')
/** The page's changes have been heard. */
const settled = () => new Promise((done) => setTimeout(done, 0))

/** A sheet from `at` px down to the foot of a phone, its title and its cross on the first line. */
function openSheet(at: number, { titled = true } = {}) {
  const sheet = document.createElement('div')
  sheet.setAttribute('role', 'dialog')
  sheet.setAttribute('aria-modal', 'true')
  places.set(sheet, [0, at, 390, 844 - at])
  if (titled) {
    sheet.setAttribute('aria-labelledby', 'sheet-title')
    sheet.innerHTML =
      '<h2 id="sheet-title">Edit bill</h2><button class="tc-close"></button><h3>Amount</h3>'
    places.set(sheet.children[0], [16, at + 16, 200, 24])
    places.set(sheet.children[1], [338, at + 6, 44, 44])
    places.set(sheet.children[2], [16, at + 200, 200, 24])
  }
  document.body.append(sheet)
  return sheet
}

describe('a message while a sheet is open', () => {
  beforeEach(() => {
    const edge = (index: number) =>
      function read(this: HTMLElement) {
        return places.get(this)?.[index] ?? 0
      }
    const proto = HTMLElement.prototype
    vi.spyOn(proto, 'offsetLeft', 'get').mockImplementation(edge(0))
    vi.spyOn(proto, 'offsetTop', 'get').mockImplementation(edge(1))
    vi.spyOn(proto, 'offsetWidth', 'get').mockImplementation(edge(2))
    vi.spyOn(proto, 'offsetHeight', 'get').mockImplementation(edge(3))
    stop = render(() => <ToastContainer />, document.body)
    // Across the top of a phone, one message tall.
    places.set(messages(), [10, 10, 370, 48])
  })

  afterEach(() => {
    for (const toast of toasts()) removeToast(toast.id)
    stop()
    document.body.replaceChildren()
    places.clear()
    vi.restoreAllMocks()
  })

  it('stands under the title and the cross of one that reaches up to it', () => {
    openSheet(16)
    addToast('Category saved', 'success')
    // The cross ends at 66, the title at 56.
    expect(top()).toBe('74px')
  })

  /** A badge's and a year's: on a phone held sideways that title is under the foot of the screen. */
  it('stands under the cross alone where the title is further down, under a picture', () => {
    const sheet = openSheet(16)
    places.set(sheet.children[0], [16, 471, 300, 34])
    addToast('Share card saved', 'success')
    expect(top()).toBe('74px')
  })

  it('stays at the top of the screen with room over the sheet', () => {
    openSheet(300)
    addToast('Category saved', 'success')
    expect(top()).toBe('')
  })

  it('moves for a sheet that opens while it is up, and back when that one shuts', async () => {
    addToast('Entry added', 'success')
    expect(top()).toBe('')
    const sheet = openSheet(16)
    await settled()
    expect(top()).toBe('74px')
    sheet.remove()
    await settled()
    expect(top()).toBe('')
  })

  it('keeps off the first line of one with neither title nor cross', () => {
    openSheet(16, { titled: false })
    addToast('Entry added', 'success')
    expect(top()).toBe('88px')
  })

  it('keeps clear of the sheet on top, the one with the focus', () => {
    openSheet(16)
    const over = openSheet(400, { titled: false })
    over.tabIndex = -1
    over.focus()
    addToast('Category saved', 'success')
    expect(top()).toBe('')
  })

  /** The phone's strip places them too (RailDrawer.module.css): there --message-top did nothing. */
  it('gives way to that place in every stylesheet that puts the messages at the top', () => {
    const src = join(import.meta.dirname, '../..')
    const placed = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.css'))
      .flatMap((file) => {
        const css = readFileSync(join(src, file), 'utf8').replace(/\/\*[^]*?\*\//g, '')
        return [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
          .filter(([, selector]) => /\.toastContainer\b|\[data-toast-container\]/.test(selector!))
          .flatMap(([, , rules]) => /(?:^|[;\s])top:([^;]+);/.exec(rules!)?.[1]?.trim() ?? [])
          .map((top) => `${file}: ${top}`)
      })
    expect(placed.length).toBeGreaterThan(1)
    expect(placed.filter((top) => !top.includes(': var(--message-top,'))).toEqual([])
  })

  it('leaves one beside the message alone', () => {
    places.set(messages(), [500, 10, 360, 48])
    openSheet(16)
    addToast('Category saved', 'success')
    expect(top()).toBe('')
  })
})
