/**
 * What the Worker tells a client when a request fails in a way nobody wrote words for
 * (worker/src/error-response.ts). The app says the same in its own language, of the local-first router
 * and for a 500 that brought no words (FAILURE.onOurSide, frontend/src/core/failures.messages.ts), and
 * failureTexts.test.tsx holds the two together.
 *
 * The error itself goes to the Worker's logs or the browser's console: its text names tables,
 * columns and code, and the person reading it in a toast cannot act on any of it.
 */
export const GENERIC_ERROR = 'Something went wrong on our side. Try again in a moment.';
