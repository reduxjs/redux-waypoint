import type { MouseEvent, ReactNode } from 'react'

import { createContext, createElement } from 'react'

export type NavigationAction = 'push' | 'replace' | 'traverse'

export type NavigationState =
  | { state: 'idle'; destination: null; action: null }
  | { state: 'loading'; destination: string; action: NavigationAction }

/** Provided by a hydrated browser application. Server rendering has no controller. */
export interface NavigationController {
  navigate(href: string, replace: boolean): void
  /** Take over a Link click, unless the browser must handle it (modified clicks, downloads, other targets). */
  follow(event: MouseEvent<HTMLAnchorElement>, href: string, replace: boolean): void
  subscribe(listener: () => void): () => void
  getSnapshot(): NavigationState
}

type NavigationProviderProps = { controller: NavigationController; children: ReactNode }

export const idleNavigation: NavigationState = { state: 'idle', destination: null, action: null }

export const NavigationContext = createContext<NavigationController | null>(null)

/** Provides the browser's navigation controller to Link, useNavigate and useNavigation. */
export function NavigationProvider({ controller, children }: NavigationProviderProps) {
  return createElement(NavigationContext.Provider, { value: controller }, children)
}
