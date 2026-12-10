import type { ErrorBoundaryProps, LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { State } from './presentation-store'

import * as v from 'valibot'

type Module = typeof import('./identity-team')

export const search = v.object({ tab: v.optional(v.string(), 'overview') })

export async function loader({ params }: LoaderArgs<Module>) {
  await Promise.resolve()

  const motto = new Promise<string>((resolve) => setTimeout(() => resolve(`Motto of ${params.team}`), 50))
  return { name: `Team ${params.team}`, motto }
}

export function select(state: State, { loaderData }: SelectArgs<Module>) {
  return { name: loaderData.name, title: state.title }
}

export function ErrorBoundary({ error }: ErrorBoundaryProps) {
  return <p id="team-error">Team error: {error.message}</p>
}

export default function IdentityTeam({ data, children }: RouteProps<Module>) {
  return (
    <section id="team">
      <h1>{data.name}</h1>
      {children}
    </section>
  )
}
