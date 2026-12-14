import type { NavigationState } from './navigation-context'

import { useContext, useSyncExternalStore } from 'react'

import { idleNavigation, NavigationContext } from './navigation-context'

const subscribeToNothing = () => () => {}
const noVisit = () => undefined

/** Use idle during SSR and whenever there's no controller. */
const getIdleSnapshot = () => idleNavigation

/** A refresh keeps the visit. Subscribe so a memoized control also clears its answer on navigation. */
export function useCurrentVisit() {
  const controller = useContext(NavigationContext)
  const currentVisit = controller?.currentVisit ?? noVisit

  return useSyncExternalStore(controller?.subscribe ?? subscribeToNothing, currentVisit, currentVisit)
}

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
