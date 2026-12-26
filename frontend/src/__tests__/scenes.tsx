/**
 * The stage for a test of texts. A scene brings a card to one state a person can bring it to, with the
 * questions and messages on the way, and `noPlainWordIsLeft` plays each of them in the test language:
 * a word that is still in plain letters was written into the page, and would stay English in every
 * language (unmovedTexts.ts).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { confirmRequests, resolveConfirm } from '../core/confirmStore'
import { openLanguage } from '../core/language'
import { removeToast, toasts } from '../core/toastStore'
import { endWhatWaits, serverSays } from './fakeServer'
import { unmovedTexts } from './unmovedTexts'
import type { JSX } from 'solid-js'
import type { Answer } from './fakeServer'

export type Scene = readonly [
  name: string,
  answers: Readonly<Record<string, Answer>>,
  act: () => Promise<unknown>,
]

let host: HTMLDivElement
let disposals: (() => void)[] = []
/** The files the scene has saved. */
export const files: Blob[] = []
/** The language the page changes to once a card is drawn, null to stay in the one it opened in. */
let turnsTo: 'en-XA' | null = null
/** Whether the page changes at the end of the scene, when what it kept is of the language before. */
let turnsLast = false

/** The real one, also in a scene that holds time. */
const soon = setTimeout

export const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((done) => soon(done, 0))
}

/** From here on, time passes only as `later` lets it. */
export const holdTime = () => vi.useFakeTimers({ toFake: [...TIMERS, 'Date'], now: Date.now() })
const TIMERS = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] as const

export async function later(ms: number) {
  await vi.advanceTimersByTimeAsync(ms)
  await settle()
}

/** Draws a card, with the dialog that asks its questions. */
export async function draw(card: () => JSX.Element) {
  const { default: ConfirmDialog } = await import('../components/ConfirmDialog')
  disposals.push(
    render(card, host),
    render(() => <ConfirmDialog />, host)
  )
  await settle()
  if (turnsTo === null) return
  for (const toast of toasts()) removeToast(toast.id)
  await openLanguage(turnsTo)
}

export const stage = () => host
/** Takes down what is drawn, and what it kept: for a second scene in one test. */
export function strike() {
  for (const dispose of disposals) dispose()
  disposals = []
  host.replaceChildren()
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
}
export const one = (selector: string) => document.body.querySelector<HTMLElement>(selector)!
export const byId = (id: string) => one(`[data-test-id="${id}"]`)

export async function click(selector: string, at = 0) {
  document.body.querySelectorAll<HTMLElement>(selector)[at].click()
  await settle()
}
export const press = (id: string, at = 0) => click(`[data-test-id="${id}"]`, at)
export const pressButton = (selector: string, at = 0) => click(`${selector} button`, at)
/** Answers the question on the screen with yes. */
export const agree = () => press('confirm-accept')

export async function type(selector: string, value: string) {
  const field = one(selector) as HTMLInputElement
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
}

export async function choose(selector: string, value: string) {
  const field = one(selector) as HTMLSelectElement
  field.value = value
  field.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
}

export function clipboard(how: 'works' | 'refused') {
  const answers = how === 'works' ? async () => '' : () => Promise.reject(new Error('no'))
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: answers, readText: answers },
  })
}

/**
 * Keeps what is on the page now, for what comes next to be read beside it. A copy follows no language,
 * so a scene that is changed at its end does without it.
 */
export function keep(selector?: string) {
  const now = (selector === undefined ? host : one(selector)).cloneNode(true)
  return () => {
    if (!turnsLast) host.append(now)
  }
}

/** Everything a scene has said: the page, with each tip opened, every message and every file. */
export async function said(): Promise<HTMLElement> {
  for (const tip of document.body.querySelectorAll<HTMLElement>(
    '[data-info-tip], [data-test-id$="-info"], [data-test-id*="-info-"], button[data-test-id$="-tip"]'
  )) {
    // One a scene has opened is on the page as it is.
    if (tip.getAttribute('aria-expanded') === 'true') continue
    tip.click()
    await settle()
    const panel = tip.getAttribute('aria-controls') ?? tip.getAttribute('aria-describedby')
    const says = panel === null ? one('[role="tooltip"]') : document.getElementById(panel)!
    host.append(says.cloneNode(true))
  }
  for (const { message, action } of toasts())
    for (const textContent of [message, action?.label ?? ''])
      host.append(Object.assign(document.createElement('p'), { textContent }))
  for (const file of files)
    host.append(Object.assign(document.createElement('pre'), { textContent: await file.text() }))
  return document.body
}

