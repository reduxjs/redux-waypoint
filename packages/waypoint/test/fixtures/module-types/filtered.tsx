import type { ErrorBoundaryProps, LoaderArgs, PendingProps, RouteProps, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./filtered')

export function loader({ params, search }: LoaderArgs<Module>) {
  const tags = search.tags
  return { id: Number(params.id), count: typeof tags === 'string' ? 1 : (tags?.length ?? 0) }
}

export function select(_state: unknown, { params, search, loaderData }: SelectArgs<Module>) {
  return { label: `${params.id} ${search.tags ?? ''} ${loaderData.count}` }
}

export function Pending({ params }: PendingProps<Module>) {
  return params.id ?? 'Loading'
}

export function ErrorBoundary({ search, error }: ErrorBoundaryProps<Module>) {
  return `${search.tags ?? ''} ${error.message}`
}

export default function Filtered({ data }: RouteProps<Module>) {
  return <p>{data.label}</p>
}
