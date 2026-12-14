import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { useRouteData } from '@reduxjs/waypoint'

type Module = typeof import('./TeamCard')
type Team = typeof import('../team')
type Inputs = { label: string }

export function loader(_args: ComponentLoaderArgs<Inputs, AppStore>) {
  return {}
}

/** The team renders this card above the board, so the card reads only the team. */
export default function TeamCard({ label }: ComponentProps<Module, Inputs>) {
  const team = useRouteData<Team>('/teams/:team')

  return <p className="card">{`${label} for ${team.params.team}, visit ${team.loaderData.visit}`}</p>
}
