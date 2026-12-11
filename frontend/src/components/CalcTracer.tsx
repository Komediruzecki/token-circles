/**
 * CalcTracer — compatibility wrapper graduated into the user-facing TraceDrawer.
 *
 * Calculation tracing is now available to all users across Dashboard and Analytics
 * via TraceDrawer (formula, active data scope, breakdown, top contributors, and
 * deep-linking into filtered Transactions).
 */
import TraceDrawer from './TraceDrawer'
import type { CalcTrace, TraceBreakdownItem, TraceDrawerProps } from './TraceDrawer'

export type { CalcTrace, TraceBreakdownItem }

/** Always enabled now that calculation tracing is graduated to all users. */
export function isCalcTracerEnabled(): boolean {
  return true
}

export default function CalcTracer(props: TraceDrawerProps) {
  return <TraceDrawer trace={props.trace} onClose={props.onClose} />
}
