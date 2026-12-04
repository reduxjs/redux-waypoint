import type { NavigationState } from './navigation-context'

import { useContext, useSyncExternalStore } from 'react'

import { idleNavigation, NavigationContext } from './navigation-context'

/** There's nothing to subscribe to until the browser has a navigation controller. */
const subscribeToNothing = () => () => {}
/** Use idle during SSR and whenever there's no controller. */
const getIdleSnapshot = () => idleNavigation

/** Observe a pending push, replacement or history traversal. Server rendering starts idle. */
export function useNavigation(): NavigationState {
  const controller = useContext(NavigationContext)
  const subscribe = controller?.subscribe ?? subscribeToNothing
  const getSnapshot = controller?.getSnapshot ?? getIdleSnapshot

  return useSyncExternalStore(subscribe, getSnapshot, getIdleSnapshot)
}
