import type { Kind } from '../../../../shared/guidance/kinds'
import type { GroupKey } from './model'

export interface SubItemTemplate {
  key: string
  label: string
  icon: string
}

export interface GroupTemplate {
  key: GroupKey
  label: string
  icon: string
  items: readonly SubItemTemplate[]
}

export const INCOME_ICON = 'briefcase'

export const GROUP_TEMPLATES: readonly GroupTemplate[] = [
  {
    key: 'housing',
    label: 'Housing',
    icon: 'home',
    items: [
      { key: 'housing:rent', label: 'Rent or mortgage', icon: 'home' },
      { key: 'housing:fees', label: 'Building fees', icon: 'building' },
      { key: 'housing:upkeep', label: 'Upkeep and furniture', icon: 'tool' },
    ],
  },
  {
    key: 'food',
    label: 'Food',
    icon: 'utensils',
    items: [
      { key: 'food:groceries', label: 'Groceries', icon: 'shopping-cart' },
      { key: 'food:dining', label: 'Eating out', icon: 'utensils' },
      { key: 'food:coffee', label: 'Coffee and snacks', icon: 'coffee' },
    ],
  },
  {
    key: 'transport',
    label: 'Transport',
    icon: 'car',
    items: [
      { key: 'transport:car', label: 'Car and parking', icon: 'car' },
      { key: 'transport:fuel', label: 'Fuel and charging', icon: 'fuel' },
      { key: 'transport:public', label: 'Public transport', icon: 'bus' },
      { key: 'transport:taxis', label: 'Taxis and ride apps', icon: 'map' },
    ],
  },
  {
    key: 'bills',
    label: 'Bills & subs',
    icon: 'zap',
    items: [
      { key: 'bills:power', label: 'Power and heating', icon: 'zap' },
      { key: 'bills:water', label: 'Water and waste', icon: 'droplet' },
      { key: 'bills:internet', label: 'Internet and phone', icon: 'wifi' },
      { key: 'bills:subs', label: 'Streaming, apps and memberships', icon: 'tv' },
      { key: 'bills:insurance', label: 'Insurance', icon: 'shield' },
    ],
  },
  {
    key: 'health',
    label: 'Health',
    icon: 'heart',
    items: [
      { key: 'health:doctor', label: 'Doctor and dentist', icon: 'stethoscope' },
      { key: 'health:medicine', label: 'Medicine', icon: 'pill' },
      { key: 'health:therapy', label: 'Therapy', icon: 'smile' },
    ],
  },
  {
    key: 'family',
    label: 'Family & giving',
    icon: 'users',
    items: [
      { key: 'family:childcare', label: 'Childcare', icon: 'baby' },
      { key: 'family:school', label: 'School and courses', icon: 'book' },
      { key: 'family:support', label: 'Money to family', icon: 'users' },
      { key: 'family:gifts', label: 'Gifts and donations', icon: 'gift' },
    ],
  },
  {
    key: 'lifestyle',
    label: 'Lifestyle',
    icon: 'shoppingbag',
    items: [
      { key: 'lifestyle:clothes', label: 'Clothes and shopping', icon: 'shoppingbag' },
      { key: 'lifestyle:electronics', label: 'Electronics', icon: 'monitor' },
      { key: 'lifestyle:care', label: 'Hair and beauty', icon: 'scissors' },
      { key: 'lifestyle:out', label: 'Going out', icon: 'film' },
      { key: 'lifestyle:hobbies', label: 'Hobbies and games', icon: 'gamepad' },
      { key: 'lifestyle:gym', label: 'Gym and sport', icon: 'dumbbell' },
      { key: 'lifestyle:travel', label: 'Travel', icon: 'plane' },
    ],
  },
  {
    key: 'loans',
    label: 'Loans & taxes',
    icon: 'creditcard',
    items: [
      { key: 'loans:debt', label: 'Loans and credit cards', icon: 'creditcard' },
      { key: 'loans:taxes', label: 'Taxes and fees', icon: 'file-text' },
    ],
  },
  {
    key: 'other',
    label: 'Other',
    icon: 'more-horizontal',
    items: [
      { key: 'other:pets', label: 'Pets', icon: 'paw' },
      { key: 'other:misc', label: 'Anything else', icon: 'more-horizontal' },
    ],
  },
]

export const GROUP_OF_KIND: Record<Kind, GroupKey> = {
  housing: 'housing',
  groceries: 'food',
  eating_out: 'food',
  transport: 'transport',
  utilities: 'bills',
  subscriptions: 'bills',
  insurance: 'bills',
  health: 'health',
  childcare: 'family',
  gifts: 'family',
  shopping: 'lifestyle',
  leisure: 'lifestyle',
  debt: 'loans',
  taxes: 'loans',
  other: 'other',
}

export const GROUP_TEMPLATE_BY_KEY: Readonly<Record<GroupKey, GroupTemplate>> = Object.fromEntries(
  GROUP_TEMPLATES.map((t) => [t.key, t])
) as Record<GroupKey, GroupTemplate>
