import type { StandardSchemaV1 } from '@standard-schema/spec'
import type { JSX, JSXElementConstructor, ReactNode } from 'react'

import type { MiddlewareContext, RequestContext } from '../request-context'
import type { DefaultStore } from '../store'
import type { Action } from './action'
import type { ComponentInputRecord } from './component-inputs'
import type { QueryHandle, queryHandleIssue } from './query-handle'
import type { ResponseRecord, SomeResponseRecord } from './response'

declare const invalid: unique symbol

/** A failed authoring check. The private key prevents callers from supplying this type as props or loader data. */
interface Invalid<Reason extends string> {
  readonly [invalid]: Reason
}

/** Decoded path params before a route schema parses them. */
export type RawParams = Readonly<Record<string, string | undefined>>

/** Decoded query fields before schema validation. A repeated key has an array of values in URL order. */
export type RawSearch = Readonly<Record<string, string | readonly string[] | undefined>>

/**
 * Use the Standard Schema's output type when a schema is present. An undefined schema leaves the input raw.
 * Read only the schema export so inferring inputs never depends on the loader or selector return type.
 */
type InputOf<Module, Key extends 'params' | 'search', Raw> =
  Module extends Record<Key, infer Schema>
    ? [Schema] extends [StandardSchemaV1 | undefined]
      ? Schema extends StandardSchemaV1
        ? StandardSchemaV1.InferOutput<Schema>
        : Raw
      : Invalid<`Export ${Key} as a Standard Schema or omit it to use raw URL inputs.`>
    : Raw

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
export type ErrorProps<Module = unknown> = ModuleInputs<Module> & {
  /**
   * Waypoint's own message for the failure, such as "Unable to load this route." or "Unable to load this component.",
   * in development and production. The view never receives the thrown error or its message, so a failure can't put
   * server details on the page. The server logs a failed loader's error.
   */
  error: { readonly message: string }
  /** Run the current page's loaders again when the failed dependency has a known server producer. */
  retry?: () => void
}

/** Component loaders and selectors receive the caller's JSX props. Route modules have no caller props. */
type CallerArgs<Inputs> = [Inputs] extends [never] ? {} : { props: Inputs }

/** Use the host's Fetch types without requiring DOM or Node globals in every compilation. */
export type HostInstance<Name extends 'AbortSignal' | 'Request' | 'Response'> =
  typeof globalThis extends Record<Name, { prototype: infer Instance }> ? Instance : never

/** Arguments every server operation receives. */
type ServerArgs<Context> = {
  /**
   * The incoming request. Middleware's signal aborts when the client disconnects or the delivered response body ends.
   * A loader's signal also aborts when the page's body ends, rendering fails, or middleware discards the page.
   */
  request: HostInstance<'Request'>
  /** Server-only values that middleware set for this request. */
  context: Context
}

/**
 * Inputs for a route's server loader. Inferring inputs from schema exports alone lets its return
 * type be inferred even when the argument is typed with LoaderArgs<typeof import('./project')>.
 * Pass the application's inferred store type to access its reducers and dispatch extensions.
 *
 * The matched route loaders start together, and the page responds once all of their top-level results settle, so
 * work that a route loader awaits delays the response. A Promise in a field of the returned record is deferred: its
 * value streams to the browser when it settles, and only a complete document (see `documentRendering`) waits for it. A
 * HEAD request runs the route loaders too, and answers with the status and headers they choose without rendering.
 *
 * A managed component's loader also receives its caller's `props`. While a page renders, the loader shares the page's
 * store and runs after every route loader's top-level result has settled. Like a deferred field, its result delays
 * only a complete document. The browser can also load a component that exports a `props` schema, for props the page
 * didn't render. That request goes to the page's URL and runs the application and route middleware, then only this
 * loader, with a new store of its own that no route loader has seeded. Only the RTK Query results it settles reach the
 * browser. The browser chooses the URL and the props, so the loader must authorize its props, `params` and `search`
 * against what middleware put in `context`. The `props` schema must accept props as they are. Props that it accepts
 * only by coercing, transforming, removing or defaulting a field fail with the component's Error, without a retry, and
 * the loader doesn't run. Apply a default in the loader or the view instead.
 *
 * A component loader starts only while its response is still choosing what to show. When a component has an
 * asynchronous `props` schema and the response ends or finishes rendering before the schema decides, the loader never
 * runs and starts no RTK Query requests. Waypoint can't stop the schema itself, so it may still finish its work. Once a
 * loader has started, its RTK Query requests run until the response ends, as a route loader's do.
 */
