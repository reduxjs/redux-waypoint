import type { NavigationState } from './navigation-context'

import { useContext, useSyncExternalStore } from 'react'

import { idleNavigation, NavigationContext } from './navigation-context'

const subscribeToNothing = () => () => {}
/** Use idle during SSR and whenever there's no controller. */
const getIdleSnapshot = () => idleNavigation

/** Observe a pending navigation or current-page refresh. Server rendering starts idle. */
export function useNavigation(): NavigationState {
  const controller = useContext(NavigationContext)
  const subscribe = controller?.subscribe ?? subscribeToNothing
  const getSnapshot = controller?.getSnapshot ?? getIdleSnapshot

  return useSyncExternalStore(subscribe, getSnapshot, getIdleSnapshot)
}

/**
 * Request fresh server data for the current page. `useNavigation` reports the pending revalidation.
 * Locally edited application slices keep their browser values across refreshes until the next navigation commits.
 */
export function useRevalidate(): () => void {
  return useContext(NavigationContext)?.revalidate ?? requireHydration
}

function requireHydration(): never {
  throw new Error('Revalidation requires a hydrated Waypoint application.')
}
