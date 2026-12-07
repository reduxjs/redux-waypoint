import { useNavigation, useRevalidate } from '@reduxjs/waypoint'

/** Refresh the page once it has hydrated, and show whether a refresh is loading. */
export function RefreshControls({ hydrated }: { hydrated: boolean }) {
  const revalidate = useRevalidate()
  const navigation = useNavigation()

  return (
    <nav>
      <output aria-label="Navigation">{navigation.state}</output>
      <button disabled={!hydrated} onClick={revalidate}>
        Refresh page
      </button>
    </nav>
  )
}
