import type { LinkProps, SelectArgs } from '@reduxjs/waypoint'

import { Link, useNavigate, useRouteData } from '@reduxjs/waypoint'

type Project = typeof import('../server/project')

// The sibling registered project uses :projectId. Its registration must not constrain this application.
export function select(_state: unknown, { routeData }: SelectArgs<{}>) {
  return routeData<Project>('/projects/:id').params
}

export function Destinations({ id, path }: { id: string; path: string }) {
  const navigate = useNavigate()
  const project = useRouteData<Project>('/projects/:id')

  return (
    <>
      <Link to={`/projects/${id}`} onClick={() => navigate('/projects/:id', { params: { id } })}>
        {project.data.heading}
      </Link>
      <Link to="/projects/:id/files/*?tab=files#top" params={{ id, '*': 'notes/log' }}>
        Files
      </Link>
      <Link to={path} onClick={() => navigate(`/projects/${id}/edit`)}>
        Edit
      </Link>
      {/* @ts-expect-error A named parameter requires a value, even when the URL has a query. */}
      <Link to="/projects/:id?edit" />
      {/* @ts-expect-error The parameter is named id. */}
      <Link to="/projects/:id" params={{ name: id }} />
    </>
  )
}

/** Forward the generic props through Waypoint JSX without repeating either the template or its parameter type. */
export function ButtonLink<const To extends string>(props: LinkProps<To>) {
  return <Link {...props} className="button" />
}

export function WrappedDestinations({ id, path }: { id: string; path: string }) {
  return (
    <>
      <ButtonLink to="/projects/:id" params={{ id }} target="_blank">
        Project
      </ButtonLink>
      <ButtonLink to={`/projects/${id}`} />
      <ButtonLink to={path} params={{ id }} replace />
      <ButtonLink to="../edit" search={{ tab: 'edit' }} />
      <ButtonLink to="/files/*" params={{ '*': 'a/b' }} />
      {/* @ts-expect-error Splat values must be strings. */}
      <ButtonLink to="/files/*" params={{ '*': 42 }} />
      {/* @ts-expect-error The wrapper retains the template's required parameter. */}
      <ButtonLink to="/projects/:id" />
      {/* @ts-expect-error The wrapper cannot substitute another parameter name. */}
      <ButtonLink to="/projects/:id" params={{ wrong: id }} />
      {/* @ts-expect-error A wrapper rejects a malformed template at the call site. */}
      <ButtonLink to="/files/*/edit" />
    </>
  )
}
