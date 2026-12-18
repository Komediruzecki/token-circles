/**
 * register — put the worker on the page, and route its updates to the user.
 *
 * The worker serves the app from a precache, one build at a time. That makes this module the only
 * way a visitor moves to a newer build, so the prompt it raises has to mean something: it appears
 * when the page really is running code the origin has replaced, and not otherwise.
 *
 * Three things feed it.
 *
 *   a waiting worker   the normal case — a deploy landed, the new worker installed, and it is
 *                      holding until the page agrees.
 *   its build id       asked over a MessageChannel before prompting. A worker built from the
 *                      commit the page is already running has nothing to announce, so it is
 *                      adopted silently.
 *   a stale-build      posted by the worker when a request proves the origin no longer serves
 *   notice             this build. Worth an update check immediately rather than at the next
 *                      periodic one.
 *
 * Nothing here reloads on its own. The worker refuses to skipWaiting, this module hands the
 * decision to the caller, and only an accepted prompt triggers the single reload that swaps both
 * halves at once.
 */
import {
  BUILD_ID_MESSAGE,
  FRESH_NAVIGATION_PARAM,
  SKIP_WAITING_MESSAGE,
  STALE_BUILD_MESSAGE,
  UNKNOWN_BUILD_ID,
} from './sw-runtime';

/**
 * A tab left open for days would otherwise never notice a deploy. Re-checking whenever it comes
 * back to the foreground is enough, throttled so that flicking between tabs does not hammer the
 * origin.
 */
const UPDATE_CHECK_INTERVAL_MS = 15 * 60_000;

/**
 * A failed chunk is direct evidence that the origin moved on, so it earns a check far sooner than
 * the foreground poll — but still throttled, because one broken deploy can produce a burst.
 */
const STALE_BUILD_CHECK_INTERVAL_MS = 10_000;

/** How long the waiting worker gets to answer before it is treated as unknown. */
const BUILD_ID_TIMEOUT_MS = 2_000;

/**
 * How long `reloadToLatest` waits for an installing worker to finish installing into `waiting`
 * before falling back to unregistering. Keeping this short bounds reload latency while still
 * giving a freshly fetched worker enough time to precache so multi-tab sessions adopt it cleanly.
 */
const INSTALL_WAIT_TIMEOUT_MS = 2_500;

/**
 * How long `reloadToLatest` waits for an adopted worker to take control before giving up on the
 * graceful path and unregistering instead. Generous — the swap is normally near-instant — but
 * bounded, because the whole point of that function is that it always ends in a reload.
 */
const CONTROLLER_CHANGE_TIMEOUT_MS = 4_000;

/**
 * The other waits on the way to a reload. Each is a browser call that normally answers at once and,
 * in a WKWebView without working service workers or on a connection that drops packets, may never
 * answer at all. A reload button that waits on one of those without a bound is a dead button.
 */
const REGISTRATION_TIMEOUT_MS = 1_500;
const UPDATE_TIMEOUT_MS = 4_000;
const UNREGISTER_TIMEOUT_MS = 1_500;
/** How long `probeOrigin` waits for any answer from the origin. */
export const PROBE_TIMEOUT_MS = 3_000;

/**
 * How long a page may stay after it asked to be reloaded before the reload counts as not having
 * happened. WKWebView keeps the page as it is when a reload fails before any answer arrives (no
 * network, nothing to serve it), so "the page is still here" is the only sign there is. Past this,
 * the last rung: a navigation to a fresh address. Past it twice, the request is forgotten, so the
 * next tap starts again instead of returning at once.
 */
export const RELOAD_UNLOAD_GRACE_MS = 4_000;

export interface RegisterServiceWorkerOptions {
  /** The commit this bundle was built from; compared against the waiting worker's. */
  buildId: string;
  /** Where the built worker is emitted. */
  scriptUrl?: string;
  scope?: string;
  /**
   * Called when a new worker is installed, waiting, and built from a different commit than this
   * page. `applyUpdate` adopts it and reloads once. Not called for a first-ever install — there is
   * no previous version to replace — nor when the waiting worker carries the build the page is
   * already running.
   */
  onUpdateReady?: (applyUpdate: () => void) => void;
  /** False under a dev server, where no built worker exists. */
  enabled?: boolean;
  /** Test seam: defaults to `navigator.serviceWorker`. */
  container?: ServiceWorkerContainer;
  /** Test seam: defaults to a full page reload. */
  reload?: () => void;
  /** Test seam: defaults to `location.replace` (the last rung of a reload that did not happen). */
  navigate?: (url: string) => void;
}

