/**
 * Contact support opens with a button a keyboard reaches. It was an <a> with no href: Tab skipped
 * it, and Enter did nothing, so a keyboard could not ask for help on the sign-in screen, the reset
 * screen, Settings or the Loans dialog.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import SupportContact from '../SupportContact'

let dispose: (() => void) | undefined
let host: HTMLDivElement

afterEach(() => {
  dispose?.()
  host?.remove()
  document.body.innerHTML = ''
})

function mount(node: () => ReturnType<typeof SupportContact>) {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(node, host)
}

const trigger = () =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
    b.textContent?.includes('Contact support')
  )

describe('the Contact support trigger', () => {
  it('is a button in the tab order, not a link with nowhere to go', () => {
    mount(() => <SupportContact />)
    expect(trigger()).toBeDefined()
    expect(trigger()!.type).toBe('button')
    expect(trigger()!.tabIndex).toBe(0)
    expect(host.querySelector('a:not([href])')).toBeNull()
    trigger()!.focus()
    expect(document.activeElement).toBe(trigger())
  })

  it('opens the dialog when pressed', () => {
    mount(() => <SupportContact />)
    trigger()!.click()
    expect(document.getElementById('support-contact-heading')?.textContent).toBe('Contact support')
  })

  it("takes a page's own class in place of its quiet-link look, and its label", () => {
    mount(() => <SupportContact inForm class="ask" label="Tell us about it" />)
    const button = host.querySelector<HTMLButtonElement>('button.ask')!
    expect(button.textContent).toContain('Tell us about it')
    expect(button.getAttribute('style')).toBeNull()
  })
})
