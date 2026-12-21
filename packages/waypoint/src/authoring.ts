import type {
  ActionArgs,
  ComponentLoaderArgs,
  ComponentProps as ManagedProps,
  ErrorBoundaryProps,
  LoaderArgs,
  PendingProps,
  RequestMiddleware,
  RequestMiddlewareArgs,
  RouteProps as ViewProps,
  SelectArgs,
} from './modules/module-types'
import type { DefaultStore } from './store'

export type { ActionArgs, ComponentLoaderArgs, DefaultStore, ErrorBoundaryProps, LoaderArgs, PendingProps }
export type { RouteActions } from './modules/module-types'

/** A local loader stands in for the module until the application supplies a module augmentation. */
type ModuleOf<Source> = Source extends (...args: never[]) => unknown ? { loader: Source } : Source

/** Infer caller fields from an explicitly annotated loader without asking for Inputs twice. */
type LoaderInputs<Source, Fallback extends object> = Source extends (...args: infer Args) => unknown
  ? Args[0] extends { props: infer Inputs extends object }
    ? Inputs
    : Fallback
  : Fallback

/** Only inspect the loader here. A selector's own return type may still be under inference. */
export type RouteSelectArgs<Source> = SelectArgs<ModuleOf<Source>>

/** A complete route module infers selection and actions. A local loader supplies just its own fields. */
export type RouteProps<Source> = ViewProps<ModuleOf<Source>>

/** Route middleware always has decoded URL inputs, even before discovery. */
export type Middleware = RequestMiddleware<{}>
export type MiddlewareArgs = RequestMiddlewareArgs<{}>

/**
 * A removed re-export leaves an unresolved import in a stale waypoint.d.ts. Wrap the check in a
 * tuple so TypeScript checks that error type instead of propagating it through the view as any.
 * With skipLibCheck, keep the component usable without inputs and explain stale field accesses.
 */
export type ReexportedInputs<Inputs extends object> = [unknown] extends [Inputs]
  ? Record<never, 'Run waypoint typegen after changing the Inputs re-export.'>
  : Inputs

/** Use the caller inputs declared by the component, or infer them from a local loader. */
export type ComponentSelectArgs<Source, Inputs extends object = {}> = SelectArgs<
  ModuleOf<Source>,
  LoaderInputs<Source, Inputs>
>

/** Caller fields are flat in the view. Only loader and selector arguments group them under props. */
export type ComponentProps<Source, Inputs extends object = {}> = ManagedProps<
  ModuleOf<Source>,
  LoaderInputs<Source, Inputs>
>

declare const missing: unique symbol

/** Keep unknown fields inaccessible and put the recovery advice in the property diagnostic. */
type Unresolved<Hint extends string> = { readonly [missing]: Hint }

/** Use a placeholder loader so raw and resolved data retain the same diagnostic through the normal projections. */
type Unbound = {
  readonly [missing]: true
  loader(): Unresolved<'Include waypoint.d.ts or pass typeof loader as the first type argument.'>
}

/** Module augmentations shadow these defaults only in files that have been discovered. */
declare global {
  namespace Route {
    export type { ActionArgs, LoaderArgs, ErrorBoundaryProps, PendingProps, Middleware, MiddlewareArgs }

    export type SelectArgs<Source = Unbound> = RouteSelectArgs<Source>

    export type Props<Source = Unbound> = RouteProps<Source> &
      (Source extends Unbound
        ? { actions: Unresolved<'Include waypoint.d.ts or use Route.Props<{ actions: typeof actions }>.'> }
        : {})

    export type Action<Name extends string> = Unresolved<`Include waypoint.d.ts to infer the "${Name}" action.`>
  }

  namespace Component {
    // A component without inputs can still use this argument type. Accessing a field shows how to supply them.
    export type LoaderArgs<
      Inputs extends object = Record<never, 'Pass Inputs to Component.LoaderArgs or include waypoint.d.ts.'>,
      Store = DefaultStore,
    > = ComponentLoaderArgs<Inputs, Store>

    export type SelectArgs<Source = Unbound, Inputs extends object = {}> = ComponentSelectArgs<Source, Inputs>

    export type Props<Source = Unbound, Inputs extends object = {}> = ComponentProps<Source, Inputs>

    export type { PendingProps, ErrorBoundaryProps }
  }
}
