/**
 * The sidebar's labels while it changes its form. Collapsed, a token's label is a pill fixed to the
 * window beside its disc, and one that nobody has pointed at yet has no place there. They fade out
 * as the sidebar collapses, so without a place they all did it over the logo.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless } from './test-helpers'

test.use({ viewport: { width: 1280, height: 900 } })

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`a collapsing sidebar draws no label over its logo, motion: ${reducedMotion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion })
    await gotoServerless(page, 'budgets', 'budgets-header')
    await page.getByRole('button', { name: 'Keep the sidebar open' }).click()
    const collapse = page.getByRole('button', { name: 'Collapse the sidebar' })
    await expect(collapse).toBeVisible()

    /** Every label drawn over the logo's row, frame by frame, from the press until they are gone. */
    const seen = page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const labels = new Set<string>()
          const rail = document.querySelector<HTMLElement>('[data-layout]')!
          const start = performance.now()
          const look = () => {
            if (rail.dataset.layout === 'rail') {
              for (const el of rail.querySelectorAll<HTMLElement>('a > span, button > span')) {
                const style = getComputedStyle(el)
                const { top, bottom } = el.getBoundingClientRect()
                const drawn = style.position === 'fixed' && Number(style.opacity) > 0.02
                if (drawn && top < 40 && bottom > 0) labels.add(el.textContent.trim())
              }
            }
            if (performance.now() - start < 1500) requestAnimationFrame(look)
            else resolve([...labels])
          }
          requestAnimationFrame(look)
        })
    )
    await collapse.click()
    await expect(page.getByRole('button', { name: 'Keep the sidebar open' })).toBeVisible()
    expect(await seen).toEqual([])
  })
}
