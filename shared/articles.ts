/**
 * The articles on about.tokencircles.com that the app links to, in one place. Each answers a
 * question a surface raises: Getting started's import step and the next step's, the months on
 * file, a month in the red, the first cushion. The surface names an `ArticleId`; this list turns
 * it into the address, so a renamed article changes here and nowhere else. Progress lists them all,
 * in the order below, which is the site's.
 *
 * The site keeps the other half: disjoint-colliders packages/tokencircles/src/pages/articles/, one
 * Markdown file per article, named by the last part of its path below. Its tests pin these files,
 * so renaming one there fails until it is renamed here too.
 *
 * Pure, and used by both runtimes: the frontend links to them, and the Worker's day-2 mail does.
 * Each runtime names the about site it links to: the frontend's VITE_ABOUT_ORIGIN
 * (frontend/src/core/aboutSite.ts) and the Worker's ABOUT_ORIGIN (worker/src/reminders.ts
 * `aboutOrigin`), so dev links to dev's about site. Production's when neither is set.
 */

/** The marketing site, where the articles and the legal pages live: production's. */
export const DEFAULT_ABOUT_ORIGIN = 'https://about.tokencircles.com';

export type ArticleId = 'token-circles' | 'bank-year' | 'one-month' | 'first-cushion';

export interface Article {
  /** The article's headline, as the site shows it and a link to it reads. */
  title: string;
  /** Its path on the site, with the trailing slash the site serves it at. */
  path: string;
  /** The site opens it as a lesson, with the article itself one tap away. */
  lesson?: true;
}

export const ARTICLES: Readonly<Record<ArticleId, Article>> = {
  'token-circles': {
    title: 'What Token Circles is',
    path: '/articles/what-token-circles-is/',
  },
  'bank-year': {
    title: 'Getting a year out of your bank',
    path: '/articles/getting-a-year-out-of-your-bank/',
    lesson: true,
  },
  'one-month': {
    title: 'Why one month lies',
    path: '/articles/why-one-month-lies/',
    lesson: true,
  },
  'first-cushion': {
    title: 'Your first cushion',
    path: '/articles/your-first-cushion/',
    lesson: true,
  },
};

/** The article's full address, on the about site at `origin`. */
export function articleUrl(id: ArticleId, origin: string = DEFAULT_ABOUT_ORIGIN): string {
  return `${origin}${ARTICLES[id].path}`;
}
