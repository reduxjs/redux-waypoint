import type { ReactNode } from 'react'

import type { DefaultStore } from '../store'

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
  /** Shared by the matched loaders. Its signal follows the incoming request and cancellation of the document response. */
  request: FetchInstance<'Request'>
  params: ModuleParams
}

type NonRecordObject = readonly unknown[] | CallableFunction | FetchInstance<'Response'> | { then: CallableFunction }

/**
 * Interfaces can describe fields without declaring an index signature. Require every union
 * member to be an object, and reject the whole result if any member has a known non-record
 * shape. Checking whether an object has a plain prototype requires runtime validation.
 */
type ModuleRecord<Result> = [Result] extends [object]
  ? [Extract<Result, NonRecordObject>] extends [never]
    ? Result
    : never
  : never

/** Await each field independently, preserving any promises inside its resolved value. */
type ResolvedFields<Fields> = { [Key in keyof Fields]: Awaited<Fields[Key]> }

/**
 * Derive the raw record from the loader alone. A selector can therefore refer to its own
 * module in SelectArgs without asking TypeScript to infer the selector's return type first.
 */
type LoaderFields<Module> = Module extends { loader: (...args: never[]) => infer Result }
  ? { loaderData: ModuleRecord<Awaited<Result>> }
  : 'loader' extends keyof Module
    ? never
    : { loaderData: Record<never, never> }

/**
 * Context for a synchronous module selector. Read a plain value directly, or suspend on a
 * promise until its fulfilled value has been observed in this request. A retry uses the
 * current Redux state. Keep promise identities stable across calls. loaderData retains
 * the loader's raw fields.
 */
export type SelectArgs<Module> = LoaderFields<Module> & {
  params: ModuleParams
  read<Value>(value: Value): Awaited<Value>
}

/** A selector must return its record synchronously. Only the record's top-level fields are awaited. */
type ProjectedData<Module, Raw> = [Raw] extends [never]
  ? never
  : Module extends { select: (...args: never[]) => infer Result }
    ? ResolvedFields<ModuleRecord<Result>>
    : 'select' extends keyof Module
      ? never
      : ResolvedFields<Raw>

/**
 * Props derived from a route's local module exports. loaderData holds the original record
 * once the loader settles. data fulfills the top-level fields returned by select, or by
 * the loader when the module has no selector. A module without a loader has empty loaderData.
 * For a union of modules, keep each loader's record paired with that same module's projection.
 */
export type RouteProps<Module> = Module extends unknown
  ? LoaderFields<Module> & {
      params: ModuleParams
      children: ReactNode
      data: ProjectedData<Module, LoaderFields<Module>['loaderData']>
    }
  : never
