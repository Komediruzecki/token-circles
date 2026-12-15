/**
 * PageTitle renders the page's h1 while preserving its tour anchor and class.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import PageTitle from '../PageTitle'

const disposers: (() => void)[] = []
afterEach(() => {
  while (disposers.length) disposers.pop()?.()
  document.body.innerHTML = ''
})

function html(view: () => ReturnType<typeof PageTitle>): string {
  const host = document.createElement('div')
  document.body.append(host)
  disposers.push(render(view, host))
  return host.innerHTML
}

describe('a page title', () => {
  it("renders the page's h1 and keeps its tour anchor", () => {
    expect(html(() => <PageTitle>Dashboard</PageTitle>)).toBe('<h1>Dashboard</h1>')
    expect(
      html(() => <PageTitle data-tour="counterparties-header">Counterparties</PageTitle>)
    ).toBe('<h1 data-tour="counterparties-header">Counterparties</h1>')
  })
})
