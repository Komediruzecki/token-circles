/**
 * The badge rules the badge store loads on demand (core/achievementsStore.ts, badgeRules): the
 * evaluator, and what says a badge was earned. A module of its own so the build makes it a chunk of its own,
 * which the offline shell can name (SHELL_CHUNKS in src/shellChunks.ts); the evaluator itself is
 * shared with Progress and Getting started, and sits in whichever chunk the build puts it in.
 */
export { evaluateAchievements } from './evaluate'
export { sayBadges } from './badgeNews'
