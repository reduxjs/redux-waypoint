import type { JSX, JSXElementConstructor, ReactNode } from 'react'

import type { MiddlewareContext, RequestContext } from '../request-context'
import type { NamedRouteModules, RegisteredPattern } from '../routing/registration'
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

/** Decoded path parameters. */
export type RawParams = Readonly<Record<string, string | undefined>>

/** Decoded query fields. A repeated key has an array of values in URL order. */
export type RawSearch = Readonly<Record<string, string | readonly string[] | undefined>>

export type UrlInputs = { params: RawParams; search: RawSearch }

type ModuleKind = 'route' | 'component'

type ByModuleKind<Props, Cases extends Record<ModuleKind, unknown> = { [K in ModuleKind]: K }> = [Props] extends [never]
  ? Cases['route']
  : Cases['component']

/** In each union branch, ErrorBoundary receives the framework failure in place of a caller field named error. */
type ErrorInputs<Inputs> = Inputs extends unknown
  ? 'error' extends keyof Inputs
    ? Omit<Inputs, 'error'>
    : Inputs
  : never

/** A pending route receives URL inputs. Use `PendingProps<Inputs>` for a component's caller fields too. */
export type PendingProps<Inputs extends object = {}> = UrlInputs & Inputs

/** An inherited boundary receives the exporting module's URL inputs and, for a component, its caller fields. */
export type ErrorBoundaryProps<Inputs extends object = {}> = UrlInputs &
  ErrorInputs<Inputs> & {
    /**
     * Waypoint's own message for the failure, such as "Unable to load this route." or "Unable to load this component.",
     * in development and production. The view never receives the thrown error or its message, so a failure can't put
     * server details on the page. The server logs a failed loader's error.
     */
    error: { readonly message: string }
    /** Run the current page's loaders again when the failed dependency has a known server producer. */
    retry?: () => void
  }

/** Component selectors receive the caller's JSX props. Route modules have no caller props. */
type CallerArgs<Inputs> = ByModuleKind<Inputs, { route: {}; component: { props: Inputs } }>

/** Use the host's Fetch types without requiring DOM or Node globals in every compilation. */
export type HostInstance<Name extends 'AbortSignal' | 'Headers' | 'Request' | 'Response'> =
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

/** Loaders and action handlers share the URL inputs, request, read-only context and request store. */
type HandlerArgs<AppStore> = UrlInputs & ServerArgs<RequestContext> & { store: AppStore }

/**
 * Route loaders receive decoded URL values. Narrow and parse `params` and `search` in the application.
 * Use `LoaderArgs<AppStore>` to access the application's reducers and dispatch extensions.
 *
 * An API route runs only its own loader. Return a native Response or fully resolved data for `Response.json()`.
 * Waypoint awaits the loader's result and leaves the fields inside it as supplied.
 *
 * On a page, the matched loaders start together. The page responds once all of their top-level results settle, so
 * work that a route loader awaits delays the response. A Promise in a field of the returned record is deferred: its
 * value streams to the browser when it settles, and only a complete document (see `documentRendering`) waits for it. A
 * HEAD request runs the route loaders too, and answers with the status and headers they choose without rendering.
 */
export type LoaderArgs<AppStore = DefaultStore> = HandlerArgs<AppStore>

/**
 * A managed component loader receives its caller's JSX inputs in `props`. Use the same `Inputs` as
 * `ComponentProps<Module, Inputs>` and pass the application's store type as the optional second argument.
 *
 * While a page renders, the loader shares the page's store and runs after every route loader's top-level result settles.
 * Like a deferred field, its result delays only a complete document. The browser can also load the component
 * independently. That request goes to the page's URL and runs the application and route middleware, then only this
 * loader. Its store starts from reducer defaults. Only its settled RTK Query entries update the browser store,
 * each under its own cache key. Sending a whole slice from that store could overwrite data and edits on the page.
 *
 * The browser chooses the URL and the props, so the loader must validate and authorize its props, `params` and
 * `search` against what middleware put in `context`.
 */
export type ComponentLoaderArgs<Inputs extends object, AppStore = DefaultStore> = HandlerArgs<AppStore> & {
  props: Inputs
}

/**
 * The second argument of an action handler: the decoded URL inputs, the request, the request context and a store
 * created for this request. The store's state isn't sent to the browser. After a successful action, unless it declares
 * `revalidate: false`, the browser refreshes the page, so loaders read the change from where the action saved it.
 *
 * `request.signal` aborts when the client disconnects, but the handler keeps running. Pass the signal only to work
 * that is safe to stop partway through.
 */
export type ActionArgs<AppStore = DefaultStore> = HandlerArgs<AppStore>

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
 * - `invalid`: the handler returned validation issues. Waypoint doesn't refresh the page.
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
 * Call the action on the server. The input is optional when the handler accepts undefined. The promise rejects only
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

/** Direct calls can omit input. A form with no fields supplies the empty record. */
type CallerInput<Input> = [Input] extends [undefined] ? undefined | Record<string, never> : Input

