import type { ComponentProps, ErrorBoundaryProps, LoaderArgs, PendingProps, SelectArgs } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import type { AppStore } from '../server/store'

import { z } from 'zod'

type Module = typeof import('./schema-card')
type AppLoaderArgs<Module> = LoaderArgs<Module, AppStore>

/** Input inference only needs the schema export, even when an async loader precedes it. */
export async function loader({ props, store }: AppLoaderArgs<Module>) {
  return { title: Promise.resolve(props.title), compact: store.getState().compact }
}

export const props = z.looseObject({ title: z.string(), error: z.string().optional() })

export function select(_state: unknown, { props, loaderData, read }: SelectArgs<Module>) {
  return { heading: read(loaderData.title), compact: loaderData.compact, note: props.error }
}

export function Pending({ title, error }: PendingProps<Module>) {
  return <p title={error}>{title}</p>
}

export function ErrorBoundary({ title, error, retry }: ErrorBoundaryProps<Module>) {
  return (
    <button onClick={retry}>
      {title}: {error.message}
    </button>
  )
}

export default function SchemaCard({ data, children }: ComponentProps<Module> & { children?: ReactNode }) {
  return <section aria-label={data.heading}>{children}</section>
}
