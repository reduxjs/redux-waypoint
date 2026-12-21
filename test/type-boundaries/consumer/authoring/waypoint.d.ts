import type {
  ActionArgs,
  ErrorBoundaryProps,
  LoaderArgs,
  Middleware,
  MiddlewareArgs,
  PendingProps,
} from '@reduxjs/waypoint/authoring'
import type * as W from '@reduxjs/waypoint/authoring'

// A directly exported Inputs declaration in the augmented module shadows this file-local default.
// A type-only export isn't a property of typeof import(...).
type Inputs = {}

declare module './routes/todos.js' {
  namespace Route {
    type Module = typeof import('./routes/todos.js')
    type Actions = W.RouteActions<Module>

    export type { LoaderArgs, ActionArgs, Middleware, MiddlewareArgs, PendingProps, ErrorBoundaryProps }
    export type Props<Source = Module> = W.RouteProps<Source>
    export type SelectArgs<Source = Module> = W.RouteSelectArgs<Source>
    export type Action<Name extends keyof Actions> = Actions[Name]
  }
}

declare module './routes/report.js' {
  namespace Route {
    type Module = typeof import('./routes/report.js')
    type Actions = W.RouteActions<Module>

    export type { LoaderArgs, ActionArgs, Middleware, MiddlewareArgs, PendingProps, ErrorBoundaryProps }
    export type Props<Source = Module> = W.RouteProps<Source>
    export type SelectArgs<Source = Module> = W.RouteSelectArgs<Source>
    export type Action<Name extends keyof Actions> = Actions[Name]
  }
}

declare module './components/card.js' {
  namespace Component {
    type Module = typeof import('./components/card.js')

    export type LoaderArgs<Args extends object = Inputs, Store = W.DefaultStore> = W.ComponentLoaderArgs<Args, Store>
    export type SelectArgs<Source = Module, Args extends object = Inputs> = W.ComponentSelectArgs<Source, Args>
    export type Props<Source = Module, Args extends object = Inputs> = W.ComponentProps<Source, Args>
    export type PendingProps<Args extends object = Inputs> = W.PendingProps<Args>
    export type ErrorBoundaryProps<Args extends object = Inputs> = W.ErrorBoundaryProps<Args>
  }
}

declare module './components/badge.js' {
  namespace Component {
    type Module = typeof import('./components/badge.js')

    export type LoaderArgs<Args extends object = Inputs, Store = W.DefaultStore> = W.ComponentLoaderArgs<Args, Store>
    export type SelectArgs<Source = Module, Args extends object = Inputs> = W.ComponentSelectArgs<Source, Args>
    export type Props<Source = Module, Args extends object = Inputs> = W.ComponentProps<Source, Args>
    export type PendingProps<Args extends object = Inputs> = W.PendingProps<Args>
    export type ErrorBoundaryProps<Args extends object = Inputs> = W.ErrorBoundaryProps<Args>
  }
}

declare module './components/price.js' {
  namespace Component {
    type Module = typeof import('./components/price.js')

    export type LoaderArgs<Args extends object = Inputs, Store = W.DefaultStore> = W.ComponentLoaderArgs<Args, Store>
    export type SelectArgs<Source = Module, Args extends object = Inputs> = W.ComponentSelectArgs<Source, Args>
    export type Props<Source = Module, Args extends object = Inputs> = W.ComponentProps<Source, Args>
    export type PendingProps<Args extends object = Inputs> = W.PendingProps<Args>
    export type ErrorBoundaryProps<Args extends object = Inputs> = W.ErrorBoundaryProps<Args>
  }
}

declare module '@reduxjs/waypoint' {
  interface NamedRouteModules {
    todos: typeof import('./routes/todos.js')
    report: typeof import('./routes/report.js')
  }
}
