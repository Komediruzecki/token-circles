/**
 * The one-time-code fields take a paste on a phone: the 2FA step of sign-in and the emailed sign-in
 * code. Reported on an iPhone (Firefox, WebKit): an empty code field showed no Paste callout, so a
 * copied code had to be typed, selected and pasted over.
 *
 * At 390 x 844 with touch, each field is checked for what blocks a long-press paste: at the centre
 * of the field the page hit-tests the input itself (no box drawn over it), it is not
 * user-select: none, not readonly, and its text is 16 px (iOS zooms into anything smaller). A real
 * paste event with "123 456" fills it with the six digits, and the Paste code button fills it
 * from the clipboard.
 *
 * The API is answered in the page (page.route): signed out, and a code request that succeeds. No
 * account and no Worker data are involved.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from './e2e-constants'
import type { Locator, Page } from '@playwright/test'

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
})

/** Signed out, in account mode, with every API call answered here. */
async function signedOut(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('finance_storage_mode', 'self-hosted')
  })
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/auth/email-code/request')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    }
    return route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Not signed in' }),
    })
  })
}

/** What stands between a long-press and the Paste callout, read off the live field. */
async function expectPasteable(field: Locator) {
  const seen = await field.evaluate((input: HTMLInputElement) => {
    const box = input.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    const style = getComputedStyle(input)
    return {
      hitsInput: hit === input || (hit instanceof HTMLLabelElement && hit.control === input),
      hit: hit ? `${hit.tagName.toLowerCase()}.${hit.getAttribute('class') ?? ''}` : 'nothing',
      userSelect: style.userSelect,
      webkitUserSelect: style.webkitUserSelect,
      pointerEvents: style.pointerEvents,
      readOnly: input.readOnly,
      disabled: input.disabled,
      fontSize: parseFloat(style.fontSize),
      maxLength: input.maxLength,
      autocomplete: input.getAttribute('autocomplete'),
      inputMode: input.inputMode,
    }
  })
  const detail = JSON.stringify(seen)
  expect(seen.hitsInput, detail).toBe(true)
  expect(seen.userSelect, detail).not.toBe('none')
  expect(seen.webkitUserSelect, detail).not.toBe('none')
  expect(seen.pointerEvents, detail).not.toBe('none')
  expect(seen.readOnly, detail).toBe(false)
  expect(seen.disabled, detail).toBe(false)
  expect(seen.fontSize, detail).toBeGreaterThanOrEqual(16)
  // -1 is "no maxlength": a pasted "123 456" is not cut to "123 45".
  expect(seen.maxLength, detail).toBe(-1)
  expect(seen.autocomplete, detail).toBe('one-time-code')
  expect(seen.inputMode, detail).toBe('numeric')
}

/** A paste event as the browser sends one, with `text` on the clipboard. */
async function pasteInto(field: Locator, text: string) {
  return field.evaluate((input: HTMLInputElement, pasted) => {
    input.focus()
    const data = new DataTransfer()
    data.setData('text/plain', pasted)
    const event = new ClipboardEvent('paste', {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    })
    input.dispatchEvent(event)
    return { value: input.value, handled: event.defaultPrevented }
  }, text)
}

/** Put `text` on the page's clipboard and press Paste code. */
async function pasteWithButton(page: Page, button: Locator, text: string) {
  await page.evaluate((value) => {
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { readText: () => Promise.resolve(value) },
    })
  }, text)
  await button.click()
}

test.describe('one-time-code fields take a paste, at 390 x 844', () => {
  test.beforeEach(async ({ page }) => {
    await signedOut(page)
  })

  test('the 2FA step of sign-in', async ({ page }) => {
    await page.goto(`${E2E_BASE}/?twofa=1`)
    const field = page.getByTestId('twofa-code')
    await expect(field).toBeVisible({ timeout: 30000 })
    await page.screenshot({ path: test.info().outputPath('twofa-step.png') })
    await expectPasteable(field)

    expect(await pasteInto(field, '123 456')).toEqual({ value: '123456', handled: true })
    await expect(page.getByTestId('twofa-submit')).toBeEnabled()

    await field.fill('')
    await pasteWithButton(page, page.getByTestId('twofa-paste'), '654-321')
    await expect(field).toHaveValue('654321')
    await expect(field).toBeFocused()
  })

  test('the emailed sign-in code', async ({ page }) => {
    await page.goto(`${E2E_BASE}/`)
    await page.getByTestId('emailcode-open').click()
    await page.getByTestId('emailcode-email').fill('someone@example.test')
    await page.getByTestId('emailcode-send').click()
    const field = page.getByTestId('emailcode-code')
    await expect(field).toBeVisible({ timeout: 30000 })
    await expectPasteable(field)

    expect(await pasteInto(field, ' 12 34 56 ')).toEqual({ value: '123456', handled: true })

    await field.fill('')
    await pasteWithButton(page, page.getByTestId('emailcode-paste'), 'Your code is 482913')
    await expect(field).toHaveValue('482913')
  })
})
