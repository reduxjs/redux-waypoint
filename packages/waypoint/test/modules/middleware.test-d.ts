import type {
  ComponentProps,
  ContextKey,
  ErrorBoundaryProps,
  LoaderArgs,
  MiddlewareContext,
  PendingProps,
  RequestContext,
  RequestMiddleware,
  RequestMiddlewareArgs,
  RouteProps,
  SelectArgs,
} from '@reduxjs/waypoint'

import type { Member } from '../fixtures/module-types/guarded'

import { createContextKey, documentRendering } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'

import { currentMember, middleware } from '../fixtures/module-types/guarded'

type Guarded = typeof import('../fixtures/module-types/guarded')

test('loaders read request context values but cannot set them', () => {
  expectTypeOf<LoaderArgs<Guarded>['context']>().toEqualTypeOf<RequestContext>()

  function readMember({ context }: LoaderArgs<Guarded>) {
    // @ts-expect-error Only middleware sets request context values.
    context.set(currentMember, { name: 'Ada', projectId: 1 })

    return context.get(currentMember)
  }

  expectTypeOf(readMember).returns.toEqualTypeOf<Member>()
})

test('a key types the value it reads and sets, and keys are invariant', () => {
  expectTypeOf(currentMember).toEqualTypeOf<ContextKey<Member>>()
  expectTypeOf<ContextKey<Member>>().not.toExtend<ContextKey<Member | null>>()
  expectTypeOf<ContextKey<Member | null>>().not.toExtend<ContextKey<Member>>()

  const setMember: RequestMiddleware = ({ context }) => {
    // @ts-expect-error A member needs its project ID.
    context.set(currentMember, { name: 'Ada' })
  }

  expectTypeOf(setMember).toExtend<RequestMiddleware>()
})

test('the key alone decides the value type, so an object value can have literal fields', () => {
  const access = createContextKey<{ role: 'admin' | 'member'; projectId: number }>('access')

  const grantAccess: RequestMiddleware = ({ context }) => {
    context.set(access, { role: 'admin', projectId: 1 })

    // @ts-expect-error The key allows only admins and members.
    context.set(access, { role: 'owner', projectId: 1 })
  }

  expectTypeOf(grantAccess).toExtend<RequestMiddleware>()
})

test('middleware chooses a streamed or complete document, and loaders can read the choice', () => {
  expectTypeOf(documentRendering).toEqualTypeOf<ContextKey<'streaming' | 'complete'>>()

  const completeDocument: RequestMiddleware = ({ context }) => {
    context.set(documentRendering, 'complete')

    // @ts-expect-error A document either streams or arrives complete.
    context.set(documentRendering, 'partial')
  }

  expectTypeOf(completeDocument).toExtend<RequestMiddleware>()
  expectTypeOf(({ context }: LoaderArgs<Guarded>) => context.get(documentRendering)).returns.toEqualTypeOf<
    'streaming' | 'complete'
  >()
})

test('application middleware receives the request and context, but no URL inputs', () => {
  expectTypeOf<RequestMiddlewareArgs>().toEqualTypeOf<{ request: Request; context: MiddlewareContext }>()
  expectTypeOf<RequestMiddlewareArgs>().not.toHaveProperty('params')
})

test('route middleware receives raw URL inputs, even in a self-referencing module', () => {
  type Args = Parameters<Guarded['middleware'][number]>[0]

  expectTypeOf<Args['params']>().toEqualTypeOf<Readonly<Record<string, string | undefined>>>()
  expectTypeOf<Args['search']>().toEqualTypeOf<Readonly<Record<string, string | readonly string[] | undefined>>>()
  expectTypeOf<Args['context']>().toEqualTypeOf<MiddlewareContext>()
  expectTypeOf<RequestMiddlewareArgs<unknown>['params']>().toEqualTypeOf<Readonly<Record<string, string | undefined>>>()
})

test('middleware without a module receives no URL inputs, so it can join any route’s middleware', () => {
  const session: RequestMiddleware = ({ request }) => {
    if (!request.headers.has('cookie')) return new Response(null, { status: 401 })
  }
  const audit: RequestMiddleware = async ({ request }, next) => {
    const response = await next()
    response.headers.set('X-Audited', new URL(request.url).pathname)
  }

  const routeMiddleware: RequestMiddleware<Guarded>[] = [session, audit, ...middleware]
  expectTypeOf(routeMiddleware).toEqualTypeOf<Guarded['middleware']>()
})

test('middleware joins only a chain that gives it the inputs its type expects', () => {
  // Application middleware runs before matching, so it receives no params.
  expectTypeOf<RequestMiddleware<Guarded>>().not.toExtend<RequestMiddleware>()

  expectTypeOf<RequestMiddleware<unknown>>().toEqualTypeOf<RequestMiddleware<Guarded>>()
  expectTypeOf<({ params }: { params: { id: number } }) => void>().not.toExtend<RequestMiddleware<Guarded>>()
})

test('middleware answers only with a Response or nothing', () => {
  expectTypeOf<() => Response>().toExtend<RequestMiddleware>()
  expectTypeOf<() => Promise<void>>().toExtend<RequestMiddleware>()

  expectTypeOf<() => number>().not.toExtend<RequestMiddleware>()
  expectTypeOf<() => Promise<string>>().not.toExtend<RequestMiddleware>()
})

test('browser-visible props never receive the request context', () => {
  expectTypeOf<SelectArgs<Guarded>>().not.toHaveProperty('context')
  expectTypeOf<RouteProps<Guarded>>().not.toHaveProperty('context')
  expectTypeOf<PendingProps<Guarded>>().not.toHaveProperty('context')
  expectTypeOf<ErrorBoundaryProps<Guarded>>().not.toHaveProperty('context')
  expectTypeOf<ComponentProps<Guarded, { id: number }>>().not.toHaveProperty('context')
})

test('a middleware export leaves the route props unchanged', () => {
  // Compare the resolved properties. Omit gives the same props through a differently shaped intersection.
  expectTypeOf<RouteProps<Guarded>>().branded.toEqualTypeOf<RouteProps<Omit<Guarded, 'middleware'>>>()
  expectTypeOf<RouteProps<Guarded>['data']>().toEqualTypeOf<{ member: Member }>()
})