export type LoaderArgs<Module, AppStore = DefaultStore, Inputs extends object = never> = CallerArgs<Inputs> &
  ModuleInputs<Module> &
  ServerArgs<RequestContext> & { store: AppStore }

/** An action declared on its own has no route from which to infer parsed URL inputs. */
type UnboundActionInputs = {
  [
    Key in 'params' | 'search'
  ]: Invalid<`Annotate the handler's second argument with ActionArgs<Module> to read ${Key}.`>
}

/**
 * The second argument of an action handler: the route's parsed inputs, the request, the request context and a store
 * created for this request. The store's state isn't sent to the browser. After a successful action, unless it declares
 * `revalidate: false`, the browser refreshes the page, so loaders read the change from where the action saved it.
 *
 * `request.signal` aborts when the client disconnects, but the handler keeps running. Pass the signal only to work
 * that is safe to stop partway through.
 */
export type ActionArgs<Module = unknown, AppStore = DefaultStore> = ([Module] extends [never]
  ? UnboundActionInputs
  : ModuleInputs<Module>) &
  ServerArgs<RequestContext> & { store: AppStore }

/**
 * A validation failure for one part of the input. `path` names the field, for example `['name']`. Issues reach the
 * browser and the page that answers an invalid form submission, so a message must not repeat a secret value.
 */
export type ActionIssue = { readonly message: string; readonly path?: readonly (string | number)[] }

/**
 * The outcome of calling an action from the browser.
 *
 * - `success`: the handler finished, and `data` is its result. The promise resolves once a page that Waypoint requested
 *   after the answer commits, or a refresh for it fails. If a navigation was loading, its destination commits first,
 *   then refreshes if it started loading before the answer arrived. Content that streams in after the page commits,
 *   such as a route behind its `Pending` view or a view's own Suspense boundary, can appear after the promise
 *   resolves. If the refresh fails, the result is still `success`: the action ran and shouldn't be sent again. An
 *   action declared with `revalidate: false` resolves as soon as its answer arrives and doesn't refresh the page,
 *   unless the user left the page, or a navigation or refresh started, before the answer arrived.
 * - `invalid`: the input failed the action's schema. The handler didn't run.
 * - `redirect`: middleware or the handler answered with a redirect. Waypoint navigates to `location` if the page that
 *   called the action is still showing and no other navigation is loading. The handler may have changed data before
 *   it redirected, so the page the user ends up on refreshes unless a page requested after the answer commits first,
 *   as the redirect's own navigation does when it commits. A document load reads the change without one.
 * - `failed`: the server answered with an error status, for example 401 or 403 from middleware, 404 for an action
 *   the route doesn't declare, or 500 for an unexpected error, whose details stay on the server. Waypoint doesn't
 *   refresh the page.
 *
 * The other results resolve as soon as the answer arrives.
 */
export type ActionResult<Data> =
  | { readonly status: 'success'; readonly data: Data }
  | { readonly status: 'invalid'; readonly issues: readonly ActionIssue[] }
  | { readonly status: 'redirect'; readonly location: string }
  | { readonly status: 'failed'; readonly code: number }

export type ActionOptions = {
  /**
   * Stop waiting for the answer. If it hasn't arrived, the promise rejects with the abort reason. The server may have
   * already run the action, so aborting doesn't undo it. After a success has arrived in full, aborting stops waiting
   * for the page to show the change: the promise resolves with the success, and any refresh continues.
   */
  signal?: HostInstance<'AbortSignal'>
}

/**
 * Call the action on the server. The input is optional when the schema accepts undefined. The promise rejects only
 * when no answer arrives or the answer cannot supply an action result. An unanswered request may still be running,
 * so it doesn't schedule a refresh. A successful native Response from the handler, or a success whose body never
 * arrives, rejects and schedules a refresh even for an action with `revalidate: false`. The handler finished and the
 * caller can't show its result. Waypoint never retries an action.
 */
export type ActionCall<Input, Data, Field extends string = string> = ((
  ...args: undefined extends Input ? [input?: Input, options?: ActionOptions] : [input: Input, options?: ActionOptions]
) => Promise<ActionResult<Data>>) &
  PreservedFields<Field>

declare const preservedField: unique symbol

