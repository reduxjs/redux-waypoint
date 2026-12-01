'use client'

import type { RouteSelection } from '@reduxjs/waypoint/internal/selection'
import type { ReactNode } from 'react'

import { createContext, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'

type Blocked = { source: RouteSelection; status: 'failed' | 'pending' }
type Owner = (blocked: Blocked) => void

const Owners = createContext<{ pending?: Owner | undefined; failed?: Owner | undefined }>({})

/**
 * Transfer observation to the nearest owner once React commits an unavailable selection.
 * An abandoned render never claims a boundary or leaves a store subscription behind.
 */
export function Unavailable({ source, status }: Blocked) {
  const owner = useContext(Owners)[status]
  useLayoutEffect(() => {
    if (source.getSnapshot().status === status) owner?.({ source, status })
  }, [owner, source, status])
  return null
}

const noSubscription = () => () => {}
const ready = () => 'ready' as const

type BoundaryProps = { pending?: ReactNode; failed?: ReactNode; children: ReactNode }

/** A module can own Pending and Error independently. The document supplies the outermost pair. */
export function SelectionBoundary({ pending, failed, children }: BoundaryProps) {
  const parent = useContext(Owners)
  const [blocked, setBlocked] = useState<Blocked | null>(null)
  const owners = useMemo(
    () => ({
      pending: pending === undefined ? parent.pending : setBlocked,
      failed: failed === undefined ? parent.failed : setBlocked,
    }),
    [pending, failed, parent],
  )

  // While the owner's subtree is replaced, the owner itself follows the blocked
  // source. A change of status re-enters the tree to locate the next applicable owner.
  const status = useSyncExternalStore(
    blocked?.source.subscribe ?? noSubscription,
    () => blocked?.source.getSnapshot().status ?? 'ready',
    ready,
  )
  const showFallback = blocked && status === blocked.status
  useLayoutEffect(() => {
    if (blocked && !showFallback) {
      setBlocked((current) => (current === blocked ? null : current))
    }
  }, [blocked, showFallback])

  const fallback = status === 'pending' ? pending : failed
  return <Owners.Provider value={owners}>{showFallback ? fallback : children}</Owners.Provider>
}
