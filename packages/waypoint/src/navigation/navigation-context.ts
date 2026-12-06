import type { MouseEvent, ReactNode } from 'react'

import { createContext, createElement } from 'react'

export type NavigationAction = 'push' | 'replace' | 'traverse'

export type NavigationState =
  | { state: 'idle'; destination: null; action: null }
  | { state: 'loading'; destination: string; action: NavigationAction | 'revalidate' }

/** The hydrated app provides this controller. During SSR a Link works as an ordinary anchor. */
export interface NavigationController {
  /** Resolves when the refresh commits, fails, or a newer visit replaces it. */
  revalidate(): Promise<void>
  navigate(href: string, replace: boolean): void
  /**
   * Handle an eligible Link click. The browser handles modified clicks, downloads, and links targeting other
   * windows.
   */
  follow(event: MouseEvent<HTMLAnchorElement>, href: string, replace: boolean): void
  subscribe(listener: () => void): () => void
  getSnapshot(): NavigationState
  /**
   * Identify the committed page visit. A refresh keeps it. Every navigation that commits replaces it, including a
   * return to an earlier history entry, and a pending navigation doesn't change it until it commits.
   */
  currentVisit(): object
}

type NavigationProviderProps = { controller: NavigationController; children: ReactNode }

export const idleNavigation: NavigationState = { state: 'idle', destination: null, action: null }

export const NavigationContext = createContext<NavigationController | null>(null)

export function NavigationProvider({ controller, children }: NavigationProviderProps) {
  return createElement(NavigationContext.Provider, { value: controller }, children)
}
