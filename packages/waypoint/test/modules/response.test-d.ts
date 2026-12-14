import type { ComponentProps, ResponseRecord, RouteData, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { DiagnosticReason } from '../helpers/diagnostic'

import { response } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'

type User = { name: string }
declare const user: User

/** A route module with this loader. */
type Route<Loader> = { loader: Loader }

type LoaderReason =
  'Return a plain record from every loader branch. Only route loaders can answer with Response or response().'

test('response() accepts standard response options and canonical status names', () => {
  expectTypeOf(response({ user })).toEqualTypeOf<ResponseRecord<{ user: User }>>()
  expectTypeOf<ResponseInit>().toExtend<NonNullable<Parameters<typeof response<{ user: User }>>[1]>>()
  response({ user }, { status: 'created' })
  response({ user }, { status: 'not_found', statusText: 'Missing', headers: { 'X-User': '1' } })
  response({ user }, { status: 'non_authoritative_information' })
  // @ts-expect-error Only canonical names are accepted.
  response({ user }, { status: 'unprocessable_entity' })
  // @ts-expect-error Unknown names are not valid HTTP statuses.
  response({ user }, { status: 'missing' })

  response({ user }, { status: 404, statusText: 'Not Found' })
  response({ user }, { headers: new Headers({ 'Set-Cookie': 'session=token; HttpOnly' }) })
  response(
    { user },
    {
      headers: [
        ['Set-Cookie', 'a=1'],
        ['Set-Cookie', 'b=2'],
      ],
    },
  )
  response({ user }, { headers: { 'Cache-Control': 'private, max-age=60' } })

  // @ts-expect-error A header list has name and value pairs.
  response({ user }, { headers: [['Set-Cookie']] })
  // @ts-expect-error A numeric status must be a number.
  response({ user }, { status: '404' })
})

test('response() data is a record, as a loader returns', () => {
  // @ts-expect-error An array isn't a record of fields.
  response(['field'])
  // @ts-expect-error The record itself can't be a promise. Its fields can.
  response(Promise.resolve({ user }))
  // @ts-expect-error A Response answers instead of the page.
  response(new Response())
  // @ts-expect-error A response() result can't wrap another one.
  response(response({ user }))

  response({ user, activity: Promise.resolve(['joined']) })
})

test('a route’s views and selectors receive the unwrapped record of each branch', () => {
  async function loader(id: string | undefined) {
    if (id === 'gone') throw new Response('Gone', { status: 410 })
    if (id === undefined) return Response.redirect('https://example.com/')
    if (id === 'missing') return response({ project: null, activity: Promise.resolve([] as string[]) }, { status: 404 })

    return { project: { id }, activity: Promise.resolve(['created']) }
  }

  type Module = Route<typeof loader>
  type ProjectRecord =
    | { project: null; activity: Promise<string[]> }
    | { project: { id: string }; activity: Promise<string[]> }

  expectTypeOf<RouteProps<Module>['loaderData']>().toEqualTypeOf<ProjectRecord>()
  expectTypeOf<RouteProps<Module>['data']['activity']>().toEqualTypeOf<string[]>()
  expectTypeOf<SelectArgs<Module>['loaderData']>().toEqualTypeOf<ProjectRecord>()
  expectTypeOf<RouteData<Module>['loaderData']>().toEqualTypeOf<ProjectRecord>()
})

test('a field that only some branches have is optional in the others, as with plain records', () => {
  function plain(found: boolean) {
    if (!found) return { user }
    return { user, processing: true }
  }

  function wrapped(found: boolean) {
    if (!found) return response({ user }, { status: 404 })
    return response({ user, processing: true }, { status: 202 })
  }

  function mixed(found: boolean) {
    if (!found) return { user }
    return response({ user, processing: true }, { status: 202 })
  }

  type Branches = { user: User; processing?: never } | { user: User; processing: boolean }

  expectTypeOf<RouteProps<{ loader: typeof plain }>['loaderData']>().toEqualTypeOf<Branches>()
  expectTypeOf<RouteProps<Route<typeof wrapped>>['loaderData']>().toEqualTypeOf<Branches>()
  expectTypeOf<RouteProps<Route<typeof mixed>>['loaderData']>().toEqualTypeOf<Branches>()
  expectTypeOf<RouteProps<Route<typeof mixed>>['data']['processing']>().toEqualTypeOf<boolean | undefined>()
})

test('a loader’s return type can name a wider record than a branch returns', () => {
  type Profile = { user: User | null; tags: string[] }

  async function loader(id: string): Promise<ResponseRecord<Profile> | Profile | Response> {
    if (id === 'me') return Response.redirect('https://example.com/profile')
    if (id === 'missing') return response({ user: null, tags: [] }, { status: 404 })

    return { user, tags: ['admin'] }
  }

  expectTypeOf<RouteProps<Route<typeof loader>>['loaderData']>().toEqualTypeOf<Profile>()
})

test('a response() branch doesn’t make another invalid branch valid', () => {
  type Mixed<Other> = RouteProps<Route<() => ResponseRecord<{ user: User }> | Other>>
  type Issue<Other> = DiagnosticReason<Mixed<Other>['data' | 'loaderData']>

  expectTypeOf<Issue<undefined>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<Issue<null>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<Issue<() => string>>().toEqualTypeOf<LoaderReason>()
})

test('a loader that always answers with a native Response provides no data', () => {
  expectTypeOf<RouteProps<Route<() => Response>>['data' | 'loaderData']>().toBeNever()
  expectTypeOf<RouteProps<Route<() => Promise<Response>>>['data' | 'loaderData']>().toBeNever()
})

test('a managed component can’t answer with response() or a native Response', () => {
  type Component<Loader> = { loader: Loader; default: unknown }
  type ComponentData<Loader> = ComponentProps<Component<Loader>, {}>['data' | 'loaderData']

  expectTypeOf<DiagnosticReason<ComponentData<() => ResponseRecord<{ user: User }>>>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<
    DiagnosticReason<ComponentData<() => Promise<{ user: User } | Response>>>
  >().toEqualTypeOf<LoaderReason>()
  expectTypeOf<
    DiagnosticReason<SelectArgs<Component<() => ResponseRecord<{ user: User }>>, {}>['loaderData']>
  >().toEqualTypeOf<LoaderReason>()
})

test('a route loader typed as any gets the data that a component loader typed as any gets', () => {
  // oxlint-disable-next-line typescript/no-explicit-any
  type Untyped = () => any

  expectTypeOf<RouteProps<Route<Untyped>>['loaderData']>().toEqualTypeOf<
    ComponentProps<{ loader: Untyped; default: unknown }, {}>['loaderData']
  >()
})

test('a selector can’t return a response() result', () => {
  type Props = RouteProps<{ loader: () => { user: User }; select: () => ResponseRecord<{ user: User }> }>

  expectTypeOf<DiagnosticReason<Props['data']>>().toEqualTypeOf<'Return a plain record from every select branch.'>()
})

test('a diagnostic cannot itself be used as a valid loader or selector record', () => {
  type BadData = RouteProps<{ select: () => Promise<User> }>['data']
  type Loader = RouteProps<{ loader: () => User | BadData }>
  expectTypeOf<DiagnosticReason<Loader['data']>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<
    DiagnosticReason<RouteProps<{ select: () => BadData }>['data']>
  >().toEqualTypeOf<'Return a plain record from every select branch.'>()

  function wrap(data: BadData) {
    // @ts-expect-error A diagnostic is not a response record.
    return response(data)
  }
  expectTypeOf(wrap).toBeFunction()
})
