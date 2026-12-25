/**
 * A button that saves tells a slow save from other slow work: "Still saving…" is for a change on its
 * way, never for signing in. It goes by which of its two labels the form gave it, `savingLabel` or
 * `busyLabel`, and not by the words: in another language "Adding…" begins with no word it could know.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path comes from the app's own source
   folder, not from anything outside this file. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __setStillSavingMsForTest } from '../../../core/writesInFlight'
import { SubmitButton } from '..'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers()
  __setStillSavingMsForTest(1000)
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  __setStillSavingMsForTest(null)
  vi.useRealTimers()
})

const words = () => host.querySelector('button')!.textContent

describe('what a busy button says', () => {
  it('says "Still saving…" for a slow save, whatever its label begins with', () => {
    dispose = render(
      () => (
        <SubmitButton busy savingLabel="Dodavanje…">
          Dodaj
        </SubmitButton>
      ),
      host
    )
    expect(words()).toBe('Dodavanje…')
    vi.advanceTimersByTime(1000)
    expect(words()).toBe('Still saving…')
  })

  it('keeps the words of slow work that saves nothing', () => {
    dispose = render(
      () => (
        <SubmitButton busy busyLabel="Updating the list…">
          Look again
        </SubmitButton>
      ),
      host
    )
    vi.advanceTimersByTime(1000)
    expect(words()).toBe('Updating the list…')
  })

  it('says "Saving…", then "Still saving…", with no label', () => {
    dispose = render(() => <SubmitButton busy>Save</SubmitButton>, host)
    expect(words()).toBe('Saving…')
    vi.advanceTimersByTime(1000)
    expect(words()).toBe('Still saving…')
  })
})

describe('the forms of the app', () => {
  const SRC = join(import.meta.dirname, '../../..')
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.tsx') && !file.includes('__tests__')
  )
  /** `busyLabel="…"`, and `busyLabel={…}` up to a brace inside it. */
  const LABEL = /\bbusyLabel=(?:"[^"]*"|\{[^{}]*)/gu

  it('call the label of a save `savingLabel`', () => {
    const labels = files.flatMap((file) =>
      [...readFileSync(join(SRC, file), 'utf8').matchAll(LABEL)].map(([label]) => ({ file, label }))
    )
    expect(labels.length).toBeGreaterThan(5)
    expect(
      labels.filter(({ label }) => /\b(?:saving|adding|creating|updating)/iu.test(label))
    ).toEqual([])
  })
})
