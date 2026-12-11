/**
 * A page's title is the page's h1 with the redesign gate open, and today's h2, attribute for
 * attribute, with it closed (components/PageTitle.tsx). Dashboard, Counterparties and Tags title
 * themselves with it: the old sidebar's wordmark was their h1, and the Orbit rail has none.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PageTitle from '../PageTitle'

const gate = vi.hoisted(() => ({ open: false }))
vi.mock('../../core/redesignGate', () => ({ redesignShown: () => gate.open }))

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
  it('stays the h2 it was with the gate closed, with nothing added', () => {
    gate.open = false
    expect(html(() => <PageTitle>Dashboard</PageTitle>)).toBe('<h2>Dashboard</h2>')
    expect(html(() => <PageTitle data-tour="tags-header">Tags</PageTitle>)).toBe(
      '<h2 data-tour="tags-header">Tags</h2>'
    )
  })

  it("is the page's h1 with the gate open, keeping its tour anchor", () => {
    gate.open = true
    expect(html(() => <PageTitle>Dashboard</PageTitle>)).toBe('<h1>Dashboard</h1>')
    expect(
      html(() => <PageTitle data-tour="counterparties-header">Counterparties</PageTitle>)
    ).toBe('<h1 data-tour="counterparties-header">Counterparties</h1>')
  })
})