/** Type-only metadata on a route callable. The runtime looks up the actual names in the registered form target. */
export type PreservedFields<Field extends string> = { readonly [preservedField]?: Field }

/** Compare only the URL inputs the handler requires. The route module does not identify the application's store. */
type HandlerInputs<Args> = Args extends UnboundActionInputs ? {} : Pick<Args, Extract<'params' | 'search', keyof Args>>

/** Direct calls can omit input. A form with no fields supplies the empty record. */
type CallerInput<Schema> = Schema extends StandardSchemaV1
  ? StandardSchemaV1.InferInput<Schema>
  : undefined | Record<string, never>

/** Check the handler against its owner here, after the module's action declarations have been inferred. */
type RouteAction<Declared, Module> =
  Declared extends Action<infer Schema, infer Result, infer Args, infer Field>
    ? ModuleInputs<Module> extends HandlerInputs<Args>
      ? ActionCall<CallerInput<Schema>, Exclude<Awaited<Result>, HostInstance<'Response'>>, Field>
      : Invalid<"Annotate the handler with this route's ActionArgs<Module> or accept its parsed params and search.">
    : never

/** A module that exports `actions` receives a callable for each one. */
type ActionProps<Module> = Module extends { actions: infer Actions }
  ? { actions: { readonly [Name in keyof Actions]: RouteAction<Actions[Name], Module> } }
  : {}

/**
 * Application middleware runs before matching, so only route middleware receives URL inputs. Spell out the inputs
 * instead of using `ModuleInputs`, so TypeScript compares them structurally.
 */
type MiddlewareInputs<Module> = [Module] extends [never]
  ? {}
  : { params: InputOf<Module, 'params', RawParams>; search: InputOf<Module, 'search', RawSearch> }

/** Arguments for `RequestMiddleware`. Omit `Module` for application middleware. */
export type RequestMiddlewareArgs<Module = never> = MiddlewareInputs<Module> & ServerArgs<MiddlewareContext>

type MiddlewareResult = HostInstance<'Response'> | void

type MiddlewareFunction<Inputs> = (
  args: Inputs & ServerArgs<MiddlewareContext>,
  next: () => Promise<HostInstance<'Response'>>,
) => MiddlewareResult | Promise<MiddlewareResult>

/**
 * Server request middleware for the application middleware module or a route module's `middleware` export. It is
 * distinct from Redux store middleware. Waypoint reads each `middleware` array once, when the server loads its module.
 *
 * A request runs the application middleware, matches the URL and validates its inputs, then runs the middleware of
 * each matched route file from root to leaf. Authorize before calling `next()`: the store and the matched loaders
 * start together inside it. An action's POST runs the same middleware.
 *
 * When a native form submission fails its action's schema, Waypoint answers with the page. Inside the POST's `next()`,
 * it runs the application and route middleware again for a GET of the same URL, with a new request context, then the
 * loaders. That GET keeps the POST's other headers, such as cookies and `Origin`. Its middleware decides whether the
 * page is shown, as it does for any GET, and sees the page's 422 from `next()`. The action doesn't run again. So
 * middleware can run twice for one submission: work it does for each request, such as counting it or rotating a
 * cookie, must allow for that, and it must not keep a lock across `next()` that the second run would wait for.
 *
 * Middleware can ask for a complete document instead of a streamed one by setting `documentRendering` in the context.
 * The page for an invalid native form submission starts as complete.
 *
 * Return nothing to continue, or return or throw a Response to answer the request without running loaders. `next()`
 * runs the rest of the chain once and resolves when its response headers are ready, while the body may still be
 * streaming. `request.signal` aborts when the delivered body ends or the client disconnects. If middleware answers
 * with another response after `next()`, the page keeps running until the delivered body ends, because a transform may
 * start reading the body from `next()` at any point. Waypoint then cancels that body unless something is still reading
 * it. After an error, or an answer without a body, Waypoint cancels it right away.
 *
 * Middleware that reads `params` or `search` must be typed for the parsed inputs of the route it joins. Middleware
 * without a `Module` receives no inputs and can join any route.
 */
export type RequestMiddleware<Module = never> =
  // Resolve the inputs through `infer` so TypeScript compares them instead of the `Module` arguments. Otherwise route
  // middleware could join the application chain, and middleware typed for raw strings could join a route whose
  // schema parses its params.
  MiddlewareInputs<Module> extends infer Inputs ? MiddlewareFunction<Inputs> : never

