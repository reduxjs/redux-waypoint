import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

import { listProjects } from '../projects.server'

export function loader() {
  return { projects: listProjects() }
}

export default function Home({ data }: RouteProps<typeof import('./home')>) {
  return (
    <ul>
      {data.projects.map((project) => (
        <li key={project.slug}>
          <Link to="/projects/:projectId" params={{ projectId: project.slug }}>
            {project.name}
          </Link>
        </li>
      ))}
    </ul>
  )
}
