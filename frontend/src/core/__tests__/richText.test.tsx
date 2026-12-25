/** A sentence with an element in it is one text, and the element goes where the text has its place. */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineCopy } from '../../../../shared/i18n/copy'
import { openLanguage } from '../language'
import { slots, withSlots } from '../richText'

const COPY = /* @__PURE__ */ defineCopy('i18n:rich-text-test', {
  sent: 'We sent a link to {email}. It works for {minutes} minutes.',
  fine: 'You accept the {terms} and the {privacy}.',
  turned: 'The {privacy} and the {terms}, accepted.',
  shared: '{name} is shared with {people}.',
} as const)

let host: HTMLParagraphElement
let dispose: (() => void) | undefined

beforeEach(() => {
  host = document.createElement('p')
  document.body.append(host)
})
afterEach(async () => {
  dispose?.()
  dispose = undefined
  host.remove()
  await openLanguage('en')
})

describe('a sentence with an element in it', () => {
  it('leaves a slot in its place, marked, and fills the others', () => {
    expect(COPY.sent({ ...slots('email'), minutes: 10 })).toBe(
      'We sent a link to \u2060{email}. It works for 10 minutes.'
    )
  })

  it("reads no place in what a person typed, also when it is a slot's name in braces", () => {
    const drawn = withSlots(COPY.shared({ ...slots('people'), name: 'My {people} flat' }), {
      people: () => 'Ana and Ivan',
    })
    expect(drawn).toEqual(['My {people} flat is shared with ', 'Ana and Ivan', '.'])
  })

  it('draws the element where the text has its place, between plain words', () => {
    dispose = render(
      () =>
        withSlots(COPY.sent({ ...slots('email'), minutes: 10 }), {
          email: () => <strong>ana@example.com</strong>,
        }),
      host
    )
    expect(host.textContent).toBe('We sent a link to ana@example.com. It works for 10 minutes.')
    expect(host.querySelector('strong')?.textContent).toBe('ana@example.com')
    expect([...host.childNodes].map((node) => node.nodeName)).toEqual(['#text', 'STRONG', '#text'])
  })

  it('draws two of them in the order the text has', () => {
    const drawn = withSlots(COPY.turned(slots('terms', 'privacy')), {
      terms: () => 'Terms',
      privacy: () => 'Privacy Policy',
    })
    expect(drawn).toEqual(['The ', 'Privacy Policy', ' and the ', 'Terms', ', accepted.'])
  })

  it('leaves a slot it has nothing for, and never reads one in what it draws', () => {
    const drawn = withSlots(COPY.fine(slots('terms', 'privacy')), {
      terms: () => 'terms of {privacy}',
    })
    expect(drawn).toEqual(['You accept the ', 'terms of {privacy}', ' and the \u2060{privacy}.'])
  })

  it('follows a change of language, with one pair of brackets around the whole sentence', async () => {
    dispose = render(
      () => (
        <span>
          {withSlots(COPY.fine(slots('terms', 'privacy')), {
            terms: () => <a href="#terms">T</a>,
            privacy: () => <a href="#privacy">P</a>,
          })}
        </span>
      ),
      host
    )
    expect(host.textContent).toBe('You accept the T and the P.')
    await openLanguage('en-XA')
    expect(host.textContent).toMatch(/^⟦[^⟦⟧]*⟧$/u)
    expect([...host.querySelectorAll('a')].map((link) => link.textContent)).toEqual(['T', 'P'])
  })
})
