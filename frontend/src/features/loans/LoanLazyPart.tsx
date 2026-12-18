/**
 * Where a loan payment part that loads on demand is drawn (LoanPaymentAction, the bill editor's
 * BillEditorLoanRow). Their chunks come with the install (SHELL_CHUNKS in shellChunks.ts); this
 * is for the time one does not load anyway, offline after an update for one.
 *
 * - While the part loads, a placeholder of the host's class holds its place, so what is below it
 *   does not move when it arrives.
 * - A chunk that does not load is handed to core/bootRecovery.ts for its one reload to the
 *   current build, and the part draws nothing: the page around it stays. A page boundary would
 *   rethrow it, and offline the root crash screen would take the app's place.
 * - Any other error goes on unchanged.
 */
import { ErrorBoundary, Suspense } from 'solid-js'
import { isChunkLoadError, recoverFromChunkError } from '../../core/bootRecovery'
import type { JSX } from 'solid-js'

export function LoanLazyPart(props: { placeholder?: string; children: JSX.Element }) {
  return (
    <ErrorBoundary
      fallback={(err: unknown) => {
        recoverFromChunkError(err)
        if (!isChunkLoadError(err)) throw err
        return null
      }}
    >
      <Suspense
        fallback={
          props.placeholder ? (
            <span
              class={props.placeholder}
              data-test-id="loan-lazy-placeholder"
              aria-hidden="true"
            />
          ) : undefined
        }
      >
        {props.children}
      </Suspense>
    </ErrorBoundary>
  )
}
