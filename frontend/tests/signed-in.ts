/**
 * Logout is how the sign-in specs prove who is signed in. The old sidebar shows it under the
 * profile menu whenever someone is; the redesign's Orbit rail keeps it in the household popover,
 * which is rendered only while open. These helpers open that popover when the rail is on screen and
 * leave it closed again, so every assertion means the same thing with either navigation: a Logout
 * that is there to press, or none.
 */
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

const logout = (page: Page) => page.getByRole('button', { name: 'Logout' })
const chip = (page: Page) => page.getByTestId('profile-dropdown-btn')
const popover = (page: Page) => page.locator('#rail-household')

/** The Orbit rail's household chip is on screen (the redesign gate is open, wider than a phone). */
async function railChip(page: Page): Promise<boolean> {
  return page
    .evaluate(() =>
      Boolean(
        document.querySelector(
          '[data-test-id="app-shell"][data-rail] [data-test-id="profile-dropdown-btn"]'
        )
      )
    )
    .catch(() => false)
}

async function openHousehold(page: Page): Promise<void> {
  if ((await chip(page).getAttribute('aria-expanded')) !== 'true') await chip(page).click()
  await expect(popover(page)).toBeVisible()
}

async function closeHousehold(page: Page): Promise<void> {
  if ((await popover(page).count()) === 0) return
  // Escape from inside it, where focus went when it opened; the chip again otherwise.
  const inside = await page.evaluate(() =>
    Boolean(document.activeElement?.closest('#rail-household'))
  )
  if (inside) await page.keyboard.press('Escape')
  else await chip(page).click()
  await expect(popover(page)).toHaveCount(0)
}

/** Someone is signed in: Logout is there to press. Waits up to `timeout` for the app to say so. */
export async function expectSignedIn(page: Page, timeout = 30_000): Promise<void> {
  await expect(async () => {
    if (await railChip(page)) await openHousehold(page)
    await expect(logout(page)).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout })
  if (await railChip(page)) await closeHousehold(page)
}

/** No one is signed in to the app on screen: no Logout, even inside the household popover. */
export async function expectNoLogout(page: Page): Promise<void> {
  if (await railChip(page)) {
    await openHousehold(page)
    await expect(logout(page)).toHaveCount(0)
    await closeHousehold(page)
  } else {
    await expect(logout(page)).toHaveCount(0)
  }
}

/** Press Logout, from the household popover when the rail is on screen. */
export async function clickLogout(page: Page): Promise<void> {
  if (await railChip(page)) await openHousehold(page)
  await logout(page).click()
}
