/**
 * The forms on a line (src/components/lineForm/), pressed as a person presses them: a choice is a row
 * that opens its choices under it, a day is typed, the rare questions wait behind chips under the line.
 *
 * Each helper waits for the state it leaves (the answer in `data-value`, the list shut), so a spec that
 * uses them needs no sleeps. `root` is the dialog the form is in, or the page.
 */
import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

type Root = Page | Locator

/** What a choice is known by: the words it says, or its value. */
export type Answer = string | RegExp | { value: string }

/** One choice of a question: its value, and the words it says (a balance at its end left out). */
export interface Offered {
  value: string
  label: string
}

const pageOf = (root: Root): Page => ('page' in root ? root.page() : root)

/** The list under a question, open or not. */
export const listOf = (root: Root, testId: string): Locator => root.getByTestId(`${testId}-list`)

/** What a control holds: a choice's value, a day as YYYY-MM-DD, the text typed into an amount. */
export async function valueOf(control: Locator): Promise<string> {
  return (await control.getAttribute('data-value')) ?? ''
}

/** Waits until the control holds this: a choice's value, a day as YYYY-MM-DD, an amount as typed. */
export async function expectValue(control: Locator, value: string | RegExp): Promise<void> {
  await expect(control).toHaveAttribute('data-value', value)
}

/** Opens the choices of a question, when they are not open already, and answers the list. */
export async function openChoices(root: Root, testId: string): Promise<Locator> {
  const row = root.getByTestId(testId)
  await expect(row).toBeEnabled()
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
  await expect(row).toHaveAttribute('aria-expanded', 'true')
  const list = listOf(root, testId)
  await expect(list).toBeVisible()
  return list
}

/** Shuts the choices of a question, when they are open. */
export async function shutChoices(root: Root, testId: string): Promise<void> {
  const row = root.getByTestId(testId)
  if ((await row.getAttribute('aria-expanded')) === 'true') await row.click()
  await expect(row).toHaveAttribute('aria-expanded', 'false')
  await expect(listOf(root, testId)).toBeHidden()
}

/** The choices open under a question, as they stand. */
async function offeredIn(list: Locator): Promise<Offered[]> {
  return list.locator('[role="option"]').evaluateAll((options) =>
    options.map((option) => {
      const words = option.querySelector(':scope > span:not([aria-hidden])') ?? option
      return {
        value: option.getAttribute('data-value') ?? '',
        label: (words.textContent ?? '').replace(/\s+/g, ' ').trim(),
      }
    })
  )
}

/** The value of the choice this answer names, once the list offers it. */
async function valueIn(list: Locator, answer: Answer): Promise<string> {
  if (typeof answer === 'object' && 'value' in answer) {
    await expect(list.locator(`[role="option"][data-value="${answer.value}"]`)).toHaveCount(1)
    return answer.value
  }
  let found: string | undefined
  await expect
    .poll(
      async () => {
        const offered = await offeredIn(list)
        found = offered.find((one) =>
          typeof answer === 'string' ? one.label === answer : answer.test(one.label)
        )?.value
        return found !== undefined ? 'there' : offered.map((one) => one.label).join(', ')
      },
      { message: `a choice "${String(answer)}"` }
    )
    .toBe('there')
  return found!
}

/** The choice in an open list with this value. */
export const optionOf = (list: Locator, value: string): Locator =>
  list.locator(`[role="option"][data-value="${value}"]`)

/**
 * Answers a question of choices: opens it, presses the choice, and waits until the row holds it and its
 * list is shut (the next question without an answer may be open then). Resolves with the value chosen.
 */
export async function choose(root: Root, testId: string, answer: Answer): Promise<string> {
  const list = await openChoices(root, testId)
  const value = await valueIn(list, answer)
  await optionOf(list, value).click()
  await expectValue(root.getByTestId(testId), value)
  await expect(list).toBeHidden()
  return value
}

/** Chooses the first choice that is not "None", and resolves with its value. */
export async function chooseFirst(root: Root, testId: string): Promise<string> {
  const list = await openChoices(root, testId)
  const first = list.locator('[role="option"]:not([data-value=""])').first()
  await expect(first).toBeVisible()
  const value = (await first.getAttribute('data-value'))!
  return choose(root, testId, { value })
}

/** The choices a question offers, "None" included: opened, read and shut again. */
export async function choicesOf(root: Root, testId: string): Promise<Offered[]> {
  const row = root.getByTestId(testId)
  const wasOpen = (await row.getAttribute('aria-expanded')) === 'true'
  const list = await openChoices(root, testId)
  const offered = await offeredIn(list)
  if (!wasOpen) await shutChoices(root, testId)
  return offered
}

