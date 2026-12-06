import type { LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import { createContextKey } from '@reduxjs/waypoint'
import { z } from 'zod'

type Module = typeof import('./guarded')

export type Member = { name: string; projectId: number }

export const currentMember = createContextKey<Member>('current member')

export const params = z.object({ id: z.coerce.number() })

/** Answer 401 unless the request names a member, then share the member with the loader. */
const requireMember: RequestMiddleware<Module> = ({ params, request, context }) => {
  const name = request.headers.get('x-member')
  if (!name) return new Response(null, { status: 401 })

  context.set(currentMember, { name, projectId: params.id })
}

export const middleware: RequestMiddleware<Module>[] = [requireMember]

export function loader({ context }: LoaderArgs<Module>) {
  return { member: context.get(currentMember) }
}

export default function Guarded({ data }: RouteProps<Module>) {
  return (
    <p>
      {data.member.name} works on project {data.member.projectId}
    </p>
  )
}
