import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import * as v from 'valibot'

type Module = typeof import('./ActivityNote')
type Inputs = { project: string; visit: number }

export const props = v.strictObject({ project: v.string(), visit: v.number() })

/** Each visit of the project has its own activity, which the project service sends when a test releases it. */
export async function loader({ props, request }: LoaderArgs<Module, AppStore, Inputs>) {
  const id = encodeURIComponent(`${props.project}-v${props.visit}`)
  const response = await fetch(new URL(`/projects/${id}/activity`, process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })
  if (!response.ok) throw new Error(`The activity for visit ${props.visit} is unavailable`)

  return { activity: await response.text() }
}

export function Pending({ visit }: Inputs) {
  return <p className="activity">{`Loading activity for visit ${visit}`}</p>
}

export default function ActivityNote({ loaderData }: ComponentProps<Module, Inputs>) {
  return <p className="activity">{loaderData.activity}</p>
}
