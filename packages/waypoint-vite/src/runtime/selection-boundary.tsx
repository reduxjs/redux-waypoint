'use client'

import type { RouteSelection } from '@reduxjs/waypoint/internal/selection'
import type { ReactNode } from 'react'

import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore } from 'react'

const ErrorOwner = createContext<((source: RouteSelection) => void) | undefined>(undefined)

/** Claim an Error presentation only for a selection that actually committed a failure. */
export function SelectionFailure({ source }: { source: RouteSelection }) {
  const report = useContext(ErrorOwner)
  useLayoutEffect(() => {
    if (source.getSnapshot().status === 'failed') report?.(source)
  }, [report, source])
  return null
}

const noSubscription = () => () => {}
const noFailure = () => false

/** Keep a failed selection observable while its safe Error view replaces the subtree. */
export function SelectionErrorBoundary({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
  const [source, setSource] = useState<RouteSelection | null>(null)
  const failed = useSyncExternalStore(
    source?.subscribe ?? noSubscription,
    () => source?.getSnapshot().status === 'failed',
    noFailure,
  )
  useLayoutEffect(() => {
    if (source && !failed) setSource((current) => (current === source ? null : current))
  }, [source, failed])

  return <ErrorOwner.Provider value={setSource}>{failed ? fallback : children}</ErrorOwner.Provider>
}
