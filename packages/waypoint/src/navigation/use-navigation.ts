import type { NavigationState } from './navigation-context'

import { useContext, useSyncExternalStore } from 'react'

import { idleNavigation, NavigationContext } from './navigation-context'

const idle = () => idleNavigation
const noSubscription = () => () => {}

/** Observe a pending push, replacement or history traversal. Server rendering starts idle. */
export function useNavigation(): NavigationState {
  const controller = useContext(NavigationContext)
  return useSyncExternalStore(controller?.subscribe ?? noSubscription, controller?.getSnapshot ?? idle, idle)
}
