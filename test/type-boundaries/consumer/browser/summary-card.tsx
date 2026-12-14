import type {
  ComponentLoaderArgs,
  ComponentProps,
  ErrorBoundaryProps,
  PendingProps,
  SelectArgs,
} from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import type { AppStore } from '../server/store'

type Module = typeof import('./summary-card')
type Inputs = { title: string; error?: string }

export async function loader({ props, store }: ComponentLoaderArgs<Inputs, AppStore>) {
  return { title: Promise.resolve(props.title), compact: store.getState().compact }
}

export function select(_state: unknown, { props, loaderData, read }: SelectArgs<Module, Inputs>) {
  return { heading: read(loaderData.title), compact: loaderData.compact, note: props.error }
}

export function Pending({ title, error }: PendingProps<Inputs>) {
  return <p title={error}>{title}</p>
}

export function ErrorBoundary({ title, error, retry }: ErrorBoundaryProps<Inputs>) {
  return (
    <button onClick={retry}>
      {title}: {error.message}
    </button>
  )
}

export default function SummaryCard({ data, children }: ComponentProps<Module, Inputs> & { children?: ReactNode }) {
  return <section aria-label={data.heading}>{children}</section>
}
