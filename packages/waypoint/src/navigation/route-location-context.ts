import type { ReactNode } from 'react'

import type { RouteLocation } from './destination'

import { createContext, createElement } from 'react'

export const RouteLocationContext = createContext<RouteLocation | undefined>(undefined)

/** Relative destinations in this subtree start at this route, even when it renders a deeper child. */
export function RouteLocationProvider({ location, children }: { location: RouteLocation; children: ReactNode }) {
  return createElement(RouteLocationContext.Provider, { value: location }, children)
}