/** True once *this* tab's user has accepted an update. */
let updateAccepted = false;
/** When this page last asked to be reloaded, or 0. See `requestReload`. */
let reloadRequestedAt = 0;
/** Set once registration resolves, so a page-side failure can ask for a check. */
let activeRegistration: ServiceWorkerRegistration | null = null;
/** Seeded at registration: the poll is a heartbeat, not a reaction. */
let lastForegroundCheck = 0;
/** Left at zero: the first piece of evidence must never be throttled away. */
let lastStaleCheck = 0;

function messageType(data: unknown): unknown {
  return typeof data === 'object' && data !== null ? (data as { type?: unknown }).type : undefined;
}

/**
 * Ask a worker which commit it was built from. Resolves to null if it does not answer — an older
 * worker with no handler for this message, or one busy enough to miss the window — and the caller
 * then treats it as a real update, which is the safe direction to be wrong in.
 */
async function askBuildId(worker: ServiceWorker): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    const channel = new MessageChannel();
    // Safe to run twice — resolving a promise a second time is a no-op, and closing an
    // already-closed port is too — so no "settled" bookkeeping.
    const finish = (value: string | null): void => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(value);
    };
    const timer = setTimeout(() => {
      finish(null);
    }, BUILD_ID_TIMEOUT_MS);
    channel.port1.onmessage = (event: MessageEvent) => {
      const data: unknown = event.data;
      const id =
        typeof data === 'object' && data !== null
          ? (data as { buildId?: unknown }).buildId
          : undefined;
      finish(typeof id === 'string' ? id : null);
    };
    try {
      worker.postMessage({ type: BUILD_ID_MESSAGE }, [channel.port2]);
    } catch {
      // A worker that went redundant between the check and the post.
      finish(null);
    }
  });
}

/**
 * `foreground` is the periodic poll for a tab that has been open a while. `stale` is a request
 * that already failed, which is evidence rather than a guess: it is checked immediately and
 * throttled only against a burst from one broken deploy.
 */
function checkForUpdate(kind: 'foreground' | 'stale'): void {
  const registration = activeRegistration;
  if (registration === null) return;
  const now = Date.now();
  if (kind === 'foreground') {
    if (now - lastForegroundCheck < UPDATE_CHECK_INTERVAL_MS) return;
  } else if (now - lastStaleCheck < STALE_BUILD_CHECK_INTERVAL_MS) {
    return;
  } else {
    lastStaleCheck = now;
  }
  // Either way the origin has just been asked, so the poll can wait.
  lastForegroundCheck = now;
  void registration.update().catch(() => undefined);
}

/**
 * Ask the browser to look for a new worker now. Call it when a failure has the shape of a build
 * that is no longer deployed, so the reload prompt appears while the user is still looking at the
 * thing that failed. A no-op with no worker registered.
 */
export function requestUpdateCheck(): void {
  checkForUpdate('stale');
}

export interface ReloadToLatestOptions {
  /**
   * Test seam: defaults to `navigator.serviceWorker`. `null` stands for a browser with no service
   * worker support at all (some in-app and WKWebView browsers).
   */
  container?: ServiceWorkerContainer | null;
  /** Test seam: defaults to a full page reload. */
  reload?: () => void;
  /** Test seam: defaults to `location.replace`, for the fresh-address navigation. */
  navigate?: (url: string) => void;
  /** Test seam: defaults to `navigator.onLine`. */
  online?: () => boolean;
  /** Test seam: defaults to `probeOrigin()`: does the origin answer anything at all? */
  probe?: () => Promise<boolean>;
}

/**
 * What `reloadToLatest` did. `reloading`: a reload or navigation is on its way. `offline`: nothing
 * could be loaded right now (no network, and no worker to serve the page from its cache), so it did
 * nothing; the caller says so and asks again once the connection is back.
 */
export type ReloadOutcome = 'reloading' | 'offline';

