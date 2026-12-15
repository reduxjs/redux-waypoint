import type { MouseEvent, ReactNode, SubmitEvent } from 'react'

import { createContext, createElement } from 'react'

export type NavigationAction = 'push' | 'replace' | 'traverse'

export type NavigationState =
  | { state: 'idle'; destination: null; action: null }
  | { state: 'loading'; destination: string; action: NavigationAction | 'revalidate' }

/** The hydrated app provides this controller. During SSR a Link works as an ordinary anchor. */
export interface NavigationController {
  /** Resolves when the refresh commits, fails, or a newer visit replaces it. */
  revalidate(): Promise<void>
  /**
   * Refresh the page for an action whose answer just arrived, since its change may show anywhere. A loading navigation
   * keeps its destination, and the page refreshes after it commits if it started loading before the answer. An answer
   * never restarts a loading refresh: the answers that arrive meanwhile share one refresh after it ends. Resolves once a
   * page requested after the answer commits, a refresh for it fails, or the browser loads another document, which
   * reads the change. It never rejects.
   */
  revalidateAfterAction(): Promise<void>
  navigate(href: string, replace: boolean, scroll?: boolean): void
  /**
   * Handle an eligible Link click. The browser handles modified clicks, downloads, and links targeting other
   * windows.
   */
  follow(event: MouseEvent<HTMLAnchorElement>, replace: boolean, scroll?: boolean): void
  /** Navigate for a GET submission when the browser can stay in the same document. */
  submit(event: SubmitEvent<HTMLFormElement>, replace: boolean, scroll?: boolean): void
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
