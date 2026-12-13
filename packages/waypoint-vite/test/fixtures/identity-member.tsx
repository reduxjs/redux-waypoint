import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

import { useRouteData } from '@reduxjs/waypoint'
import { Suspense, use } from 'react'

type Module = typeof import('./identity-member')
type Team = typeof import('./identity-team')
type Layout = typeof import('./identity-layout')

/** The selector reads its team’s inputs and loader record. */
export function select(_state: unknown, { params, routeData }: SelectArgs<Module>) {
  const team = routeData<Team>('/teams/:team')
  const tab = typeof team.search.tab === 'string' ? team.search.tab : 'overview'

  return { summary: `${params.member} of ${team.params.team} on ${tab}, ${team.loaderData.name}` }
}

function Motto() {
  const team = useRouteData<Team>('/teams/:team')

  return <p id="member-motto">{use(team.loaderData.motto)}</p>
}

export default function IdentityMember({ data }: RouteProps<Module>) {
  const team = useRouteData<Team>('/teams/:team')
  const layout = useRouteData<Layout>('/')

  return (
    <section id="member">
      <p id="member-summary">{data.summary}</p>
      <p id="member-team">
        {team.data.name} in {layout.data.app}, title {team.data.title}
      </p>
      <Suspense fallback={<p id="member-motto">Loading motto</p>}>
        <Motto />
      </Suspense>
    </section>
  )
}
