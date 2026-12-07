import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { useRouteData } from '@reduxjs/waypoint'
import * as v from 'valibot'

type Module = typeof import('./TeamCard')
type Team = typeof import('../team')
type Inputs = { label: string }

export const props = v.strictObject({ label: v.string() })

export function loader(_args: LoaderArgs<Module, AppStore, Inputs>) {
  return {}
}

/** The team renders this card above the board, so the card reads only the team. */
export default function TeamCard({ label }: ComponentProps<Module, Inputs>) {
  const team = useRouteData<Team>('/teams/:team')

  return <p className="card">{`${label} for ${team.params.team}, visit ${team.loaderData.visit}`}</p>
}
