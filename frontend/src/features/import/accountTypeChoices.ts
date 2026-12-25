/**
 * The types an import can make a new account as, as the Import page's chooser names them
 * (ImportMappingStep.tsx). Setup asks with the same choices for the accounts a YNAB Register file
 * names that start below zero (components/onboarding/FirstImport.tsx).
 */
import { TYPE_CHOICES } from './accountTypeChoices.messages'

export const IMPORT_ACCOUNT_TYPES = (['giro', 'savings', 'ib', 'cash', 'credit'] as const).map(
  (value) => ({
    value,
    get label() {
      return TYPE_CHOICES.type(value)
    },
  })
)

export type ImportAccountType = (typeof IMPORT_ACCOUNT_TYPES)[number]['value']
