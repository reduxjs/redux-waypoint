import type { ErrorProps } from '@reduxjs/waypoint'

export { default, loader, select } from './selection-page'

export function Error({ error }: ErrorProps) {
  return <p>Page error: {error.message}</p>
}
