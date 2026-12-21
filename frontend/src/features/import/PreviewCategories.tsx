/**
 * The categories of an import's rows, before it runs (features/categoryReview): the ones the
 * import could not settle, and the ones it files by itself. On the preview, a bank statement's
 * summary and setup's statement step.
 */
import { CategoryReview } from '../categoryReview/CategoryReview'
import type { ImportFlow } from './importFlow'

export function PreviewCategories(props: {
  flow: ImportFlow
  /** Runs the import; left out, the ticked rows go in as the page's own button sends them. */
  onImport?: () => void
}) {
  const flow = props.flow
  return (
    <CategoryReview
      review={flow.review}
      categories={flow.pickable()}
      usual={flow.filingFacts().usual}
      first={flow.filingFacts().learnedFrom === 0}
      end={{
        label: flow.importAction().label,
        disabled: flow.importAction().disabled,
        run: () => {
          if (props.onImport) props.onImport()
          else void flow.handleImport('selected')
        },
      }}
    />
  )
}
