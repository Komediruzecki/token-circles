/**
 * "Add a sheet" on the Import page: a form on a line (components/lineForm). What it checks and what it sends
 * are in sheetSourceForm.ts. It asks for the link; a sheet needs no name, and is called by its tab without one.
 */
import { FormDialog, LineForm, LineIcon, TextLine } from '../../components/lineForm'
import { WORDS } from '../../core/words.messages'
import { SOURCES } from './connectedSources.messages'
import type { JSX } from 'solid-js'
import type { Form } from '../../components/form'
import type { SheetSourceValues } from './sheetSourceForm'

export default function SheetSourceDialog(props: {
  form: Form<SheetSourceValues>
  onClose: () => void
  /** The button that opened it: Safari gives a pressed button no focus to go back to. */
  returnTo: () => HTMLElement | undefined
}): JSX.Element {
  return (
    <FormDialog
      form={props.form}
      title={SOURCES.add}
      titleId="source-add-title"
      testId="source-add-form"
      noticeTestId="source-add-notice"
      closeLabel={WORDS.close}
      cancelTestId="source-cancel"
      onClose={props.onClose}
      submit={WORDS.add}
      savingLabel={WORDS.adding}
      submitTestId="source-save"
      returnTo={() => props.returnTo()}
    >
      <LineForm start>
        <TextLine
          form={props.form}
          name="url"
          label={SOURCES.link}
          icon={<LineIcon name="link" />}
          type="url"
          inputmode="url"
          autocomplete="off"
          info={SOURCES.info}
          infoTestId="source-link-info"
          testId="source-url-input"
          value={props.form.values.url}
          onInput={(url) => props.form.set('url', url)}
        />
        <TextLine
          form={props.form}
          name="label"
          label={SOURCES.name}
          icon={<LineIcon name="name" />}
          optional
          testId="source-label-input"
          value={props.form.values.label}
          onInput={(label) => props.form.set('label', label)}
        />
      </LineForm>
    </FormDialog>
  )
}