/**
 * A string index signature can satisfy an object of optional fields without checking their values.
 * Spell out the handler's named fields too. Missing fields are omitted, never explicitly set to undefined.
 */
type RawFields<Fields, Value> = { [Key in keyof Fields]?: Exclude<Value, undefined> }

type NamedUrlInputs<Args> = {
  [Name in keyof Args & keyof UrlInputs]: RawFields<NonNullable<Args[Name]>, UrlInputs[Name][string]>
}

/** Check each argument shape separately so a union can't hide keys declared in just one branch. */
type AcceptsUrlInputs<Args> = Args extends unknown
  ? UrlInputs | NamedUrlInputs<Args> extends Pick<Args, keyof Args & keyof UrlInputs>
    ? true
    : false
  : never

/** Handlers can require a specific store, but must accept the URL values Waypoint supplies. */
type RouteAction<Declared> =
  Declared extends Action<infer Input, infer Result, infer Args, infer Field>
    ? AcceptsUrlInputs<Args> extends true
      ? ActionCall<CallerInput<Input>, Exclude<Awaited<Result>, HostInstance<'Response'> | SomeResponseRecord>, Field>
      : Invalid<'Use ActionArgs and narrow the raw params and search in the handler.'>
    : never

/** Infer the client calls independently of a route's loader, selector and view. */
export type RouteActions<Module> = Module extends { actions: infer Actions }
  ? { readonly [Name in keyof Actions]: RouteAction<Actions[Name]> }
  : {}

/** Only modules with an actions export receive the actions prop. */
type ActionProps<Module> = Module extends { actions: unknown } ? { actions: RouteActions<Module> } : {}

/** Server operation that observed the failure. File names use the route or component manifest's spelling. */
export type FailureContext = {
  phase:
    | 'middleware'
    | 'request'
    | 'loader'
    | 'selection'
    | 'action'
    | 'component'
    | 'render'
    | 'discovery'
    | 'component-state'
    | 'response'
  file?: string
  action?: string
}

/**
 * Export `reportError` from the application middleware module to receive the original server error and incoming
 * request. Waypoint does not await the reporter. If it throws or rejects, the original error and the reporter
 * failure go to console.error.
 */
export type RequestErrorReporter = (
  error: unknown,
  context: FailureContext & { request: HostInstance<'Request'> },
) => void | Promise<void>

/** Arguments for `RequestMiddleware`. Omit `Module` for application middleware. */
export type RequestMiddlewareArgs<Module = never> = Parameters<RequestMiddleware<Module>>[0]

type MiddlewareResult = HostInstance<'Response'> | void

type MiddlewareFunction<Inputs> = (
  args: Inputs & ServerArgs<MiddlewareContext>,
  next: () => Promise<HostInstance<'Response'>>,
) => MiddlewareResult | Promise<MiddlewareResult>

/**
 * Server request middleware for the application middleware module or a route module's `middleware` export. It is
 * distinct from Redux store middleware. Waypoint reads each `middleware` array once, when the server loads its module.
 *
 * A request runs the application middleware, decodes the URL inputs, then runs the middleware of
 * each matched route file from root to leaf. Authorize before calling `next()`: the store and the matched loaders
 * start together inside it. An action's POST runs the same middleware.
 *
 * When an action reports an invalid native form submission, Waypoint answers with the page. Inside the POST's `next()`,
 * it runs the application and route middleware again for a GET of the same URL, with a new request context, then the
 * loaders. That GET keeps the POST's other headers, such as cookies and `Origin`. Its middleware decides whether the
 * page is shown, as it does for any GET, and sees the page's 422 from `next()`. The action doesn't run again. So
 * middleware can run twice for one submission: work it does for each request, such as counting it or rotating a
 * cookie, must allow for that, and it must not keep a lock across `next()` that the second run would wait for.
 *
 * Application middleware can handle any HTTP method. An endpoint that answers directly owns its authorization
 * and cross-origin policy. Waypoint makes redirects readable to its marked action and component fetches. A native
 * form names its action in the body, so middleware redirecting it before next() should return 303 to have the browser
 * follow with a GET. When continuing into Waypoint, leave the body unread or read a clone.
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
 * Pass the route module type to receive `params` and `search`. Middleware without a `Module` receives no URL
 * inputs and can join any route.
 */
export type RequestMiddleware<Module = never> = [Module] extends [never]
  ? MiddlewareFunction<{}>
  : MiddlewareFunction<UrlInputs>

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
 * managed component's loader can only return a record for its own view. Check an `any` result as it is.
 */
type LoaderRecord<Result, Kind extends ModuleKind> = Kind extends 'component'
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
type LoaderFields<Module, Kind extends ModuleKind> = Module extends { loader: (...args: never[]) => infer Result }
  ? { loaderData: CheckedLoaderFields<LoaderRecord<Awaited<Result>, Kind>> }
  : 'loader' extends keyof Module
    ? { loaderData: Invalid<'Export loader as a function that returns a record or omit the export.'> }
    : { loaderData: Record<never, never> }