/** `promise`'s value, or `fallback` once `ms` pass without one, or if it rejects. */
async function within<T, F>(promise: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  return new Promise<T | F>((resolve) => {
    const timer = setTimeout(() => {
      resolve(fallback);
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}

/** A call that may throw before it returns its promise, as a promise either way. */
async function attempt<T>(call: () => Promise<T>): Promise<T> {
  return Promise.resolve().then(call);
}

/**
 * Whether the origin answers at all: a HEAD request past the HTTP cache. Any status counts, a 404
 * included; only a request that gets no answer (no network, a dropped connection, a captive portal
 * that redirects elsewhere) or none within `timeoutMs` is false. The worker never sees it: it
 * answers GET requests only.
 */
export async function probeOrigin(url = '/', timeoutMs = PROBE_TIMEOUT_MS): Promise<boolean> {
  if (typeof fetch !== 'function') return false;
  const abort = typeof AbortController === 'function' ? new AbortController() : undefined;
  const timer = setTimeout(() => abort?.abort(), timeoutMs);
  try {
    return await within(
      fetch(url, { method: 'HEAD', cache: 'no-store', signal: abort?.signal }).then(() => true),
      timeoutMs,
      false
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * This page's address with a fresh `FRESH_NAVIGATION_PARAM`, the hash route kept. No cache has
 * answered that address before, and a worker built from this kit fetches it from the network
 * first (sw-runtime). `forgetFreshNavigation` takes the parameter off again once the page is up.
 */
export function freshAddress(href: string = window.location.href): string {
  const url = new URL(href);
  url.searchParams.set(FRESH_NAVIGATION_PARAM, Date.now().toString(36));
  return url.toString();
}

/** Take the fresh-navigation parameter off the address bar, without a navigation. */
export function forgetFreshNavigation(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(FRESH_NAVIGATION_PARAM)) return;
    url.searchParams.delete(FRESH_NAVIGATION_PARAM);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  } catch {
    // An address the page cannot rewrite keeps the parameter; it changes nothing.
  }
}

/** Whether a reload this page asked for may still be on its way (see RELOAD_UNLOAD_GRACE_MS). */
function reloadOnItsWay(now: number = Date.now()): boolean {
  return reloadRequestedAt !== 0 && now - reloadRequestedAt < 2 * RELOAD_UNLOAD_GRACE_MS;
}

/**
 * Ask for one reload, the way every path here does. A second request while one is on its way is
 * dropped. If the page is still here once RELOAD_UNLOAD_GRACE_MS is up, the reload went nowhere,
 * and the last rung follows: a navigation to a fresh address (`fresh` false skips it, for a request
 * that already was one). A page that leaves fires `pagehide`, which calls that off.
 */
function requestReload(go: () => void, navigate: (url: string) => void, fresh = true): void {
  if (reloadOnItsWay()) return;
  reloadRequestedAt = Date.now();
  let left = false;
  const onPageHide = (): void => {
    left = true;
  };
  window.addEventListener('pagehide', onPageHide, { once: true });
  try {
    go();
  } catch {
    // A reload the browser refused outright: the timer below takes the next rung.
  }
  if (!fresh) return;
  setTimeout(() => {
    window.removeEventListener('pagehide', onPageHide);
    if (left) return;
    try {
      navigate(freshAddress());
    } catch {
      // Nothing further to try. The request expires and the next tap starts again.
    }
  }, RELOAD_UNLOAD_GRACE_MS);
}

/**
 * Wait briefly for a registration's installing worker to reach `installed` (becoming `waiting`)
 * or `redundant`. Resolves with `registration.waiting` as soon as the install settles or the
 * timeout expires.
 */
async function waitForInstalledWorker(
  registration: ServiceWorkerRegistration
): Promise<ServiceWorker | null> {
  const installing = registration.installing;
  if (installing === null) return registration.waiting;
  if (installing.state === 'installed' || installing.state === 'redundant') {
    return registration.waiting;
  }

  return new Promise<ServiceWorker | null>((resolve) => {
    const finish = (): void => {
      clearTimeout(timer);
      installing.removeEventListener('statechange', onStateChange);
      resolve(registration.waiting);
    };
    const onStateChange = (): void => {
      if (installing.state === 'installed' || installing.state === 'redundant') {
        finish();
      }
    };
    const timer = setTimeout(finish, INSTALL_WAIT_TIMEOUT_MS);
    installing.addEventListener('statechange', onStateChange);
  });
}

/** Adopt `waiting` and wait for it to take control. False if it never does within the bound. */
async function adopt(container: ServiceWorkerContainer, waiting: ServiceWorker): Promise<boolean> {
  // Same contract as applyUpdate: this tab has decided to move, so the update flow's own
  // controllerchange listener may reload too. Harmless: both go through `requestReload`.
  updateAccepted = true;
  return new Promise<boolean>((resolve) => {
    const onControllerChange = (): void => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      container.removeEventListener('controllerchange', onControllerChange);
      resolve(false);
    }, CONTROLLER_CHANGE_TIMEOUT_MS);
    container.addEventListener('controllerchange', onControllerChange, { once: true });
    try {
      waiting.postMessage({ type: SKIP_WAITING_MESSAGE });
    } catch {
      clearTimeout(timer);
      container.removeEventListener('controllerchange', onControllerChange);
      resolve(false);
    }
  });
}

/** Set while a call to `reloadToLatest` is climbing the ladder; a second call gets the same one. */
let climbing: Promise<ReloadOutcome> | null = null;

/**
 * Reload in a way that is guaranteed to land on the newest build the origin serves — unlike
 * `location.reload()`, which the controlling worker answers from its own precache. That difference
 * is the trap this function exists for: when the running build's chunks are gone from the origin
 * (a deploy landed, or a stale waiting worker was adopted), a plain reload re-serves the same dead
 * shell and the app crashes identically, forever.
 *
 * The escape ladder:
 *   1. a waiting worker exists — adopt it (SKIP_WAITING) and reload when it takes control; that is
 *      the newest build already downloaded, and it needs no network.
 *   2. no waiting worker yet, and the network is reachable — ask the registration to update (if not
 *      already installing) and wait briefly for an installing worker to finish into `waiting`, then
 *      adopt it as in rung 1. With multiple tabs open on the same origin, unregistering first only
 *      marks the registration for removal while other tabs keep the old active worker alive, and
 *      re-registering on reload resurrects it.
 *   3. still no waiting worker, and the origin answers — unregister, then reload: an unregistered
 *      worker does not claim the next navigation, so the shell comes from the origin and the
 *      current build reinstalls clean.
 *   4. the origin does not answer (offline, or an update check that failed and a probe that got no
 *      answer) — the worker stays, since its cache is the only copy of the app: a plain reload from
 *      it when one controls the page, otherwise nothing at all and the outcome `offline`.
 *   5. no worker support, or a lookup that never answers — a navigation to a fresh address.
 *
 * Every wait is bounded, so this always returns within seconds. A reload that leaves the page
 * where it was is followed by the fresh-address navigation (`requestReload`), and no flag outlives
 * that: once the page has outlived both, the next call climbs again.
 */
export async function reloadToLatest(options: ReloadToLatestOptions = {}): Promise<ReloadOutcome> {
  if (climbing !== null) return climbing;
  climbing = climb(options).finally(() => {
    climbing = null;
  });
  return climbing;
}

async function climb(options: ReloadToLatestOptions): Promise<ReloadOutcome> {
  const reload =
    options.reload ??
    (() => {
      window.location.reload();
    });
  const navigate =
    options.navigate ??
    ((url: string) => {
      window.location.replace(url);
    });
  const online = options.online ?? (() => navigator.onLine !== false);
  const probe = options.probe ?? (async () => probeOrigin());
  const container =
    options.container === undefined
      ? 'serviceWorker' in navigator
        ? navigator.serviceWorker
        : null
      : options.container;

  // A reload this page already asked for is on its way: asking again would only restart it.
  if (reloadOnItsWay()) return 'reloading';

  const plain = (): ReloadOutcome => {
    requestReload(reload, navigate);
    return 'reloading';
  };
  const fresh = (): ReloadOutcome => {
    requestReload(
      () => {
        navigate(freshAddress());
      },
      navigate,
      false
    );
    return 'reloading';
  };

  if (container === null) {
    // No worker can serve this page, so the network is the only way back to it.
    return online() ? fresh() : 'offline';
  }

  const registration = await within(
    attempt(async () => container.getRegistration()),
    REGISTRATION_TIMEOUT_MS,
    undefined
  );
  if (registration === undefined) {
    if (online()) return fresh();
    return container.controller === null ? 'offline' : plain();
  }

  let waiting = registration.waiting;
  let reachable = online();
  let answered = false;
  if (waiting === null && reachable) {
    if (registration.installing === null) {
      // update() fetches the worker script: if it resolves, the origin answered.
      answered = await within(
        attempt(async () => registration.update()).then(() => true),
        UPDATE_TIMEOUT_MS,
        false
      );
    }
    waiting = registration.waiting;
    if (waiting === null && registration.installing !== null) {
      waiting = await waitForInstalledWorker(registration);
    }
  }

  if (waiting !== null && (await adopt(container, waiting))) return plain();

  // Nothing newer to adopt. Unregistering sends the next navigation to the origin, but only if the
  // origin answers: offline, the worker's cache is the only copy of the app, and deleting the
  // registration would trade a broken build for no build at all.
  if (reachable && !answered) reachable = await probe();
  if (!reachable) return container.controller === null ? 'offline' : plain();

  await within(
    attempt(async () => registration.unregister()),
    UNREGISTER_TIMEOUT_MS,
    false
  );
  return plain();
}

function watchForUpdate(
  registration: ServiceWorkerRegistration,
  container: ServiceWorkerContainer,
  buildId: string,
  onUpdateReady: (applyUpdate: () => void) => void,
  reload: () => void,
  navigate: (url: string) => void
): void {
  const reloadOnce = (): void => {
    requestReload(reload, navigate);
  };

  const applyUpdate = (): void => {
    updateAccepted = true;
    const waiting = registration.waiting;
    if (waiting === null) {
      // The worker went away between the prompt and the click (another tab took the update). A
      // plain reload lands on the new one anyway.
      reloadOnce();
      return;
    }
    // `controllerchange` fires once the worker that skipped waiting takes over, which is the
    // earliest moment a reload is guaranteed to get the matching HTML and chunk map together.
    waiting.postMessage({ type: SKIP_WAITING_MESSAGE });
  };

  container.addEventListener('controllerchange', () => {
    // Only the tab whose user accepted reloads. Another tab's decision must not throw away what is
    // happening in this one, so an unasked-for controller change is left to be picked up on the
    // next navigation.
    if (updateAccepted) reloadOnce();
  });

  let announcedFor: ServiceWorker | null = null;

  const announce = (): void => {
    // Once this tab has accepted an update it is on its way to a reload; a second prompt racing
    // the swap is noise. The fresh page re-announces if there really is a newer build.
    if (updateAccepted || reloadOnItsWay()) return;
    // With no controller this is the first install on this origin: the page is already running the
    // only version there is.
    if (container.controller === null) return;
    const waiting = registration.waiting;
    if (waiting === null) {
      onUpdateReady(applyUpdate);
      return;
    }
    if (announcedFor === waiting) return;
    announcedFor = waiting;

    void askBuildId(waiting).then((waitingBuild) => {
      if (waitingBuild !== null && waitingBuild !== UNKNOWN_BUILD_ID && waitingBuild === buildId) {
        // Same commit as the page is running. Adopting it cannot change anything the user would
        // see, and it replaces a prompt that would reload to an identical app. No reload follows:
        // `updateAccepted` is still false.
        waiting.postMessage({ type: SKIP_WAITING_MESSAGE });
        return;
      }
      onUpdateReady(applyUpdate);
    });
  };

  if (registration.waiting !== null) announce();

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (installing === null) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed') announce();
    });
  });
}

