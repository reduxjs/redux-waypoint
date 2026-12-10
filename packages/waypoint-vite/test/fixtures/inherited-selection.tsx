import type { ErrorBoundaryProps } from '@reduxjs/waypoint'

export { default, loader, select } from './selection-page'

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <>
      <p>Page error: {error.message}</p>
      {retry && <button onClick={retry}>Retry selection</button>}
    </>
  )
}
