import type { ErrorProps } from '@reduxjs/waypoint'

export { default, loader, select } from './selection-page'

export function Error({ error, retry }: ErrorProps) {
  return (
    <>
      <p>Page error: {error.message}</p>
      {retry && <button onClick={retry}>Retry selection</button>}
    </>
  )
}
