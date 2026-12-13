import type { RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import { redirect } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'

test('redirect returns the host Response and accepts its header forms', () => {
  expectTypeOf(redirect('/')).toEqualTypeOf<Response>()

  redirect('/notes', { status: 301, headers: { 'Set-Cookie': 'session=one' } })
  redirect('/projects', { status: 302, headers: new Headers() })
  redirect('/sign-in', { status: 303, headers: [['Set-Cookie', 'session=two']] })
  redirect('/moved', { status: 307 })
  redirect('/moved', { status: 308 })

  // @ts-expect-error Only redirect statuses are allowed.
  redirect('/', { status: 304 })
  // @ts-expect-error A header pair includes its value.
  redirect('/', { headers: [['Set-Cookie']] })
  // @ts-expect-error Redirects have no client history options.
  redirect('/', { replace: true })
  // @ts-expect-error Scroll behavior belongs to client navigation.
  redirect('/', { scroll: false })
})

test('unregistered templates infer their own parameters from the pathname alone', () => {
  redirect('/projects/:id?next=/:other#/*', { params: { id: 'a' } })
  redirect('/projects/:id/files/*', { params: { id: 'a', '*': 'b/c' }, search: { page: 1, active: true } })
  redirect('/sign-in', { search: { next: '/notes' } })
  redirect('/sign-in?next=/:id#/*')

  function fromRuntime(to: string) {
    redirect(to)
    redirect(to, { params: { id: 'a' } })
    redirect(`/projects/${to}`)
  }
  expectTypeOf(fromRuntime).toBeFunction()

  // @ts-expect-error Templates require options.
  redirect('/projects/:projectId')
  // @ts-expect-error Status alone cannot supply the path parameter.
  redirect('/projects/:projectId', { status: 303 })
  // @ts-expect-error The parameter name is projectId.
  redirect('/projects/:projectId', { params: { id: 'a' } })
  // @ts-expect-error The splat needs its own string value.
  redirect('/projects/:id/files/*', { params: { id: 'a' } })
  // @ts-expect-error A concrete path takes no parameters.
  redirect('/projects/42?next=/:name', { params: { name: 'a' } })
  // @ts-expect-error A malformed parameter name cannot be interpolated.
  redirect('/projects/:bad-id', { params: { 'bad-id': 'a' } })
  // @ts-expect-error A splat must be terminal.
  redirect('/files/*/more', { params: { '*': 'a' } })
  // @ts-expect-error Outgoing search fields are scalar.
  redirect('/projects', { search: { tags: ['a', 'b'] } })
})

test('rejects literal destinations that cannot be internal redirects', () => {
  // @ts-expect-error Absolute URLs are reserved for native Response APIs.
  redirect('https://example.com/')
  // @ts-expect-error A second slash introduces a host.
  redirect('//example.com')
  // @ts-expect-error A backslash can act as a slash.
  redirect('/\\example.com')
  // @ts-expect-error URL parsers strip tabs.
  redirect('/\t/example.com')
  // @ts-expect-error Redirects cannot resolve relative to a route.
  redirect('../projects')
  // @ts-expect-error A bare relative path has no root.
  redirect('projects')
  // @ts-expect-error An empty destination has no path.
  redirect('')
  // @ts-expect-error A standalone query has no path.
  redirect('?page=1')
  // @ts-expect-error A standalone fragment has no path.
  redirect('#top')
})

test('middleware and loader branches accept a redirect as a native response', () => {
  const requireUser: RequestMiddleware = () => redirect('/sign-in')

  function loader(signedIn: boolean) {
    if (!signedIn) return redirect('/sign-in')
    return { user: 'Ada' }
  }

  expectTypeOf(requireUser).toBeFunction()
  expectTypeOf<RouteProps<{ loader: typeof loader }>['loaderData']>().toEqualTypeOf<{ user: string }>()
})