/** Plays a scene by its name, in English. */
export async function play(scenes: readonly Scene[], name: string) {
  const [, answers, act] = scenes.find((scene) => scene[0] === name)!
  serverSays(answers)
  await act()
}

/** The words of each element there is, in order. */
export const lines = (selector: string) =>
  [...host.querySelectorAll(selector)].map((line) => line.textContent.trim())

/**
 * Every text of a part, in order: what each element says itself, what a field shows while it is empty,
 * and the name of what has one. All of a card in one list, so that two that changed places are noticed.
 */
export const words = (part: Element = host): string[] =>
  [...part.querySelectorAll('*')]
    .flatMap((element) => [
      element.getAttribute('aria-label'),
      element.getAttribute('placeholder'),
      [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join(''),
    ])
    .map((text) => text?.replaceAll('\u00a0', ' ').trim() ?? '')
    .filter((text) => text !== '')

/**
 * What each scene after the first says that the first doesn't, by its name: for scenes of one page that
 * share most of their words. `texts` reads the page, and leaves out what changes with every figure.
 */
export async function whatElseIsSaid(
  scenes: readonly Scene[],
  texts: () => string[] = words
): Promise<Record<string, string[]>> {
  const [first, ...others] = scenes.map(([name]) => name)
  await play(scenes, first)
  const before = new Set(texts())
  const more: Record<string, string[]> = {}
  for (const name of others) {
    strike()
    await play(scenes, name)
    more[name] = texts().filter((text) => !before.has(text))
  }
  return more
}

/** What each button, link and named field is called, in order. */
export const controls = () =>
  [...host.querySelectorAll('button, a, input[aria-label], select[aria-label]')].map(
    (control) => control.getAttribute('aria-label') ?? control.textContent.trim()
  )

/** Sets the stage before each test of a file, and clears it after. */
export function setTheStage({ now }: { now: Date }) {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    clipboard('works')
    localStorage.clear()
    localStorage.setItem('currentProfileId', '1')
    files.length = 0
    URL.createObjectURL = (file) => {
      files.push(file as Blob)
      return 'blob:test'
    }
    URL.revokeObjectURL = () => {}
    for (const toast of toasts()) removeToast(toast.id)
    turnsTo = null
    turnsLast = false
    host = document.createElement('div')
    document.body.appendChild(host)
  })
  afterEach(async () => {
    // A question still open would be asked again on the next stage.
    for (const { id } of confirmRequests()) resolveConfirm(id, false)
    for (const dispose of disposals) dispose()
    disposals = []
    endWhatWaits()
    await settle()
    document.body.replaceChildren()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    await openLanguage('en')
  })
}

/** Every scene in the test language, opened in it and changed while it is open. */
export function noPlainWordIsLeft(scenes: readonly Scene[], theirs: readonly string[]) {
  describe('in another language, no plain word is left', () => {
    it.each(scenes)('%s', async (_name, answers, act) => {
      serverSays(answers)
      await openLanguage('en-XA')
      await act()
      expect(unmovedTexts(await said(), theirs)).toEqual([])
    })

    it.each(scenes)('%s, changed while it was open', async (_name, answers, act) => {
      serverSays(answers)
      turnsTo = 'en-XA'
      await act()
      expect(unmovedTexts(await said(), theirs)).toEqual([])
    })

    it.each(scenes)('%s, changed at its end', async (_name, answers, act) => {
      serverSays(answers)
      turnsLast = true
      await act()
      // Two keep the words they came with: a question that is still open, and a message in the corner,
      // such as the one a "no" to the question brings.
      for (const { id } of confirmRequests()) resolveConfirm(id, false)
      await settle()
      for (const toast of toasts()) removeToast(toast.id)
      files.length = 0
      await openLanguage('en-XA')
      await settle()
      expect(unmovedTexts(await said(), theirs)).toEqual([])
    })
  })
}
