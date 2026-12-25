import { formatAmount } from '../../../../shared/i18n/format'
import { dayText } from '../../utils/dayText'
import { IMPORT_FLOW } from './importFlow.messages'
import type { EditedLineView, RowEditView } from './importFlow'

/** An amount as the import's findings write one, whatever the source's Currency cell holds. */
export const amountText = (amount: number, currency: string) =>
  `${formatAmount(amount)} ${currency}`

const said: Record<RowEditView['changed'], (line: EditedLineView) => string> = {
  date: (line) => dayText(line.date),
  amount: (line) => amountText(line.amount, line.currency),
  description: (line) => line.description || IMPORT_FLOW.noDescription,
  account: (line) => line.account || IMPORT_FLOW.noAccount,
}

/** The one thing that changed in a row, as the app has it and as the sheet says it now. */
export function changeText(edit: RowEditView): { was: string; now: string } {
  return { was: said[edit.changed](edit.was), now: said[edit.changed](edit.line) }
}
