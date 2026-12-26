/**
 * The confirm dialog. A confirm can carry a title, which heads it and names it, and its message
 * can be a few short lines, each its own paragraph: the local-only confirm on a phone was one
 * six-line paragraph with no heading, and its buttons were 39px tall (review D5).
 *
 * Every confirm has an accessible name: its title, or, when it has none, its message. A confirm
 * without a title had no name at all, so a screen reader announced only "alert dialog".
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the path is the dialog's own
   stylesheet, named below, not anything supplied from outside this file. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  acceptConfirm,
  confirmRequests,
  resolveConfirm,
  showChoice,
  showConfirm,
} from '../../core/confirmStore'
import ConfirmDialog from '../ConfirmDialog'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  for (const req of confirmRequests()) resolveConfirm(req.id, false)
  dispose?.()
  dispose = undefined
  host.remove()
})

function shown() {
  dispose = render(() => <ConfirmDialog />, host)
  const dialog = host.querySelector<HTMLElement>('[role="alertdialog"]')
  if (!dialog) throw new Error('no dialog')
  const body = dialog.querySelector('p')?.parentElement ?? null
  return {
    dialog,
    heading: dialog.querySelector('h2'),
    body,
    lines: [...(body?.querySelectorAll('p') ?? [])].map((p) => p.textContent),
  }
}

/** The text of the elements an aria-labelledby or aria-describedby names, as a reader joins it. */
function textOf(dialog: HTMLElement, attribute: string): string {
  return (dialog.getAttribute(attribute) ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
    .join(' ')
}

describe('the confirm dialog', () => {
  it('heads a confirm with its title, and gives each line its own paragraph', () => {
    void showConfirm(['Nothing syncs.', 'The account stays.'], { title: 'Keep it here?' })
    const { dialog, heading, lines } = shown()
    expect(heading?.textContent).toBe('Keep it here?')
    expect(heading?.id).toBeTruthy()
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading?.id)
    expect(textOf(dialog, 'aria-labelledby')).toBe('Keep it here?')
    expect(textOf(dialog, 'aria-describedby')).toBe('Nothing syncs.The account stays.')
    expect(lines).toEqual(['Nothing syncs.', 'The account stays.'])
  })

  it('takes a press beside it as a no', async () => {
    const answer = showConfirm('Delete it?')
    const { dialog } = shown()
    dialog.parentElement!.click()
    expect(await answer).toBe(false)
  })

  it('shows a confirm with no title as one paragraph, and names it by that paragraph', () => {
    void showConfirm('Delete it?')
    const { dialog, heading, lines } = shown()
    expect(heading).toBeNull()
    expect(lines).toEqual(['Delete it?'])
    expect(textOf(dialog, 'aria-labelledby')).toBe('Delete it?')
    // Named by the message, so not described by it a second time.
    expect(dialog.hasAttribute('aria-describedby')).toBe(false)
  })

  it('is a title and its buttons when the title says it all, with nothing said to describe it', () => {
    void showConfirm([], { title: 'Mark 2 entries as reconciled?' })
    const { dialog, heading } = shown()
    expect(heading?.textContent).toBe('Mark 2 entries as reconciled?')
    expect(textOf(dialog, 'aria-labelledby')).toBe('Mark 2 entries as reconciled?')
    expect(dialog.querySelector('p')).toBeNull()
    expect(dialog.hasAttribute('aria-describedby')).toBe(false)
    expect(heading?.nextElementSibling?.querySelectorAll('button')).toHaveLength(2)
  })

  it('names a confirm with no title and several lines by all of them', () => {
    void showConfirm(['Remove the account?', 'Its entries go with it.'])
    const { dialog } = shown()
    expect(textOf(dialog, 'aria-labelledby')).toBe('Remove the account?Its entries go with it.')
  })

  it('cancels on Escape, as Cancel does, and never runs what it asks about', async () => {
    let deleted = false
    const answer = showConfirm('Delete this loan?', {
      confirmText: 'Delete',
      danger: true,
      onConfirm: () => {
        deleted = true
        return Promise.resolve()
      },
    })
    shown()
    await new Promise((r) => setTimeout(r, 0))
    ;(document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    await expect(answer).resolves.toBe(false)
    expect(deleted).toBe(false)
    expect(confirmRequests()).toHaveLength(0)
  })

  it('shows a third choice between Cancel and Confirm only when asked for one', async () => {
    void showConfirm('Delete it?')
    expect([...shown().dialog.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Cancel',
      'Confirm',
    ])
    dispose?.()
    for (const req of confirmRequests()) resolveConfirm(req.id, false)

    const answer = showChoice('Merge this buy in?', {
      confirmText: 'Merge',
      alternativeText: 'Add separately',
    })
    const { dialog } = shown()
    expect([...dialog.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Cancel',
      'Add separately',
      'Merge',
    ])
    dialog.querySelector<HTMLButtonElement>('[data-test-id="confirm-alternative"]')!.click()
    await expect(answer).resolves.toBe('alternative')
  })

  it('takes Escape on a question with three choices as Cancel', async () => {
    const answer = showChoice('Merge this buy in?', {
      confirmText: 'Merge',
      alternativeText: 'Add separately',
    })
    shown()
    await new Promise((r) => setTimeout(r, 0))
    ;(document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    await expect(answer).resolves.toBe('cancel')
  })

  it.each([
    ['may never settle: it can be closed', false, 'Close', false, 'You can close this'],
    ['replaces everything: it cannot', true, 'Cancel', true, 'Keep this page open.'],
  ])('after ten seconds of work that %s', async (_, holds, text, disabled, line) => {
    vi.useFakeTimers()
    let finish = () => {}
    try {
      void showConfirm('Replace everything?', {
        holds,
        onConfirm: () =>
          new Promise<void>((resolve) => {
            finish = resolve
          }),
      })
      const { dialog } = shown()
      const cancel = dialog.querySelector<HTMLButtonElement>('[data-test-id="confirm-cancel"]')!
      const work = acceptConfirm(confirmRequests()[0]!.id)
      expect(cancel.disabled).toBe(true)
      expect(dialog.querySelector('[data-test-id="confirm-stalled"]')).toBeNull()

      await vi.advanceTimersByTimeAsync(10_000)
      expect(dialog.querySelector('[data-test-id="confirm-stalled"]')?.textContent).toContain(line)
      expect(cancel.textContent).toBe(text)
      expect(cancel.disabled).toBe(disabled)
      finish()
      await work
      expect(confirmRequests()).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  // On a phone the dialog comes up over what was tapped, so a double tap reached the red button too.
  it('does not take the second tap of a double tap for a yes, when it is red', async () => {
    vi.useFakeTimers()
    /** A tap or a mouse click. A keyboard's has `detail` 0, as an element's own click() does. */
    const tap = (el: HTMLElement) =>
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    const accept = () => host.querySelector<HTMLButtonElement>('[data-test-id="confirm-accept"]')!
    try {
      const first = showConfirm('Delete it?', { danger: true })
      shown()
      expect(accept().getAttribute('aria-disabled')).toBe('true')
      await vi.advanceTimersByTimeAsync(300)
      tap(accept())
      expect(confirmRequests()).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(50)
      expect(accept().hasAttribute('aria-disabled')).toBe(false)
      tap(accept())
      await expect(first).resolves.toBe(true)

      // One that is asked right after another waits for itself.
      const second = showConfirm('And its entries?', { danger: true })
      const third = showConfirm('Rename it?')
      tap(accept())
      expect(confirmRequests()).toHaveLength(2)
      accept().click()
      await expect(second).resolves.toBe(true)
      tap(accept())
      await expect(third).resolves.toBe(true)

      // "Try again" is the same question still: it takes a tap at once.
      const work = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('no answer'))
      work.mockResolvedValue(undefined)
      const fourth = showConfirm('Delete them all?', { danger: true, onConfirm: work })
      await vi.advanceTimersByTimeAsync(350)
      tap(accept())
      await vi.advanceTimersByTimeAsync(0)
      expect(host.querySelector('[data-test-id="confirm-error"]')).not.toBeNull()
      expect(accept().hasAttribute('aria-disabled')).toBe(false)
      tap(accept())
      await expect(fourth).resolves.toBe(true)
      expect(work).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('makes its buttons 44px tall on a phone', () => {
    const css = readFileSync(resolve(__dirname, '../ConfirmDialog.module.css'), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      ''
    )
    const at = css.indexOf('@media (max-width: 768px), (pointer: coarse) {')
    expect(at, 'a phone rule').toBeGreaterThanOrEqual(0)
    const rule = css.slice(at, css.indexOf('}', at))
    expect(rule).toContain('.btnCancel')
    expect(rule).toContain('.btnConfirm')
    expect(rule).toMatch(/min-height:\s*44px/)
  })
})