/** These are objects in TypeScript, but they aren't valid loader or selector records. */
type NonRecordObject =
  | readonly unknown[]
  | CallableFunction
  | HostInstance<'Response'>
  | SomeResponseRecord
  | Invalid<string>
  | { then: CallableFunction }

/**
 * Interfaces can describe the fields of a record without a string index signature. Accept them, and reject a
 * union if any member has a known invalid shape. The runtime still checks for a plain prototype.
 */
export type ModuleRecord<Result, Failure = never> = [Result] extends [object]
  ? [Extract<Result, NonRecordObject>] extends [never]
    ? Result
    : Failure
  : Failure

/** Await each field independently, preserving any promises inside its resolved value. */
type ResolvedFields<Fields> = [Fields] extends [Invalid<string>]
  ? Fields
  : { [Key in keyof Fields]: Awaited<Fields[Key]> }

/**
 * The record in each result of a route loader. `response()` wraps a record with response options, and a native Response
 * answers the request in place of the page, so it adds no record.
 */
type AnsweredRecord<Result> =
  Result extends ResponseRecord<infer Data, PropertyKey>
    ? Data
    : Result extends HostInstance<'Response'>
      ? never
      : Result

/** Every key that a member of the union has. */
type UnionKeys<Union> = Union extends unknown ? keyof Union : never

/**
 * TypeScript gives each object literal a function returns the other literals' keys as optional fields that are never
 * set, so a view can read a field that only some branches have, as `undefined`. The records that `response()` wraps
 * miss that step, so give each record of the union the same keys. Other members stay as they are, so that
 * `ModuleRecord` still rejects a union with a result that isn't a record.
 */
type WithUnionKeys<Union, All = Union> = Union extends object
  ? Union extends NonRecordObject
    ? Union
    : Union & { [Key in Exclude<UnionKeys<All>, keyof Union>]?: never } extends infer Record
      ? { [Key in keyof Record]: Record[Key] }
      : never
  : Union

/**
 * A route loader decides the response for the page, so it can answer with `response()` or a native Response. A
 * managed component's loader returns data for its own view, and one that answers this way fails, so its result is not
 * a record.
 */
type LoaderOwner = 'route' | 'component'

/** Unwrap what a route loader answers with. An `any` result has nothing to unwrap, so it's checked as it is. */
type LoaderRecord<Result, Owner extends LoaderOwner> = Owner extends 'component'
  ? Result
  : 0 extends 1 & Result
    ? Result
    : [Extract<Result, SomeResponseRecord>] extends [never]
      ? AnsweredRecord<Result>
      : WithUnionKeys<AnsweredRecord<Result>>

/** Check each declared field in every return branch. A field with an unknown or unresolved type has no known handle controls. */
type HandleFields<Fields> = Fields extends object
  ? { [Key in keyof Fields]-?: unknown extends Fields[Key] ? never : Extract<Fields[Key], QueryHandle> }[keyof Fields]
  : never

type CheckedLoaderFields<Fields> = [HandleFields<ModuleRecord<Fields>>] extends [never]
  ? ModuleRecord<
      Fields,
      Invalid<'Return a plain record from every loader branch. Only route loaders can answer with Response or response().'>
    >
  : Invalid<typeof queryHandleIssue>

/**
 * Infer the raw fields from the loader alone so a selector can refer to its own module without circular
 * inference. With no loader, the record is empty. A route that always answers with a Response never supplies data.
 */
type LoaderFields<Module, Owner extends LoaderOwner> = Module extends { loader: (...args: never[]) => infer Result }
  ? { loaderData: CheckedLoaderFields<LoaderRecord<Awaited<Result>, Owner>> }
  : 'loader' extends keyof Module
    ? { loaderData: Invalid<'Export loader as a function that returns a record or omit the export.'> }
    : { loaderData: Record<never, never> }

/**
 * Name a matched route by its full pattern, as the route tree declares it, for example `'/projects/:id'`. Waypoint
 * can't check that the pattern belongs to `Module`, so pass the route module's type, as in
 * `typeof import('./project')`. Without it, the pattern doesn't type-check.
 */
export type RoutePattern<Module> = [Module] extends [never]
  ? "Pass the route module type, for example <typeof import('./project')>."
  : `/${string}`

