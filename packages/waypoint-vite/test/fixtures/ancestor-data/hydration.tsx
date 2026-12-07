import { useEffect, useState } from 'react'

export function useHydrated() {
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => setHydrated(true), [])

  return hydrated
}

/**
 * Mark where a part of the page has hydrated. A mark renders again by itself, so a Suspense boundary beside it that
 * hasn't hydrated yet receives no update.
 */
export function HydrationMark({ name }: { name: string }) {
  return <span hidden id={`${name}-hydrated`} data-ready={useHydrated()} />
}
