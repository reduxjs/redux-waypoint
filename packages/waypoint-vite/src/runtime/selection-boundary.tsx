import type { RouteSelection } from '@reduxjs/waypoint/internal/selection'
import type { ReactNode } from 'react'

import { createContext, useCallback, useContext, useLayoutEffect, useState, useSyncExternalStore } from 'react'

/** A reactive selection can recover. A server failure arrives with its owner's fallback and is final. */
type Failure = { selection: RouteSelection } | { fallback: ReactNode }
type ReportFailure = (failure: Failure) => void

/** A failure is claimed for the delivery it happened in. A new delivery releases it. */
type Claim = { failure: Failure; delivery: unknown }

/** The closest boundary with its own fallback. Reactive browser failures need a client-capable Error. */
const SelectionOwner = createContext<ReportFailure | undefined>(undefined)

/** The closest boundary of any kind. A Server Component can own a server failure. */
const NavigationOwner = createContext<ReportFailure | undefined>(undefined)

/** Claim an Error presentation only for a selection that actually committed a failure. */
export function SelectionFailure({ selection }: { selection: RouteSelection }) {
  const report = useContext(SelectionOwner)

  useLayoutEffect(() => {
    if (selection.getSnapshot().status === 'failed') report?.({ selection })
  }, [report, selection])

  return null
}

/**
 * A streamed server failure replaces its enclosing Error region only if the client
 * layout renders this child. The server supplied the owner's safe fallback.
 */
export function NavigationFailure({ fallback }: { fallback: ReactNode }) {
  const report = useContext(NavigationOwner)

  useLayoutEffect(() => {
    report?.({ fallback })
  }, [report, fallback])

  return null
}

const noSubscription = () => () => {}
const noFailure = () => false

/** Replaces its children with an Error fallback while a descendant's failure in this delivery persists. */
export function SelectionErrorBoundary({
  fallback,
  children,
  delivery,
}: {
  fallback?: ReactNode
  children: ReactNode
  delivery: unknown
}) {
  const enclosing = useContext(SelectionOwner)
  const [claim, setClaim] = useState<Claim | null>(null)
  const report = useCallback((failure: Failure) => setClaim({ failure, delivery }), [delivery])

  const failure = claim && claim.delivery === delivery ? claim.failure : undefined
  const selection = failure && 'selection' in failure ? failure.selection : undefined

  const selectionFailed = useSyncExternalStore(
    selection?.subscribe ?? noSubscription,
    () => selection?.getSnapshot().status === 'failed',
    noFailure,
  )

  const terminal = failure && 'fallback' in failure

  // Release a claim once its selection recovers or its delivery is replaced.
  useLayoutEffect(() => {
    if (claim && !terminal && !selectionFailed) setClaim((previous) => (previous === claim ? null : previous))
  }, [claim, terminal, selectionFailed])

  return (
    <NavigationOwner.Provider value={report}>
      <SelectionOwner.Provider value={fallback === undefined ? enclosing : report}>
        {terminal ? failure.fallback : selectionFailed ? fallback : children}
      </SelectionOwner.Provider>
    </NavigationOwner.Provider>
  )
}