/**
 * A route selector reads the routes above it with `routeData`. Their loaders' top-level results settle before any
 * selector runs, so `params`, `search` and `loaderData` are ready at once. Read a deferred field with `read` to wait
 * for it too. If the field rejects, this route fails, and a retry runs the route that produced it again. A managed
 * component's selector can't read routes, because the same component can render under any route of the page. A
 * component names its caller inputs, `{}` when it takes none, so its selector has no `routeData`.
 */
type RouteLookup<Inputs> = [Inputs] extends [never]
  ? {
      routeData<Ancestor = never>(pattern: RoutePattern<Ancestor>): Omit<RouteData<Ancestor>, 'data'>
    }
  : {}

/**
 * Context for a synchronous module selector. Read a plain value directly, or suspend on a
 * promise until its fulfilled value has been observed by the renderer. A retry uses the
 * current Redux state. Keep promise identities stable across calls. loaderData retains
 * the loader's raw fields.
 */
export type SelectArgs<Module, Inputs extends object = never> = CallerArgs<Inputs> &
  ModuleInputs<Module> &
  LoaderFields<Module, [Inputs] extends [never] ? 'route' : 'component'> &
  RouteLookup<Inputs> & {
    read<Value>(value: Value): Awaited<Value>
  }

/** Keep the loader's failure visible even if the selector would otherwise supply a valid record. */
type ProjectedData<Module, LoaderData> = [LoaderData] extends [Invalid<string>]
  ? LoaderData
  : Module extends { select: (...args: never[]) => infer Result }
    ? ResolvedFields<ModuleRecord<Result, InvalidSelectorResult<Result>>>
    : 'select' extends keyof Module
      ? Invalid<'Export select as a synchronous function or omit the export.'>
      : ResolvedFields<LoaderData>

type InvalidSelectorResult<Result> = [Extract<Result, { then: CallableFunction }>] extends [never]
  ? Invalid<'Return a plain record from every select branch.'>
  : Invalid<'Return a record synchronously from select. Use read() inside select to wait for a promise.'>

/** The props of a module whose loader belongs to `Owner`. Only a route's loader can answer with `response()`. */
type ModuleProps<Module, Owner extends LoaderOwner> = Module extends unknown
  ? ModuleInputs<Module> &
      LoaderFields<Module, Owner> &
      ActionProps<Module> & {
        children: ReactNode
        data: ProjectedData<Module, LoaderFields<Module, Owner>['loaderData']>
      }
  : never

/**
 * Infer props from the module's own exports. `loaderData` is the original loader record, or an empty record for
 * a module without a loader. `data` has the resolved top-level fields from the selector, or from the loader if
 * there's no selector. A module that exports `actions` also receives `actions`, with a function that calls each
 * one. For a union, each module keeps its own pairing of raw and selected data.
 */
export type RouteProps<Module> = ModuleProps<Module, 'route'>

/** The JSX types use this private key to find the props a caller can pass. */
declare const callerInputs: unique symbol

type InjectedProp = 'params' | 'search' | 'data' | 'loaderData'
type ReservedProp = InjectedProp | 'retry'

/**
 * A route's data as the components below it read it: its validated `params` and `search`, its selected `data`, and
 * its original `loaderData`, whose deferred fields are the same Promises the route received.
 */
export type RouteData<Module> = Pick<RouteProps<Module>, InjectedProp>

/**
 * Schema libraries type an optional field as `T | undefined`, which `exactOptionalPropertyTypes` tells apart from a
 * declared `field?: T`, and they infer mutable arrays where inputs may declare readonly ones. Props arrive as
 * JSON, without undefined fields and in arrays of their own, so compare both sides with optional fields that accept
 * `undefined` and with mutable arrays.
 */
type ComparableProps<Value> = Value extends readonly unknown[]
  ? { -readonly [Index in keyof Value]: ComparableProps<Value[Index]> }
  : Value extends object
    ? { [Key in keyof Value]: ComparableProps<Value[Key]> | ({} extends Pick<Value, Key> ? undefined : never) }
    : Value

/**
 * Accepting each other ignores an optional key that only one side has, and schemas such as zod's and valibot's
 * `object` remove keys they don't declare. Require the same keys in every nested record and array item.
 */
type SameKeys<Declared, Schema> = [Declared, Schema] extends [
  readonly (infer DeclaredItem)[],
  readonly (infer SchemaItem)[],
]
  ? SameKeys<DeclaredItem, SchemaItem>
  : [Declared, Schema] extends [object, object]
    ? [Exclude<keyof Declared, keyof Schema> | Exclude<keyof Schema, keyof Declared>] extends [never]
      ? false extends {
          [Key in keyof Declared]-?: SameKeys<NonNullable<Declared[Key]>, NonNullable<Schema[Key & keyof Schema]>>
        }[keyof Declared]
        ? false
        : true
      : false
    : true