/** Only registered IDs can stand in for a module type. Slash-prefixed strings always use the pattern API. */
export type RouteId = Exclude<keyof NamedRouteModules & string, `/${string}` | ''>

/** Keep the missing-registration hint out of string completions and reject it as a literal ID. */
type MissingRouteId = string & Invalid<'Include waypoint.d.ts for route IDs or pass a module type for a pattern.'>

/** Without an explicit module, infer only from registered IDs. */
export type RouteLookupKey<Module, Id extends RouteId> = [Module] extends [never]
  ? [RouteId] extends [never]
    ? MissingRouteId
    : Id
  : RegisteredPattern

/** An explicit module always goes with a pattern, independently of the registered route IDs. */
export type RouteLookupModule<Module, Id extends RouteId> = [Module] extends [never] ? NamedRouteModules[Id] : Module

/**
 * A route selector reads the routes above it with `routeData`. Their loaders' top-level results settle before any
 * selector runs, so `params`, `search` and `loaderData` are ready at once. Read a deferred field with `read` to wait
 * for it too. If the field rejects, this route fails, and a retry runs the route that produced it again. A managed
 * component's selector can't read routes, because the same component can render under any route of the page. A
 * component is identified by explicit caller inputs, including `{}` when it takes none.
 */
type RouteLookup = {
  routeData<Ancestor = never, Id extends RouteId = RouteId>(
    lookup: RouteLookupKey<Ancestor, Id>,
  ): Omit<RouteData<RouteLookupModule<Ancestor, Id>>, 'data'>
}

/**
 * Context for a synchronous module selector. Read a plain value directly, or suspend on a
 * promise until its fulfilled value has been observed by the renderer. A retry uses the
 * current Redux state. Keep promise identities stable across calls. loaderData retains
 * the loader's raw fields.
 */
export type SelectArgs<Module, Inputs extends object = never> = CallerArgs<Inputs> &
  UrlInputs &
  LoaderFields<Module, ByModuleKind<Inputs>> &
  ByModuleKind<Inputs, { route: RouteLookup; component: {} }> & {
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

/** Infer props for the given module kind. Only a route's loader can answer with `response()`. */
type ModuleProps<Module, Kind extends ModuleKind> = Module extends unknown
  ? UrlInputs &
      LoaderFields<Module, Kind> &
      ActionProps<Module> & {
        children: ReactNode
        data: ProjectedData<Module, LoaderFields<Module, Kind>['loaderData']>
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
 * A route's data as the components below it read it: its decoded `params` and `search`, its selected `data`, and
 * its original `loaderData`, whose deferred fields are the same Promises the route received.
 */
export type RouteData<Module> = Pick<RouteProps<Module>, InjectedProp>

/** A literal field name survives key remapping even alongside an index signature. */
type DeclaredKey<Key> = string extends Key ? never : number extends Key ? never : symbol extends Key ? never : Key
type NamedFields<Fields> = { [Key in keyof Fields as DeclaredKey<Key>]: Fields[Key] }

/** A reserved name in any one member makes the union invalid as component inputs. */
type ReservedInputNames<Inputs> = Inputs extends object
  ? Extract<keyof NamedFields<Inputs>, ReservedProp | 'children'>
  : never

type ComponentInputIssue<Inputs, Reserved extends string = ReservedInputNames<Inputs>> = [Reserved] extends [never]
  ? Inputs extends ComponentInputRecord<Inputs>
    ? never
    : 'Declare caller inputs as a JSON object. Use JSON values for its fields and array items.'
  : 'children' extends Reserved
    ? 'Declare children beside ComponentProps, outside the caller inputs.'
    : `Remove "${Reserved}" from the caller inputs. Waypoint supplies this prop.`

/**
 * A selector annotated with the route form of SelectArgs can look valid in isolation. The view knows this is a
 * component, so check the selector's declared context without depending on its inferred result.
 */
type ComponentSelectorIssue<Module> = Module extends { select: (...args: infer Args) => unknown }
  ? unknown extends Args[1]
    ? never
    : [Extract<Args[1], { routeData: CallableFunction }>] extends [never]
      ? never
      : 'A managed component selector cannot read routeData. Annotate it with SelectArgs<Module, Inputs>.'
  : never

type ComponentIssue<Module, Inputs> = ComponentInputIssue<Inputs> | ComponentSelectorIssue<Module>

/**
 * Inside the component, the props include both caller inputs and Waypoint data. In JSX, callers supply only the
 * caller inputs declared in the second type argument. Use `{}` for a component with no caller fields.
 * At runtime, Waypoint omits undefined object fields, requires finite numbers, and normalizes `-0` to `0`.
 *
 * `children` isn't an input. A component that renders the content its caller passes declares it beside these props,
 * as in `ComponentProps<Module, Inputs> & { children: ReactNode }`, and the content reaches only the view.
 */
export type ComponentProps<Module, Inputs extends object> = [ComponentIssue<Module, Inputs>] extends [never]
  ? Inputs & Pick<ModuleProps<Module, 'component'>, InjectedProp> & { readonly [callerInputs]: Inputs }
  : Invalid<ComponentIssue<Module, Inputs>>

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
