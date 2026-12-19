/**
 * A kit form says when it holds input the person has not saved (core/unsavedInput.ts): from its
 * first change until it saves, resets or goes, and only while a field of it is on the page (round 3
 * of #894: a dialog closed without a reset shows nothing that could be lost). Start-up's reload
 * waits for none to (startAgain.ts).
 */
import { createRoot } from 'solid-js'
import { describe, expect, it } from 'vitest'
import { formsHoldInput } from '../../../core/unsavedInput'
import { createForm } from '../createForm'

function withForm(send: () => Promise<unknown> = async () => 'saved') {
  return createRoot((dispose) => ({
    form: createForm<{ name: string }>({
      initial: { name: '' },
      send,
      failure: "Couldn't save this. Try again.",
    }),
    dispose,
  }))
}

describe('a form holding unsaved input', () => {
  it('holds it from its first change until it resets', () => {
    const { form, dispose } = withForm()
    form.register('name', 'sample-name')
    expect(formsHoldInput()).toBe(false)
    form.set('name', 'Sample rent')
    expect(formsHoldInput()).toBe(true)
    form.reset()
    expect(formsHoldInput()).toBe(false)
    dispose()
  })

  it('holds nothing once it saved', async () => {
    const { form, dispose } = withForm()
    form.register('name', 'sample-name')
    form.set('name', 'Sample rent')
    await form.submit()
    expect(formsHoldInput()).toBe(false)
    dispose()
  })

  it('holds nothing once it is gone', () => {
    const { form, dispose } = withForm()
    form.register('name', 'sample-name')
    form.set('name', 'Sample rent')
    dispose()
    expect(formsHoldInput()).toBe(false)
  })

  it('still holds it when the save failed', async () => {
    const { form, dispose } = withForm(async () => {
      throw new Error('no answer')
    })
    form.register('name', 'sample-name')
    form.set('name', 'Sample rent')
    await form.submit()
    expect(formsHoldInput()).toBe(true)
    dispose()
  })

  it('holds nothing once its fields leave the page, though nothing was reset', () => {
    const { form, dispose } = withForm()
    const unregister = form.register('name', 'sample-name')
    form.set('name', 'Sample rent')
    expect(formsHoldInput()).toBe(true)
    unregister()
    expect(formsHoldInput()).toBe(false)
    dispose()
  })
})