/**
 * Whether the declared inputs and a schema's type accept each other with the same keys, compared as the JSON the
 * component receives.
 */
type SameProps<Declared, Schema> = [ComparableProps<Declared>] extends [ComparableProps<Schema>]
  ? [ComparableProps<Schema>] extends [ComparableProps<Declared>]
    ? SameKeys<Declared, Schema>
    : false
  : false

/**
 * A `props` schema only decides whether the caller's props may load. It may reject props but not change them, so both
 * its input and its output must accept exactly the declared inputs. Types can't show a schema that changes a value
 * without changing its type, such as one that trims a string or coerces to the same type, so Waypoint also rejects
 * those props when it validates them.
 */
type PropsSchemaIssue<Module, Inputs> = Module extends { props: infer Schema }
  ? Schema extends StandardSchemaV1
    ? SameProps<Inputs, StandardSchemaV1.InferInput<Schema>> extends true
      ? SameProps<Inputs, StandardSchemaV1.InferOutput<Schema>> extends true
        ? never
        : 'Make the props schema output match the caller inputs. Apply defaults and transformations in the loader or view.'
      : 'Make the props schema input match the caller inputs, including optional and nested fields.'
    : 'Export props as a Standard Schema that validates the caller inputs.'
  : never

type ComponentInputIssue<Module, Inputs> =
  Extract<keyof Inputs, ReservedProp | 'children'> extends never
    ? [Inputs] extends [ComponentInputRecord<Inputs>]
      ? PropsSchemaIssue<Module, Inputs>
      : 'Declare caller inputs as a JSON object. Use JSON values for its fields and array items.'
    : 'children' extends keyof Inputs
      ? 'Declare children beside ComponentProps, outside the caller inputs.'
      : `Remove "${Extract<keyof Inputs, ReservedProp>}" from the caller inputs. Waypoint supplies this prop.`

/**
 * Inside the component, the props include both caller inputs and Waypoint data. In JSX, callers supply only the
 * declared inputs. Invalid input types, reserved prop names and a `props` schema whose input or output differs from
 * the declared inputs report the failed check. At runtime, Waypoint omits undefined object fields, requires finite
 * numbers, and normalizes `-0` to `0`.
 *
 * `children` isn't an input. A component that renders the content its caller passes declares it beside these props,
 * as in `ComponentProps<Module, Inputs> & { children: ReactNode }`, and the content reaches only the view.
 */
export type ComponentProps<Module, Inputs extends object> = [ComponentInputIssue<Module, Inputs>] extends [never]
  ? Inputs & Pick<ModuleProps<Module, 'component'>, InjectedProp> & { readonly [callerInputs]: Inputs }
  : Invalid<ComponentInputIssue<Module, Inputs>>

/**
 * The children a managed component's callers pass, when its view declares them. Waypoint renders them with their
 * caller's data and failure handling, so the view gets content to render as it is, never a value to call, clone or
 * inspect. A view whose `children` type doesn't accept every `ReactNode` receives none.
 */
type CallerChildren<Props> = 'children' extends keyof Props
  ? ReactNode extends Props['children']
    ? Pick<Props, 'children'>
    : { children?: never }
  : unknown

/** Inspect the declaration so ordinary generic components can use React's rules before their props are inferred. */
type DeclaredProps<Component> = Component extends JSXElementConstructor<infer Props> ? Props : unknown

type WaypointProps = Invalid<string> | { readonly [callerInputs]: unknown }

/** Keep input diagnostics required. For valid managed props, expose caller inputs and declared children in JSX. */
type CallerAttributes<Component, Props> =
  Props extends Invalid<string>
    ? Props
    : Props extends { readonly [callerInputs]: infer Inputs }
      ? Inputs & CallerChildren<Props> & { [Key in ReservedProp]?: never }
      : JSX.LibraryManagedAttributes<Component, Props>

/** Apply Waypoint's projection to the instantiated props only when the declaration contains a managed branch. */
export type ManagedAttributes<Component, Props> = [Extract<DeclaredProps<Component>, WaypointProps>] extends [never]
  ? JSX.LibraryManagedAttributes<Component, Props>
  : CallerAttributes<Component, Props>
