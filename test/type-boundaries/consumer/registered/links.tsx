import type { LinkProps, SelectArgs } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert'
import type { routes } from '../server/routes'

import { Form, Link, useNavigate, useRouteData } from '@reduxjs/waypoint'

declare module '@reduxjs/waypoint' {
  interface NamedRouteModules {
    project: typeof import('../server/project')
  }

  interface Register {
    routes: typeof routes
  }
}

type Project = typeof import('../server/project')
type Pattern =
  | '/'
  | '/about'
  | '/projects/'
  | '/projects/:projectId'
  | '/projects/:projectId/files/*'
  | '/plugins'
  | `/plugins/${string}`

export type EmittedPatterns = Expect<Equal<(typeof routes)[number]['pattern'], Pattern>>
export type LookupPatterns = Expect<Equal<Parameters<typeof useRouteData<Project>>[0], Pattern>>

type PatternFor<File extends string> = Extract<(typeof routes)[number], { file: File }>['pattern']

export type LayoutPattern = Expect<Equal<PatternFor<'./section.tsx'>, '/projects/'>>
export type ProjectPattern = Expect<Equal<PatternFor<'./project.tsx'>, '/projects/:projectId'>>
export type OverviewPatterns = Expect<Equal<PatternFor<'./overview.tsx'>, '/projects/:projectId' | '/about'>>
export type FilesPattern = Expect<Equal<PatternFor<'./files.tsx'>, '/projects/:projectId/files/*'>>
export type PluginPattern = Expect<Equal<PatternFor<'./plugin.tsx'>, `/plugins/${string}`>>

export function select(_state: unknown, { routeData }: SelectArgs<{}>) {
  const project = routeData<Project>('/projects/:projectId')
  const named = routeData('project')

  // @ts-expect-error A selector names the whole pattern, including its parent.
  routeData<Project>('/:projectId')
  // @ts-expect-error A registered pattern cannot supply the module type.
  routeData('/projects/:projectId')

  return { id: project.params.projectId?.trim(), path: named.loaderData.path }
}

function ButtonLink<const To extends string>(props: LinkProps<To>) {
  return <Link {...props} className="button" />
}

export function ProjectLinks({ projectId, path }: { projectId: string; path: string }) {
  useRouteData<Project>('/projects/:projectId')
  const named = useRouteData('project')

  // @ts-expect-error Registered names do not enable lookup by an unregistered pattern.
  useRouteData<Project>('/project')
  // @ts-expect-error A registered pattern is not a route ID.
  useRouteData('about')
  // @ts-expect-error Static patterns also have to exist for a data lookup.
  useRouteData<Project>('/abuot')
  // @ts-expect-error Data lookups take a pattern, not a concrete URL.
  useRouteData<Project>('/projects/42')
  // @ts-expect-error The module type is still required.
  useRouteData('/projects/:projectId')

  const navigate = useNavigate()

  function go<const To extends string>(...args: Parameters<typeof navigate<To>>) {
    navigate<To>(...args)
  }

  navigate('/projects/:projectId', { params: { projectId } })
  navigate('/projects/:projectId/files/*?next=/:id#top', { params: { projectId, '*': 'a/b' } })
  navigate('/plugins/notes/:id', { params: { id: projectId } })
  go('/projects/:projectId', { params: { projectId } })

  const destination = projectId ? '/projects/:projectId' : '/projects/:projectId/files/*'
  go(destination, { params: { projectId, '*': 'notes' } })
  // @ts-expect-error The wrapper must account for the files route's splat.
  go(destination, { params: { projectId } })

  // @ts-expect-error A dynamic plugin route does not widen other branches.
  navigate('/plugns/notes/:id', { params: { id: projectId } })
  // @ts-expect-error A query and fragment cannot hide a misspelled template.
  navigate('/projets/:projectId?view=all#top', { params: { projectId } })
  // @ts-expect-error A valid branch cannot hide an unregistered template.
  navigate(projectId ? '/projects/:projectId' : '/other/:projectId', { params: { projectId } })
  // @ts-expect-error A splat requires the remaining path.
  navigate('/projects/:projectId/files/*', { params: { projectId } })
  // @ts-expect-error Parameter names are part of the pattern, even through a wrapper.
  go('/projects/:id', { params: { id: projectId } })
  // @ts-expect-error The wrapper retains the required options.
  go('/projects/:projectId')

  navigate('/projects/42')
  navigate(`/projects/${projectId}/files/a`)
  navigate(path)
  navigate(path, { params: { projectId } })
  navigate('../edit')
  navigate('?return=/:id')
  navigate('#/*')
  navigate('//example.org/:id')
  navigate('https://example.org/files/*')

  return (
    <>
      <Form method="get" action="/projects/:projectId" params={{ projectId }} />
      {/* @ts-expect-error A GET form checks the registered parameter name. */}
      <Form method="get" action="/projects/:id" params={{ id: projectId }} />
      <Link to="/projects/:projectId" params={{ projectId }}>
        {named.data.heading}
      </Link>
      <ButtonLink to="/projects/:projectId/files/*?tab=files#top" params={{ projectId, '*': 'a/b' }} />
      <ButtonLink to={destination} params={{ projectId, '*': 'notes' }} />
      {/* @ts-expect-error The files route requires the splat as well as the shared projectId. */}
      <ButtonLink to={destination} params={{ projectId }} />
      <Link to={`/projects/${projectId}`} />
      <Link to="/other?return=/:id#/*" />
      <ButtonLink to={path} params={{ projectId }} />
      <Link to="../edit" />
      <Link to="https://example.org/:name" />
      {/* @ts-expect-error The name of the route is misspelled. */}
      <Link to="/projets/:projectId" params={{ projectId }} />
      {/* @ts-expect-error A wrapper also checks the full nested pattern. */}
      <ButtonLink to="/projects/:projectId/file/*" params={{ projectId, '*': 'a/b' }} />
      {/* @ts-expect-error A registered pattern still requires its parameter. */}
      <Link to="/projects/:projectId?edit" />
      {/* @ts-expect-error A wrapper requires both the parent parameter and the splat. */}
      <ButtonLink to="/projects/:projectId/files/*" params={{ '*': 'a/b' }} />
    </>
  )
}
