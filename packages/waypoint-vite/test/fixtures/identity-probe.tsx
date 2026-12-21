import type { ErrorBoundaryProps, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { State } from './presentation-store'

import { useDispatch } from 'react-redux'

type Module = typeof import('./identity-probe')

/** Pattern lookups only check whether a route is there, so any module type will do. */
type AnyRoute = Record<never, never>

/** The routes the probe can look up. Redux chooses one after hydration, so only the browser runs the lookup. */
const targets = {
  layout: '/',
  team: '/teams/:team',
  named: 'team',
  vault: '/teams/:team/vault/:vault',
  group: '/groups/:group',
  elsewhere: '/elsewhere',
} as const

function isTarget(field: string): field is keyof typeof targets {
  return Object.hasOwn(targets, field)
}

export function select(state: State, { routeData }: SelectArgs<Module>) {
  if (!isTarget(state.field)) return { found: 'Found nothing yet' }

  const target = targets[state.field]
  if (target === 'team') return { found: routeData(target).loaderData.name }

  routeData<AnyRoute>(target)
  return { found: `Found ${target}` }
}

function Targets() {
  const dispatch = useDispatch()

  return (
    <nav aria-label="Targets">
      {Object.keys(targets).map((target) => (
        <button key={target} onClick={() => dispatch({ type: 'choose/' + target })}>
          Read {target}
        </button>
      ))}
    </nav>
  )
}

export function ErrorBoundary({ error }: ErrorBoundaryProps) {
  return (
    <section>
      <p id="probe-error">Probe error: {error.message}</p>
      <Targets />
    </section>
  )
}

export default function IdentityProbe({ data }: RouteProps<Module>) {
  return (
    <section>
      <p id="probe">{data.found}</p>
      <Targets />
    </section>
  )
}
