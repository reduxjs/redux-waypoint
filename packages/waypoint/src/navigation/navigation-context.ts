import type { MouseEvent, ReactNode } from 'react'

import { createContext, createElement } from 'react'

export type NavigationAction = 'push' | 'replace' | 'traverse'

export type NavigationState =
  | { state: 'idle'; destination: null; action: null }
  | { state: 'loading'; destination: string; action: NavigationAction }

export interface NavigationController {
  navigate(href: string, replace: boolean): void
  follow(event: MouseEvent<HTMLAnchorElement>, href: string, replace: boolean): void
  subscribe(listener: () => void): () => void
  getSnapshot(): NavigationState
}

export const idleNavigation: NavigationState = { state: 'idle', destination: null, action: null }

export const NavigationContext = createContext<NavigationController | null>(null)

export function NavigationProvider({
  controller,
  children,
}: {
  controller: NavigationController
  children: ReactNode
}) {
  return createElement(NavigationContext.Provider, { value: controller }, children)
}
