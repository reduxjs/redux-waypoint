import type { RouteProps } from '@reduxjs/waypoint'

import { listProjects } from '../projects'

export function loader() {
  return { projects: listProjects() }
}

export default function ProjectsLayout({ data, children }: RouteProps<typeof import('./projects')>) {
  return (
    <>
      <h1>Projects</h1>
      <ul>
        {data.projects.map((project) => (
          <li key={project.id}>
            <a href={`/projects/${encodeURIComponent(project.id)}`}>{project.name}</a>
          </li>
        ))}
      </ul>
      {children}
    </>
  )
}
