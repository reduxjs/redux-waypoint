import type { ErrorBoundaryProps, LoaderArgs, PendingProps, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import { z } from 'zod'

type Module = typeof import('./filtered')

export const params = z.object({ id: z.string().transform(Number) })
export const search = z.object({ tags: z.array(z.string()).default([]) })

export function loader({ params, search }: LoaderArgs<Module>) {
  return { id: params.id, count: search.tags.length }
}

export function select(_state: unknown, { params, search, loaderData }: SelectArgs<Module>) {
  return { label: params.id.toFixed() + search.tags.join(',') + loaderData.count }
}

export function Pending({ params }: PendingProps<Module>) {
  return params.id.toFixed()
}

export function ErrorBoundary({ search, error }: ErrorBoundaryProps<Module>) {
  return search.tags.join(',') + error.message
}

export default function Filtered({ data }: RouteProps<Module>) {
  return <p>{data.label}</p>
}
