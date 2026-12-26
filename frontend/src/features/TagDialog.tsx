/**
 * Adding a tag, and changing one: a form on a line (components/lineForm). The form, what it checks and what it
 * sends are in tagForm.ts.
 */
import { ChoiceLine, FormDialog, LineForm, LineIcon, TextLine } from '../components/lineForm'
import { WORDS } from '../core/words.messages'
import { colorChoices } from './colorChoices'
import { TAG_DIALOG } from './tagDialog.messages'
import type { JSX } from 'solid-js'
import type { TagForm } from './tagForm'

export default function TagDialog(props: { form: TagForm }): JSX.Element {
  const editing = () => props.form.editing()
  return (
    <FormDialog
      form={props.form}
      title={editing() ? TAG_DIALOG.edit : TAG_DIALOG.add}
      titleId="tag-modal-heading"
      testId="tag-modal"
      noticeTestId="tag-form-notice"
      closeLabel={TAG_DIALOG.close}
      onClose={() => {
        props.form.close()
      }}
      submit={editing() ? WORDS.save : WORDS.add}
      savingLabel={editing() ? undefined : WORDS.adding}
      submitTestId="tag-form-submit"
    >
      <LineForm start={!editing()}>
        <TextLine
          form={props.form}
          name="name"
          label={TAG_DIALOG.name}
          icon={<LineIcon name="name" />}
          look="title"
          testId="tag-form-name"
          value={props.form.values.name}
          onInput={(name) => props.form.set('name', name)}
        />
        <ChoiceLine
          form={props.form}
          name="color"
          label={TAG_DIALOG.color}
          icon={<LineIcon name="color" />}
          look="marks"
          testId="tag-form-color"
          choices={colorChoices(editing()?.color ?? null)}
          value={props.form.values.color.toLowerCase()}
          onInput={(color) => props.form.set('color', color)}
        />
      </LineForm>
    </FormDialog>
  )
}
