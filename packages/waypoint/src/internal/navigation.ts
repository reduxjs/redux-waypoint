'use client'

import type { ComponentPropsWithRef, MouseEvent, ReactElement, ReactNode } from 'react'

import type { DestinationOptions, Navigate, RouteLocation } from '../navigation/destination'

import { createContext, createElement, useCallback, useContext, useSyncExternalStore } from 'react'

import { destinationHref } from '../navigation/destination'

export type { RouteLocation } from '../navigation/destination'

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
const idle = () => idleNavigation
const noSubscription = () => () => {}
const NavigationContext = createContext<NavigationController | null>(null)
const LocationContext = createContext<RouteLocation | undefined>(undefined)

export function NavigationProvider({
  controller,
  children,
}: {
  controller: NavigationController
  children: ReactNode
}) {
  return createElement(NavigationContext.Provider, { value: controller }, children)
}

export function RouteLocationProvider({ location, children }: { location: RouteLocation; children: ReactNode }) {
  return createElement(LocationContext.Provider, { value: location }, children)
}

/** Observe a pending push, replacement or history traversal. Server rendering starts idle. */
export function useNavigation(): NavigationState {
  const controller = useContext(NavigationContext)
  return useSyncExternalStore(controller?.subscribe ?? noSubscription, controller?.getSnapshot ?? idle, idle)
}

/** Navigate from the declaring route using the same history and loading lifecycle as Link. */
export function useNavigate(): Navigate {
  const controller = useContext(NavigationContext)
  const location = useContext(LocationContext)
  return useCallback(
    (to: string, options: DestinationOptions<string> = {}) => {
      if (!controller) throw new Error('Navigation requires a hydrated Waypoint application.')
      controller.navigate(destinationHref(to, options, location), options.replace ?? false)
    },
    [controller, location],
  )
}

type AnchorProps = Omit<ComponentPropsWithRef<'a'>, 'href'>
type LinkProps<To extends string> = AnchorProps & { to: To } & DestinationOptions<NoInfer<To>>

/** A real anchor with route-relative resolution and optional typed parameters for absolute path templates. */
export function Link<const To extends string>({
  to,
  params,
  search,
  replace,
  onClick,
  ...anchor
}: LinkProps<To>): ReactElement {
  const controller = useContext(NavigationContext)
  const location = useContext(LocationContext)
  const href = destinationHref(to, { params, search }, location)

  function click(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event)
    if (!event.defaultPrevented) controller?.follow(event, href, replace ?? false)
  }

  return createElement('a', { ...anchor, href, onClick: click })
}
