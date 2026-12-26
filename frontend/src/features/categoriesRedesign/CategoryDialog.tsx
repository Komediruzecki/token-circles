/**
 * Adding a category, and changing one: a form on a line (components/lineForm). The form, what it checks and
 * what it sends are in categoryForm.ts.
 *
 * Its name is all it asks for. The icon and the kind follow the name as it is typed, until another is
 * picked, and what few categories need waits under the line.
 */
import { Show } from 'solid-js'
import { DEFAULT_CATEGORY_COLOR } from '../../../../shared/categorySchema'
import { KIND_LABELS, kindForName, KINDS, readKind } from '../../../../shared/guidance/kinds'
import { getCategorySvg, iconSvgByKey } from '../../components/CategoryIcon'
import { iconChoices, iconChosen, iconOffered } from '../../components/categoryIcons'
import {
  ChoiceLine,
  FormDialog,
  KindTrack,
  LineForm,
  LineIcon,
  SwitchLine,
  TextLine,
} from '../../components/lineForm'
import { MENU_ICONS } from '../../components/menuIcon'
import ProfileOwnerBadge from '../../components/ProfileOwnerBadge'
import SheetMenu from '../../components/SheetMenu'
import { ownColour } from '../../core/categoryColour'
import { showConfirm } from '../../core/confirmStore'
import { WORDS } from '../../core/words.messages'
import { colorChoices } from '../colorChoices'
import { COLORS } from '../colorChoices.messages'
import { CATEGORY_DIALOG } from './categoryDialog.messages'
import type { JSX } from 'solid-js'
import type { Kind } from '../../../../shared/guidance/kinds'
import type { Choice, MoreLine } from '../../components/lineForm'
import type { CategoryForm, CategoryFormValues, EditableCategory } from '../categoryForm'

/** A kind's icon: the one its own categories are drawn with. */
const KIND_ICONS: Readonly<Record<Kind, string>> = {
  housing: 'home',
  utilities: 'zap',
  groceries: 'shopping-cart',
  eating_out: 'utensils',
  transport: 'car',
  health: 'heart',
  insurance: 'shield',
  childcare: 'baby',
  debt: 'creditcard',
  subscriptions: 'calendar',
  shopping: 'shoppingbag',
  leisure: 'film',
  gifts: 'gift',
  taxes: 'file-text',
  other: 'more',
}

