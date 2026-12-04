import type { StandardSchemaV1 } from '@standard-schema/spec'
import type { ReactNode } from 'react'

import type { DefaultStore } from '../store'
import type { ComponentInputRecord } from './component-inputs'

export type RawParams = Readonly<Record<string, string | undefined>>
export type RawSearch = Readonly<Record<string, string | readonly string[] | undefined>>

/** Read only the named schema export. Inferring inputs never depends on a loader or selector return type. */
type SchemaOutput<Schema, Raw> = Schema extends StandardSchemaV1
  ? StandardSchemaV1.InferOutput<Schema>
  : Schema extends undefined
    ? Raw
    : never

type InputOf<Module, Key extends PropertyKey, Raw> =
  Module extends Record<Key, infer Schema> ? SchemaOutput<Schema, Raw> : Raw

type ModuleInputs<Module> = {
  params: InputOf<Module, 'params', RawParams>
  search: InputOf<Module, 'search', RawSearch>
}

/** Used at the runtime binding boundary, where each file can declare different schemas. */
export type InputSchemas = { params: StandardSchemaV1; search: StandardSchemaV1 }
export type ParsedInputs = ModuleInputs<InputSchemas>

/** Validated inputs are available before a module starts loading. */
export type PendingProps<Module = unknown> = ModuleInputs<Module>

/** An inherited Error receives the inputs of the module that exports it. */
export type ErrorProps<Module = unknown> = ModuleInputs<Module> & { error: { readonly message: string } }

type CallerArgs<Inputs> = [Inputs] extends [never] ? {} : { props: Inputs }

/** Use the host's Fetch types without requiring DOM or Node globals in every compilation. */
type FetchInstance<Name extends 'Request' | 'Response'> =
  typeof globalThis extends Record<Name, { prototype: infer Instance }> ? Instance : never

/**
 * Inputs for a route's server loader. Inferring inputs from schema exports alone lets its return type be inferred even
 * when the argument is typed with LoaderArgs<typeof import('./project')>. Pass the
 * application's inferred store type to access its reducers and dispatch extensions.
 */
export type LoaderArgs<Module, AppStore = DefaultStore, Inputs extends object = never> = CallerArgs<Inputs> &
  ModuleInputs<Module> & {
    store: AppStore
    /** Shared by the matched loaders. Its signal follows the incoming request and cancellation of the document response. */
    request: FetchInstance<'Request'>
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
 * promise until its fulfilled value has been observed by the renderer. A retry uses the
 * current Redux state. Keep promise identities stable across calls. loaderData retains
 * the loader's raw fields.
 */
export type SelectArgs<Module, Inputs extends object = never> = CallerArgs<Inputs> &
  ModuleInputs<Module> &
  LoaderFields<Module> & {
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
  ? ModuleInputs<Module> &
      LoaderFields<Module> & {
        children: ReactNode
        data: ProjectedData<Module, LoaderFields<Module>['loaderData']>
      }
  : never

declare const callerInputs: unique symbol
type Injected = 'params' | 'search' | 'data' | 'loaderData'

/** The implementation receives its caller's plain JSON inputs and Waypoint's module projection.
 * The Waypoint JSX runtime exposes only the branded inputs at a JSX call site. Object fields
 * set to undefined are omitted. Numbers must be finite, and negative zero is delivered as zero.
 */
export type ComponentProps<Module, Inputs extends object> =
  Extract<keyof Inputs, Injected> extends never
    ? [Inputs] extends [ComponentInputRecord<Inputs>]
      ? Inputs & Pick<RouteProps<Module>, Injected> & { readonly [callerInputs]: Inputs }
      : never
    : never

export type ManagedAttributes<Component, Props> = Props extends { readonly [callerInputs]: infer Inputs }
  ? Inputs & { [Key in Injected]?: never }
  : import('react').JSX.LibraryManagedAttributes<Component, Props>
