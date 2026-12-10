import type { RouteSelection } from '@reduxjs/waypoint/internal/selection'
import type { ReactNode } from 'react'

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'

/**
 * A selector can recover on a later Redux update. A server failure has a rendered fallback for the rest of this
 * delivery.
 */
type Failure = { selection: RouteSelection } | { fallback: ReactNode }

type ReportFailure = (failure: Failure) => void

/** Remember which delivery failed so that a previous error can't hide a new page. */
type Claim = { failure: Failure; delivery: unknown }

/** Discovery observes only failures in the tree that SSR actually reaches. */
export const DiscoveryFailure = createContext<(() => void) | undefined>(undefined)

/** Browser selection errors use the nearest client boundary with a fallback. */
const SelectionOwner = createContext<ReportFailure | undefined>(undefined)

/** Server failures can use any enclosing boundary, including one rendered by a Server Component. */
const NavigationOwner = createContext<ReportFailure | undefined>(undefined)

/** Claim an ErrorBoundary presentation only for a selection that actually committed a failure. */
export function SelectionFailure({ selection }: { selection: RouteSelection }) {
  useContext(DiscoveryFailure)?.()
  const report = useContext(SelectionOwner)

  useLayoutEffect(() => {
    if (selection.getSnapshot().status === 'failed') report?.({ selection })
  }, [report, selection])

  return null
}

/**
 * A streamed server failure replaces its enclosing error region only if the client
 * layout renders this child. The server supplied the owner's safe fallback.
 */
export function NavigationFailure({ fallback }: { fallback: ReactNode }) {
  useContext(DiscoveryFailure)?.()
  const report = useContext(NavigationOwner)

  useLayoutEffect(() => {
    report?.({ fallback })
  }, [report, fallback])

  return null
}

/** The boundaries that own failures at a position. Content rendered elsewhere can still report to them. */
export type FailureOwners = { selection: ReportFailure | undefined; navigation: ReportFailure | undefined }

export function useFailureOwners(): FailureOwners {
  const selection = useContext(SelectionOwner)
  const navigation = useContext(NavigationOwner)

  return useMemo(() => ({ selection, navigation }), [selection, navigation])
}

export function ProvideFailureOwners({ owners, children }: { owners: FailureOwners; children: ReactNode }) {
  return (
    <NavigationOwner.Provider value={owners.navigation}>
      <SelectionOwner.Provider value={owners.selection}>{children}</SelectionOwner.Provider>
    </NavigationOwner.Provider>
  )
}

const noSubscription = () => () => {}
const noFailure = () => undefined

/**
 * Show the fallback while a child selection is failing. Keep listening so the children can render again if it
 * recovers.
 */
export function SelectionErrorBoundary({
  fallback,
  children,
  delivery,
}: {
  fallback?: ReactNode | ((retryable: boolean) => ReactNode)
  children: ReactNode
  delivery: unknown
}) {
  const enclosing = useContext(SelectionOwner)
  const [claim, setClaim] = useState<Claim | null>(null)
  const report = useCallback((failure: Failure) => setClaim({ failure, delivery }), [delivery])

  const failure = claim && claim.delivery === delivery ? claim.failure : undefined
  const selection = failure && 'selection' in failure ? failure.selection : undefined

  const snapshot = useSyncExternalStore(
    selection?.subscribe ?? noSubscription,
    selection?.getSnapshot ?? noFailure,
    noFailure,
  )

  const selectionFailed = snapshot?.status === 'failed'
  const terminal = failure && 'fallback' in failure

  // Clear the error when its selection recovers or a new delivery replaces it.
  useLayoutEffect(() => {
    if (claim && !terminal && !selectionFailed) setClaim((previous) => (previous === claim ? null : previous))
  }, [claim, terminal, selectionFailed])

  let content = children
  if (terminal) content = failure.fallback
  else if (selectionFailed) content = typeof fallback === 'function' ? fallback(!!snapshot.retryable) : fallback

  return (
    <NavigationOwner.Provider value={report}>
      <SelectionOwner.Provider value={fallback === undefined ? enclosing : report}>{content}</SelectionOwner.Provider>
    </NavigationOwner.Provider>
  )
}
