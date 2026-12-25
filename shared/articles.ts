/**
 * The articles on about.tokencircles.com, in one place and in the site's order: the introduction,
 * then each circle's, from the first one out. Progress lists them all. Some also answer a question a
 * surface raises: Getting started's import step and the next step's, the months on file, a month in
 * the red, the first cushion. The surface names an `ArticleId`; this list turns it into the address,
 * so a renamed article changes here and nowhere else.
 *
 * The site keeps the other half: disjoint-colliders packages/tokencircles/src/pages/articles/, one
 * Markdown file per article, named by the last part of its path below. Its tests pin these files,
 * so renaming one there fails until it is renamed here too.
 *
 * What each is called is in articles.messages.ts.
 *
 * Pure, and used by both runtimes: the frontend links to them, and the Worker's day-2 mail does.
 * Each runtime names the about site it links to: the frontend's VITE_ABOUT_ORIGIN
 * (frontend/src/core/aboutSite.ts) and the Worker's ABOUT_ORIGIN (worker/src/reminders.ts
 * `aboutOrigin`), so dev links to dev's about site. Production's when neither is set.
 */

/** The marketing site, where the articles and the legal pages live: production's. */
export const DEFAULT_ABOUT_ORIGIN = 'https://about.tokencircles.com';

export type ArticleId =
  | 'token-circles'
  | 'bank-year'
  | 'one-month'
  | 'red-month'
  | 'first-cushion'
  | 'debt-or-savings'
  | 'savings-rate'
  | 'optional-work'
  | 'enough';

export interface Article {
  /** Its path on the site, with the trailing slash the site serves it at. */
  path: string;
  /** The site opens it as a lesson, with the article itself one tap away. */
  lesson?: true;
}

export const ARTICLES: Readonly<Record<ArticleId, Article>> = {
  'token-circles': { path: '/articles/what-token-circles-is/' },
  'bank-year': { path: '/articles/getting-a-year-out-of-your-bank/', lesson: true },
  'one-month': { path: '/articles/why-one-month-lies/', lesson: true },
  'red-month': { path: '/articles/a-month-in-the-red/', lesson: true },
  'first-cushion': { path: '/articles/your-first-cushion/', lesson: true },
  'debt-or-savings': { path: '/articles/debt-or-savings-first/', lesson: true },
  'savings-rate': { path: '/articles/what-your-savings-rate-buys/', lesson: true },
  'optional-work': { path: '/articles/when-work-becomes-optional/', lesson: true },
  enough: { path: '/articles/your-number-for-enough/', lesson: true },
};

/** The article's full address, on the about site at `origin`. */
export function articleUrl(id: ArticleId, origin: string = DEFAULT_ABOUT_ORIGIN): string {
  return `${origin}${ARTICLES[id].path}`;
}
