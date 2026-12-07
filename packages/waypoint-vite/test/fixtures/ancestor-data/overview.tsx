import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { useRouteData } from '@reduxjs/waypoint'
import { useEffect, useLayoutEffect, useState } from 'react'

import ProjectStamp from './components/ProjectStamp'
import { HydrationMark } from './hydration'
import { nextVisit } from './visits.server'

type Module = typeof import('./overview')
type Project = typeof import('./project')

/** The overview counts its own loads, so a page shows when a new delivery has committed. */
export function loader({ params }: LoaderArgs<Module>) {
  return { visit: nextVisit(`overview/${params.id}`) }
}

/** A child without a selector of its own. It shows what the project renders. */
export default function Overview({ loaderData }: RouteProps<Module>) {
  const project = useRouteData<Project>('/projects/:id')
  const [count, setCount] = useState(0)
  const [stamped, setStamped] = useState(false)

  useEffect(() => {
    console.info('Overview mounted')
  }, [])

  useLayoutEffect(() => {
    console.info(`Overview shows ${project.params.id} | ${project.data.name} | visit ${project.loaderData.visit}`)
  })

  return (
    <section aria-label="Overview">
      <HydrationMark name="overview" />
      <h2 id="overview-name">{project.data.name}</h2>
      <p id="overview-title">{project.data.title}</p>
      <p id="overview-update">{project.data.update}</p>
      <p id="overview-visit">Visit {project.loaderData.visit}</p>
      <p id="overview-own-visit">Own visit {loaderData.visit}</p>
      <button onClick={() => setCount(count + 1)}>Overview count {count}</button>
      <ProjectStamp label="Server stamp" />
      <button onClick={() => setStamped(!stamped)}>Toggle stamp</button>
      {stamped && <ProjectStamp label="Browser stamp" />}
    </section>
  )
}
