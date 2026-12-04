import type { ReactNode } from 'react'

import type { RouteLocation } from './destination'

import { createContext, createElement } from 'react'

export const RouteLocationContext = createContext<RouteLocation | undefined>(undefined)

/** Provides a rendered route's location for resolving relative Link and useNavigate destinations. */
export function RouteLocationProvider({ location, children }: { location: RouteLocation; children: ReactNode }) {
  return createElement(RouteLocationContext.Provider, { value: location }, children)
}
