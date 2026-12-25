/**
 * The icons to pick from for a category, under the headings money goes by. They are shown without their
 * names, so one that draws the same as another is offered once.
 *
 * `tag` and `folder` are not offered, though both can be drawn: they are what the app stores while nobody
 * has chosen, and a category with one of them is drawn by its name (isDefaultIcon).
 */
import { iconFromUserValue, iconSvgByKey, isDefaultIcon } from './CategoryIcon'
import { CATEGORY_ICONS } from './categoryIcons.messages'
import type { Choice } from './lineForm'

export const ICON_GROUPS = [
  {
    group: 'home',
    icons: ['home', 'building', 'zap', 'droplet', 'wifi', 'smartphone', 'tool', 'trash'],
  },
  {
    group: 'food',
    icons: ['shopping-cart', 'utensils', 'coffee', 'shoppingbag', 'shirt', 'package', 'gift'],
  },
  { group: 'travel', icons: ['car', 'bus', 'fuel', 'plane', 'map', 'globe'] },
  {
    group: 'health',
    icons: ['heart', 'stethoscope', 'pill', 'dumbbell', 'scissors', 'baby', 'users', 'paw'],
  },
  {
    group: 'leisure',
    icons: ['film', 'tv', 'music', 'gamepad', 'book', 'star', 'smile', 'sun', 'moon'],
  },
  {
    group: 'money',
    icons: [
      'wallet',
      'creditcard',
      'banknote',
      'dollar-sign',
      'piggybank',
      'bank',
      'trending-up',
      'bar-chart-2',
      'target',
      'shield',
      'shield-check',
    ],
  },
  {
    group: 'work',
    icons: ['briefcase', 'monitor', 'file-text', 'pen', 'calendar', 'clock', 'link'],
  },
  {
    group: 'signs',
    icons: [
      'arrow-up',
      'arrow-down',
      'arrow-left',
      'arrow-right',
      'arrow-up-circle',
      'plus-circle',
      'check-circle',
      'alert-circle',
      'more',
    ],
  },
] as const

const OFFERED: readonly string[] = ICON_GROUPS.flatMap(({ icons }) => [...icons])

export const iconChoices = (): Choice[] =>
  ICON_GROUPS.flatMap(({ group, icons }) =>
    icons.map((icon) => ({
      value: icon,
      label: CATEGORY_ICONS.icon(icon),
      group: CATEGORY_ICONS.group(group),
      icon: () => iconSvgByKey(icon),
    }))
  )

/**
 * What a stored icon is among the choices: '' while the name decides, the one that draws the same, or the
 * stored word itself when it draws what is not offered ("food", typed when the icon was a text field).
 */
export function iconChosen(stored: string): string {
  if (isDefaultIcon(stored)) return ''
  const drawn = iconFromUserValue(stored)
  // Nothing to draw it by, so the name decides.
  if (!drawn) return ''
  return OFFERED.find((icon) => iconFromUserValue(icon)?.path === drawn.path) ?? stored
}

/** Whether it stands among the choices. */
export const iconOffered = (icon: string): boolean => icon === '' || OFFERED.includes(icon)
