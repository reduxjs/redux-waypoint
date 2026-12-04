import type { SelectArgs } from '@reduxjs/waypoint'

export { default, loader } from './retry-badge'

export function select(_state: unknown, { loaderData }: SelectArgs<typeof import('./selected-retry-badge')>) {
  return loaderData
}
