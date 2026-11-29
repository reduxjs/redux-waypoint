import type { ReactNode } from 'react'

/** Local module exports do not identify a URL pattern. A given parameter may be absent. */
type ModuleParams = Readonly<Record<string, string | undefined>>

/** Use the host's Fetch type without requiring DOM or Node globals in every compilation. */
type FetchRequest = typeof globalThis extends { Request: { prototype: infer Request } } ? Request : never

/**
 * Inputs for a route's server loader. The module parameter is reserved for local schema
 * inference. Keeping it independent of the loader lets its return type be inferred even
 * when the argument is typed with LoaderArgs<typeof import('./project')>.
 */
export type LoaderArgs<_Module> = {
  request: FetchRequest
  params: ModuleParams
}

/** Validate the entire awaited result, including every branch of a union. */
type LoaderRecord<Result> = [Result] extends [Record<string, unknown>] ? Result : never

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
