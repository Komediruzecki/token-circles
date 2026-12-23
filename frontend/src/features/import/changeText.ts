import { dayText } from '../../utils/dayText'
import type { EditedLineView, RowEditView } from './importFlow'

/** An amount as the import's findings write one, whatever the source's Currency cell holds. */
export const amountText = (amount: number, currency: string) =>
  `${new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)} ${currency}`

const said: Record<RowEditView['changed'], (line: EditedLineView) => string> = {
  date: (line) => dayText(line.date),
  amount: (line) => amountText(line.amount, line.currency),
  description: (line) => line.description || 'No description',
  account: (line) => line.account || 'No account',
}

/** The one thing that changed in a row, as the app has it and as the sheet says it now. */
export function changeText(edit: RowEditView): { was: string; now: string } {
  return { was: said[edit.changed](edit.was), now: said[edit.changed](edit.line) }
}
