import type { DestinationOptions, Navigate } from './destination'

import { useCallback, useContext } from 'react'

import { destinationHref } from './destination'
import { NavigationContext } from './navigation-context'
import { RouteLocationContext } from './route-location-context'

/** Navigate from the declaring route using the same history and loading lifecycle as Link. */
export function useNavigate(): Navigate {
  const controller = useContext(NavigationContext)
  const location = useContext(RouteLocationContext)
  return useCallback(
    (to: string, options: DestinationOptions<string> = {}) => {
      if (!controller) throw new Error('Navigation requires a hydrated Waypoint application.')
      controller.navigate(destinationHref(to, options, location), options.replace ?? false, options.scroll)
    },
    [controller, location],
  )
}
