/**
 * Words the Worker and the app share about household access.
 *
 * The Worker answers a single-record read on a profile its owner shares with the household as
 * totals only (`household_summary`) with a 403 carrying this message (worker/src/profile.ts). The
 * app recognises the refusal by it and shows its own words instead (frontend/src/core/loadFailure.ts),
 * so the two must not drift: both import it from here.
 */
export const SUMMARY_ONLY_REFUSAL =
  'Summary-only household profiles only expose aggregate totals and charts, not individual records';
