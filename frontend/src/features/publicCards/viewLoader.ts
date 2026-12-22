import { cardRouteOf, IN_THE_JAR, WHERE_IT_WENT } from '../../core/hashRoute'
import type { Component } from 'solid-js'
import type { CardRoute } from '../../core/hashRoute'
import type { PublicCardShellContext } from './types'

export type PublicCardViewComponent = Component<{ shell: PublicCardShellContext }>

const preloaded = new Map<CardRoute, PublicCardViewComponent>()

export function loadPublicCardView(
  route: CardRoute
): Promise<{ default: PublicCardViewComponent }> {
  const hit = preloaded.get(route)
  if (hit) return Promise.resolve({ default: hit })
  const promise =
    route === IN_THE_JAR
      ? (import('../inTheJar/view') as Promise<{ default: PublicCardViewComponent }>)
      : (import('../whereItWent/WhereItWentPage') as unknown as Promise<{
          default: PublicCardViewComponent
        }>)
  return promise.then((mod) => {
    preloaded.set(route, mod.default)
    return mod
  })
}

export function getPreloadedPublicCardView(route: CardRoute): PublicCardViewComponent | null {
  return preloaded.get(route) ?? null
}

/** Preload the initial public card view alongside `PublicCards` so first paint never flashes blank. */
export async function preloadActivePublicCardView(): Promise<void> {
  const active = cardRouteOf() ?? WHERE_IT_WENT
  await loadPublicCardView(active)
}
