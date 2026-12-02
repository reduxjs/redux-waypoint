'use client'

import type { RouteSelection } from '@reduxjs/waypoint/internal/selection'
import type { ReactNode } from 'react'

import { createContext, useCallback, useContext, useLayoutEffect, useState, useSyncExternalStore } from 'react'

type Failure = { source: RouteSelection } | { fallback: ReactNode }
const SelectionOwner = createContext<((failure: Failure) => void) | undefined>(undefined)
const NavigationOwner = createContext<((failure: Failure) => void) | undefined>(undefined)

/** Claim an Error presentation only for a selection that actually committed a failure. */
export function SelectionFailure({ source }: { source: RouteSelection }) {
  const report = useContext(SelectionOwner)
  useLayoutEffect(() => {
    if (source.getSnapshot().status === 'failed') report?.({ source })
  }, [report, source])
  return null
}

/** A streamed server failure replaces its enclosing Error region only if the client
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
  const [claim, setClaim] = useState<{ failure: Failure; delivery: unknown } | null>(null)
  const report = useCallback((failure: Failure) => setClaim({ failure, delivery }), [delivery])
  const current = claim && claim.delivery === delivery ? claim.failure : undefined
  const source = current && 'source' in current ? current.source : undefined
  const failed = useSyncExternalStore(
    source?.subscribe ?? noSubscription,
    () => source?.getSnapshot().status === 'failed',
    noFailure,
  )
  const terminal = current && 'fallback' in current
  useLayoutEffect(() => {
    if (claim && !terminal && !failed) setClaim((previous) => (previous === claim ? null : previous))
  }, [claim, terminal, failed])

  // A Server Component can own a server failure. Reactive browser failures still
  // belong to the closest client-capable Error.
  return (
    <NavigationOwner.Provider value={report}>
      <SelectionOwner.Provider value={fallback === undefined ? enclosing : report}>
        {terminal ? current.fallback : failed ? fallback : children}
      </SelectionOwner.Provider>
    </NavigationOwner.Provider>
  )
}
