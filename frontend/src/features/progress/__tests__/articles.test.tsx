/**
 * Articles, the last part of Progress: every article on the about site (shared/articles.ts), in the
 * site's order. Elsewhere the app links one where it answers something, and that link goes once the
 * step or the month it stood under is done.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ARTICLES, articleUrl } from '../../../../../shared/articles'
import ArticlesPart from '../ArticlesPart'
import type { ArticleId } from '../../../../../shared/articles'

let host: HTMLDivElement
let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  host?.remove()
  vi.unstubAllEnvs()
})

const rows = (): HTMLAnchorElement[] => {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <ArticlesPart />, host)
  return [...host.querySelectorAll<HTMLAnchorElement>('a')]
}

describe('Articles on Progress', () => {
  it('lists every article by its title, and says which are lessons', () => {
    expect(rows().map((a) => a.textContent)).toEqual([
      'What Token Circles is (opens in a new tab)',
      'Getting a year out of your bank Lesson (opens in a new tab)',
      'Why one month lies Lesson (opens in a new tab)',
      'A month in the red Lesson (opens in a new tab)',
      'Your first cushion Lesson (opens in a new tab)',
      'Debt or savings first Lesson (opens in a new tab)',
      'What your savings rate buys Lesson (opens in a new tab)',
      'When work becomes optional Lesson (opens in a new tab)',
      'Your number for enough Lesson (opens in a new tab)',
    ])
    expect(host.querySelector('h2')!.textContent).toBe('Articles')
  })

  it('opens each in a new tab, so Progress stays where it was', () => {
    const ids = Object.keys(ARTICLES) as ArticleId[]
    expect(rows().map((a) => [a.getAttribute('href'), a.target, a.rel])).toEqual(
      ids.map((id) => [articleUrl(id), '_blank', 'noopener noreferrer'])
    )
  })

  it('opens them on the about site the build names, so dev links to dev', () => {
    vi.stubEnv('VITE_ABOUT_ORIGIN', 'https://about.example.test')
    for (const a of rows()) expect(a.href).toMatch(/^https:\/\/about\.example\.test\/articles\//)
  })
})