/**
 * Register the worker. Safe to call more than once per page — the browser de-duplicates
 * registrations for the same script URL and scope.
 */
export function registerServiceWorker(options: RegisterServiceWorkerOptions): void {
  if (options.enabled === false) return;
  const container =
    options.container ??
    (typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? navigator.serviceWorker
      : undefined);
  if (container === undefined) return;

  const scriptUrl = options.scriptUrl ?? '/sw.js';
  const scope = options.scope ?? '/';
  const { buildId } = options;
  const reload =
    options.reload ??
    (() => {
      window.location.reload();
    });
  const navigate =
    options.navigate ??
    ((url: string) => {
      window.location.replace(url);
    });

  // Registering after `load` keeps the worker's install fetches off the critical path of the first
  // paint it is trying to make faster.
  const register = (): void => {
    void container
      .register(scriptUrl, {
        scope,
        // Always revalidate the worker script itself. Without this a cached sw.js can keep a client
        // on an old worker for its max-age.
        updateViaCache: 'none',
      })
      .then((registration) => {
        activeRegistration = registration;
        lastForegroundCheck = Date.now();

        const { onUpdateReady } = options;
        if (onUpdateReady !== undefined) {
          watchForUpdate(registration, container, buildId, onUpdateReady, reload, navigate);
        }

        // The worker only sends this when it has proof: a request for build output that the origin
        // answered with the SPA fallback, or not at all.
        container.addEventListener('message', (event: MessageEvent) => {
          if (messageType(event.data) !== STALE_BUILD_MESSAGE) return;
          checkForUpdate('stale');
        });

        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible') return;
          checkForUpdate('foreground');
        });
      })
      .catch((error: unknown) => {
        // A failed registration must never take the app down with it; the site works fine
        // uninstalled.
        console.warn('pwa-kit: service worker registration failed', error);
      });
  };

  if (typeof document === 'undefined') return;
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