export default function CategoryDialog(props: {
  form: CategoryForm
  /** The one being changed, or null for a new one. */
  editing: EditableCategory | null
  /** Whose it is, said beside the title: with categories of several profiles on the page. */
  owner?: number
  onClose: () => void
  onDelete: (category: EditableCategory) => Promise<void>
}): JSX.Element {
  const values = () => props.form.values

  // ---- its icon ----
  const icon = () => iconChosen(values().icon)
  const icons = (): Choice[] => [
    {
      value: '',
      label: CATEGORY_DIALOG.iconFromName,
      icon: () => getCategorySvg(values().name, 22),
    },
    ...(iconOffered(icon())
      ? []
      : [
          {
            value: icon(),
            label: CATEGORY_DIALOG.iconItHas,
            icon: () => getCategorySvg(values().name, 22, icon()),
          },
        ]),
    ...iconChoices(),
  ]

  // ---- its color ----
  /** The color as it is stored, or null for what the app gave it, which counts as none. */
  const picked = (stored: string | undefined) =>
    stored === undefined || ownColour(stored) === null ? null : stored.toLowerCase()
  const color = () => picked(values().color) ?? DEFAULT_CATEGORY_COLOR
  const colors = (): Choice[] => [
    { value: DEFAULT_CATEGORY_COLOR, label: COLORS.none },
    ...colorChoices(picked(props.editing?.color)),
  ]

  // ---- its kind ----
  const guessedFromName = () => kindForName(values().name) === props.form.guessed()
  const guess = () => {
    const kind = props.form.guessed()
    if (kind === null) return CATEGORY_DIALOG.noKind
    return guessedFromName()
      ? CATEGORY_DIALOG.kindFromName({ kind: KIND_LABELS[kind] })
      : CATEGORY_DIALOG.kindFromParent({ kind: KIND_LABELS[kind] })
  }
  const kinds = (): Choice[] => {
    const guessed = props.form.guessed()
    return [
      {
        value: '',
        label: guess(),
        icon: guessed === null ? undefined : () => iconSvgByKey(KIND_ICONS[guessed]),
      },
      ...KINDS.map((kind) => ({
        value: kind,
        label: KIND_LABELS[kind],
        icon: () => iconSvgByKey(KIND_ICONS[kind]),
      })),
    ]
  }
  const kindInfo = () => {
    if (readKind(values().kind)) return CATEGORY_DIALOG.kindInfo
    if (props.form.guessed() === null) return CATEGORY_DIALOG.kindInfoNone
    return guessedFromName() ? CATEGORY_DIALOG.kindInfoName : CATEGORY_DIALOG.kindInfoParent
  }
  /** What "Needed every month" means, and while it follows the kind, why it is on or off. */
  const neededInfo = () => {
    if (!props.form.essentialFollows()) return CATEGORY_DIALOG.neededInfo
    const kind = readKind(values().kind) ?? props.form.guessed()
    if (kind === null) return CATEGORY_DIALOG.neededNoKind
    return values().essential
      ? CATEGORY_DIALOG.neededOn({ kind: KIND_LABELS[kind] })
      : CATEGORY_DIALOG.neededOff({ kind: KIND_LABELS[kind] })
  }

  // ---- what few of them need ----
  const more = (): MoreLine[] => [
    {
      name: 'holds_loans',
      label: CATEGORY_DIALOG.addLoans,
      filled: () => values().holds_loans,
      onAdd: () => {
        props.form.chooseHoldsLoans(true)
      },
      draw: () => (
        <SwitchLine
          name="holds_loans"
          label={CATEGORY_DIALOG.loans}
          icon={<LineIcon name="exchange" />}
          info={CATEGORY_DIALOG.loansInfo}
          testId="category-holds-loans"
          infoTestId="category-holds-loans-info"
          on={values().holds_loans}
          onChange={props.form.chooseHoldsLoans}
        />
      ),
    },
    // Money lent or borrowed never counts, so there it is not asked.
    ...(values().holds_loans
      ? []
      : [
          {
            name: 'exclude_from_totals',
            label: CATEGORY_DIALOG.addExcluded,
            filled: () => values().exclude_from_totals,
            onAdd: () => {
              props.form.set('exclude_from_totals', true)
            },
            draw: () => (
              <SwitchLine
                name="exclude_from_totals"
                label={CATEGORY_DIALOG.excluded}
                icon={<LineIcon name="none" />}
                info={CATEGORY_DIALOG.excludedInfo}
                testId="category-exclude-from-totals"
                infoTestId="category-exclude-info"
                on={values().exclude_from_totals}
                onChange={(on) => props.form.set('exclude_from_totals', on)}
              />
            ),
          },
        ]),
  ]

  const askToDelete = async (category: EditableCategory) => {
    const sure = await showConfirm(
      category.holds_loans ? CATEGORY_DIALOG.deleteInfoLoans : CATEGORY_DIALOG.deleteInfo,
      {
        title: CATEGORY_DIALOG.deleteThis({ name: category.name }),
        confirmText: CATEGORY_DIALOG.delete,
        danger: true,
      }
    )
    if (sure) await props.onDelete(category)
  }

  return (
    <FormDialog
      form={props.form}
      title={props.editing ? CATEGORY_DIALOG.edit : CATEGORY_DIALOG.add}
      titleId="category-modal-heading"
      titleTestId="category-modal-title"
      testId="category-modal"
      overlayTestId="category-modal-overlay"
      noticeTestId="category-form-notice"
      closeLabel={CATEGORY_DIALOG.close}
      steady
      beside={
        <Show when={props.owner}>
          {(profile) => <ProfileOwnerBadge profileId={profile()} testId="category-modal-owner" />}
        </Show>
      }
      menu={
        <Show when={props.editing}>
          {(category) => (
            <SheetMenu
              label={CATEGORY_DIALOG.more({ name: category().name })}
              testId="category-more"
              items={[
                {
                  label: CATEGORY_DIALOG.delete,
                  icon: MENU_ICONS.delete,
                  danger: true,
                  testId: 'delete-category-btn',
                  onSelect: () => void askToDelete(category()),
                },
              ]}
            />
          )}
        </Show>
      }
      onClose={props.onClose}
      submit={props.editing ? WORDS.save : WORDS.add}
      savingLabel={props.editing ? undefined : WORDS.adding}
      submitTestId="category-form-submit"
    >
      <KindTrack
        form={props.form}
        name="type"
        label={CATEGORY_DIALOG.type}
        testId="category-form-type"
        kinds={[
          { value: 'expense', label: CATEGORY_DIALOG.expense },
          { value: 'income', label: CATEGORY_DIALOG.income },
        ]}
        value={values().type}
        onChoose={(type: CategoryFormValues['type']) => {
          props.form.set('type', type)
        }}
      />
      <LineForm start={!props.editing} more={more()}>
        <TextLine
          form={props.form}
          name="name"
          label={CATEGORY_DIALOG.name}
          icon={<LineIcon name="name" />}
          look="title"
          testId="category-form-name"
          value={values().name}
          onInput={props.form.setName}
        />
        <ChoiceLine
          form={props.form}
          name="icon"
          label={CATEGORY_DIALOG.icon}
          icon={<LineIcon name="category" />}
          look="marks"
          required={false}
          testId="category-form-icon"
          choices={icons()}
          value={icon()}
          onInput={(value) => props.form.set('icon', value)}
        />
        <ChoiceLine
          form={props.form}
          name="color"
          label={CATEGORY_DIALOG.color}
          icon={<LineIcon name="color" />}
          look="marks"
          required={false}
          testId="category-form-color"
          choices={colors()}
          value={color()}
          onInput={(value) => props.form.set('color', value)}
        />
        <Show when={values().type === 'expense'}>
          <ChoiceLine
            form={props.form}
            name="kind"
            label={CATEGORY_DIALOG.kind}
            icon={<LineIcon name="category" />}
            look="rounds"
            required={false}
            info={kindInfo()}
            infoTestId="category-kind-info"
            testId="category-kind"
            choices={kinds()}
            value={values().kind}
            onInput={props.form.chooseKind}
          />
          <SwitchLine
            name="essential"
            label={CATEGORY_DIALOG.needed}
            icon={<LineIcon name="repeat" />}
            info={neededInfo()}
            infoTestId="category-essential-info"
            testId="category-essential"
            on={values().essential}
            onChange={props.form.chooseEssential}
          />
        </Show>
      </LineForm>
    </FormDialog>
  )
}