/** The words of the answer on a question's row: what is chosen, or for tags every one of them. */
export async function shownOn(control: Locator): Promise<string> {
  return control.evaluate((el) => {
    const parts = [...el.children].filter((part) => !part.hasAttribute('data-label'))
    return parts
      .map((part) => (part.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join(' ')
  })
}

/**
 * The field that asks for a new one's name: behind the last of the choices, or there at once when there
 * is nothing to choose from yet.
 */
export async function askNew(root: Root, list: Locator, addTestId: string): Promise<Locator> {
  const field = root.getByTestId(`${addTestId}-name`)
  const add = list.getByTestId(addTestId)
  await expect(field.or(add)).toBeVisible()
  if (!(await field.isVisible())) await add.click()
  await expect(field).toBeVisible()
  return field
}

/**
 * Makes a new choice from the last one of a question's list (`<add test id>`, its field
 * `<add test id>-name`): a new category, person or tag. Waits until the row says it.
 */
export async function makeChoice(
  root: Root,
  testId: string,
  addTestId: string,
  name: string
): Promise<void> {
  const list = await openChoices(root, testId)
  const field = await askNew(root, list, addTestId)
  await field.fill(name)
  await field.press('Enter')
  await expect(root.getByTestId(testId)).toContainText(name, { ignoreCase: true })
}

/** Presses the chip under the line that puts this question in the form (`line-add-<name>`). */
export async function addLine(root: Root, name: string): Promise<void> {
  const chip = root.getByTestId(`line-add-${name}`)
  await chip.click()
  await expect(chip).toHaveCount(0)
}

/** Puts a rare question in the form, when its line is not there already. */
export async function ensureLine(root: Root, name: string, control: Locator): Promise<void> {
  if (await control.isVisible()) return
  await addLine(root, name)
  await expect(control).toBeVisible()
}

/** Types a day into a day's field (YYYY-MM-DD, or as people write one) and leaves it, so it settles. */
export async function setDay(field: Locator, day: string): Promise<void> {
  await field.fill(day)
  await field.blur()
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) await expectValue(field, day)
}

/** Types an amount, over what was there, and waits until the form holds it. */
export async function setAmount(field: Locator, amount: string | number): Promise<void> {
  // Focus first: at rest the field shows "23.40", and on focus it puts back what was typed ("23.4")
  // with the caret at its end. fill() selects all before that happens, and would add to the end.
  await field.focus()
  await field.fill(String(amount))
  await expectValue(field, String(amount))
}

/** Picks a kind on a track at a form's head (`tx-type-…`, `category-form-type`) by its value. */
export async function pickKind(track: Locator, value: string): Promise<void> {
  await track.locator(`[role="radio"][data-value="${value}"]`).click()
  await expectValue(track, value)
}

/** Turns a switch on or off, and waits until it says so. */
export async function turnSwitch(control: Locator, on: boolean): Promise<void> {
  const now = (await control.getAttribute('aria-checked')) === 'true'
  if (now !== on) await control.click()
  await expect(control).toHaveAttribute('aria-checked', String(on))
}

/** Puts the tags' question in a transaction's form, when it waits behind its chip. */
export async function showTags(root: Root, testId = 'tx-tags'): Promise<void> {
  await ensureLine(root, 'tags', root.getByTestId(testId))
}

/**
 * Puts a tag on a transaction, or takes it off (`several` questions toggle): by its name in the open
 * list of `tx-tags`. The list stays open, as it does for a person choosing several.
 */
export async function toggleTag(root: Root, name: string, testId = 'tx-tags'): Promise<void> {
  const list = await openChoices(root, testId)
  const value = await valueIn(list, name)
  const option = optionOf(list, value)
  const was = (await option.getAttribute('aria-selected')) === 'true'
  await option.click()
  await expect(option).toHaveAttribute('aria-selected', String(!was))
}

/** Makes a new tag from the tags' list and puts it on: `tx-tags-new`, its name, Enter. */
export async function newTag(root: Root, name: string, testId = 'tx-tags'): Promise<void> {
  const list = await openChoices(root, testId)
  const field = await askNew(root, list, `${testId}-new`)
  await field.fill(name)
  await field.press('Enter')
  await expect(root.getByTestId(testId)).toContainText(name, { ignoreCase: true })
}

/** The names of the tags on a transaction's row, sorted. */
export async function tagsOn(root: Root, testId = 'tx-tags'): Promise<string[]> {
  const row = root.getByTestId(testId)
  if ((await row.count()) === 0) return []
  return row.evaluate((el) =>
    [...el.querySelectorAll(':scope > span:not([data-label]) > span')]
      .map((tag) => (tag.textContent ?? '').trim())
      .filter(Boolean)
      .sort()
  )
}

/**
 * Waits until a sheet's box stands still: the rebuilt sheets are as high as their questions and grow
 * (420 ms), so one measured too soon is measured mid-way.
 */
export async function sheetAtRest(sheet: Locator): Promise<void> {
  let last = ''
  await expect
    .poll(
      async () => {
        const box = await sheet.boundingBox()
        const down = await sheet.evaluate((el) =>
          [...el.querySelectorAll('form > *')].reduce((sum, part) => sum + part.scrollTop, 0)
        )
        const now = box ? [box.y, box.height, down].map((px) => px.toFixed(1)).join() : 'none'
        const still = now === last
        last = now
        if (!still) return 'moving'
        const running = await sheet.evaluate(
          (el) =>
            el
              .getAnimations({ subtree: true })
              // A spinner turns for ever: only what comes to an end is waited for.
              .filter((a) => a.effect?.getTiming().iterations !== Infinity)
              .filter((a) => a.playState === 'running' || a.pending).length
        )
        return running === 0 ? 'still' : 'moving'
      },
      { intervals: [50, 100, 100, 150, 200, 250], timeout: 10_000 }
    )
    .toBe('still')
}

/** Asks the page for reduced motion: the sheets stand at their height at once. */
export async function noMotion(root: Root): Promise<void> {
  await pageOf(root).emulateMedia({ reducedMotion: 'reduce' })
}

/** What an amount or a rate says of itself, in words a reader hears: its sign or unit, then `words`. */
export const amountSays = (words: string): RegExp =>
  new RegExp(`^\\S{1,3} ${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
