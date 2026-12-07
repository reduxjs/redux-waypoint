import { useRouteData } from '@reduxjs/waypoint'

type Project = typeof import('./project')

/**
 * The overview has no loader or selector of its own. It reads the enclosing project route's validated `params` and
 * selected `data`, so it shows the star as soon as the project's selector sees it change.
 */
export default function Overview() {
  const project = useRouteData<Project>('/projects/:projectId')

  return (
    <>
      <p>{project.data.description}</p>
      <dl>
        <dt>Slug</dt>
        <dd>{project.params.projectId}</dd>
        <dt>Lead</dt>
        <dd>{project.data.lead}</dd>
        <dt>Starred</dt>
        <dd>{project.data.starred ? 'Yes' : 'No'}</dd>
      </dl>
    </>
  )
}
