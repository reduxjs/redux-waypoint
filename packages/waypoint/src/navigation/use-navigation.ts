import type { NavigationState } from './navigation-context'

import { useContext, useSyncExternalStore } from 'react'

import { idleNavigation, NavigationContext } from './navigation-context'

/** Fallback subscription when no navigation controller is provided. */
const subscribeToNothing = () => () => {}
/** Fallback snapshot when no navigation controller is provided, and the server snapshot. */
const getIdleSnapshot = () => idleNavigation

/** Observe a pending push, replacement or history traversal. Server rendering starts idle. */
export function useNavigation(): NavigationState {
  const controller = useContext(NavigationContext)
  const subscribe = controller?.subscribe ?? subscribeToNothing
  const getSnapshot = controller?.getSnapshot ?? getIdleSnapshot

  return useSyncExternalStore(subscribe, getSnapshot, getIdleSnapshot)
}
