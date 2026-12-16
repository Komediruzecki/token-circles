/**
 * The release this Worker was built from.
 *
 * deploy-worker.yml stamps it at build time: `wrangler deploy --define __WORKER_VERSION__:"…"
 * --define __WORKER_GIT_SHA__:"…"`, and esbuild writes the two strings into the bundle. /api/health
 * reports them, so the deploy, or anyone with curl, can tell which build is answering. A build that
 * was not stamped (wrangler dev, a local deploy) reports null for both.
 *
 * Being in the bundle rather than in a dashboard variable means the stamp cannot be edited apart from
 * the code it describes, and `wrangler rollback` brings back the old version's stamp with its code.
 */
declare const __WORKER_VERSION__: string | undefined;
declare const __WORKER_GIT_SHA__: string | undefined;

export const WORKER_BUILD: { readonly version: string | null; readonly gitSha: string | null } = {
  version: typeof __WORKER_VERSION__ === 'string' ? __WORKER_VERSION__ : null,
  gitSha: typeof __WORKER_GIT_SHA__ === 'string' ? __WORKER_GIT_SHA__ : null,
};
