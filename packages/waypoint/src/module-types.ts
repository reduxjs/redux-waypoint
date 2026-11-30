import type { ReactNode } from 'react'

import type { DefaultStore } from './store'

/** Local module exports do not identify a URL pattern. A given parameter may be absent. */
type ModuleParams = Readonly<Record<string, string | undefined>>

/** Route context available while a module's required fields are pending. */
export type PendingProps = { params: ModuleParams }

/** Route context and a public message for a failed module or one of its descendants. */
export type ErrorProps = { params: ModuleParams; error: { readonly message: string } }

/** Use the host's Fetch types without requiring DOM or Node globals in every compilation. */
type FetchInstance<Name extends 'Request' | 'Response'> =
  typeof globalThis extends Record<Name, { prototype: infer Instance }> ? Instance : never

/**
 * Inputs for a route's server loader. The module parameter is reserved for local schema
 * inference. Keeping it independent of the loader lets its return type be inferred even
 * when the argument is typed with LoaderArgs<typeof import('./project')>. Pass the
 * application's inferred store type to access its reducers and dispatch extensions.
 */
export type LoaderArgs<_Module, AppStore = DefaultStore> = {
  store: AppStore
  request: FetchInstance<'Request'>
  params: ModuleParams
}

type NonRecordObject = readonly unknown[] | CallableFunction | FetchInstance<'Response'>

/**
 * Interfaces can describe fields without declaring an index signature. Require every union
 * member to be an object, and reject the whole result if any member has a known non-record
 * shape. Checking whether an object has a plain prototype requires runtime validation.
 */
type LoaderRecord<Result> = [Result] extends [object]
  ? [Extract<Result, NonRecordObject>] extends [never]
    ? Result
    : never
  : never

/** Await each field independently, preserving any promises inside its resolved value. */
type ResolvedFields<Fields> = { [Key in keyof Fields]: Awaited<Fields[Key]> }

type PropsWithData<Fields> = {
  params: ModuleParams
  children: ReactNode
  loaderData: Fields
  data: ResolvedFields<Fields>
}

/**
 * Props for a route component, derived from its own module exports. `loaderData` holds
 * the returned record once the loader itself settles. `data` fulfills its top-level
 * fields. A module without a loader gets an empty record for both views.
 */
export type RouteProps<Module> = Module extends { loader: (...args: never[]) => infer Result }
  ? PropsWithData<LoaderRecord<Awaited<Result>>>
  : 'loader' extends keyof Module
    ? never
    : PropsWithData<Record<never, never>>
