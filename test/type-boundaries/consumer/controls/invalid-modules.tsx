import type { ActionArgs, ComponentProps, LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import { action, Link, useNavigate } from '@reduxjs/waypoint'
import { z } from 'zod'

type Module = typeof import('./invalid-modules')

export function loader() {
  return { title: 'Projects' }
}

export async function select(_state: unknown, { loaderData }: SelectArgs<Module>) {
  return { title: loaderData.title }
}

export default function Project({ data }: RouteProps<Module>) {
  return <h1>{data.title}</h1>
}

declare const mixed: RouteProps<{ loader: () => { id: string } | null; select: () => { id: string } }>
void mixed.data.id

declare const malformed: LoaderArgs<{ params: { id: string } }>
void malformed.params.id

declare function Card(props: ComponentProps<{}, { date: Date }>): null
void (<Card />)

export const params = z.object({ id: z.coerce.number() })
const raw = z.object({ id: z.string() })

export const actions = {
  unannotated: action({
    input: z.string(),
    handler(_, { params }) {
      return params.id
    },
  }),
  wrong: action({
    input: z.string(),
    handler(_, { params }: ActionArgs<{ params: typeof raw }>) {
      return params.id
    },
  }),
}
declare const calls: RouteProps<Module>['actions']
void calls.wrong('example')

export function InvalidDestinations() {
  const navigate = useNavigate()
  return (
    <Link to="/users/:user-id" onClick={() => navigate('/files/*/edit')}>
      Invalid
    </Link>
  )
}
