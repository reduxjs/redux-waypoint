import type { ActionArgs, LoaderArgs, Middleware, MiddlewareArgs } from '@reduxjs/waypoint/authoring'
import type * as W from '@reduxjs/waypoint/authoring'

// A directly exported Inputs declaration in the augmented module shadows this file-local default.
// A type-only export isn't a property of typeof import(...).
type Inputs = {}

// Keep fallback annotations valid, but bind every generated alias to the module's own exports.
// Routes have no caller fields.
type PendingProps<_Inputs extends object = never> = W.PendingProps
type ErrorBoundaryProps<_Inputs extends object = never> = W.ErrorBoundaryProps

declare module './routes/todos.js' {
  namespace Route {
    type Module = typeof import('./routes/todos.js')
    type Actions = W.RouteActions<Module>

    export type { LoaderArgs, ActionArgs, Middleware, MiddlewareArgs, PendingProps, ErrorBoundaryProps }
    export type Props<_Source = never> = W.RouteProps<Module>
    export type SelectArgs<_Source = never> = W.RouteSelectArgs<Module>
    export type Action<Name extends keyof Actions> = Actions[Name]
  }
}

declare module './routes/report.js' {
  namespace Route {
    type Module = typeof import('./routes/report.js')
    type Actions = W.RouteActions<Module>

    export type { LoaderArgs, ActionArgs, Middleware, MiddlewareArgs, PendingProps, ErrorBoundaryProps }
    export type Props<_Source = never> = W.RouteProps<Module>
    export type SelectArgs<_Source = never> = W.RouteSelectArgs<Module>
    export type Action<Name extends keyof Actions> = Actions[Name]
  }
}

declare module './components/card.js' {
  namespace Component {
    type Module = typeof import('./components/card.js')

    export type LoaderArgs<_Inputs extends object = never, Store = W.DefaultStore> = W.ComponentLoaderArgs<
      Inputs,
      Store
    >
    export type SelectArgs<_Source = never, _Inputs extends object = never> = W.ComponentSelectArgs<Module, Inputs>
    export type Props<_Source = never, _Inputs extends object = never> = W.ComponentProps<Module, Inputs>
    export type PendingProps<_Inputs extends object = never> = W.PendingProps<Inputs>
    export type ErrorBoundaryProps<_Inputs extends object = never> = W.ErrorBoundaryProps<Inputs>
  }
}

declare module './components/badge.js' {
  namespace Component {
    type Module = typeof import('./components/badge.js')

    export type LoaderArgs<_Inputs extends object = never, Store = W.DefaultStore> = W.ComponentLoaderArgs<
      Inputs,
      Store
    >
    export type SelectArgs<_Source = never, _Inputs extends object = never> = W.ComponentSelectArgs<Module, Inputs>
    export type Props<_Source = never, _Inputs extends object = never> = W.ComponentProps<Module, Inputs>
    export type PendingProps<_Inputs extends object = never> = W.PendingProps<Inputs>
    export type ErrorBoundaryProps<_Inputs extends object = never> = W.ErrorBoundaryProps<Inputs>
  }
}

declare module './components/price.js' {
  namespace Component {
    type Module = typeof import('./components/price.js')

    export type LoaderArgs<_Inputs extends object = never, Store = W.DefaultStore> = W.ComponentLoaderArgs<
      Inputs,
      Store
    >
    export type SelectArgs<_Source = never, _Inputs extends object = never> = W.ComponentSelectArgs<Module, Inputs>
    export type Props<_Source = never, _Inputs extends object = never> = W.ComponentProps<Module, Inputs>
    export type PendingProps<_Inputs extends object = never> = W.PendingProps<Inputs>
    export type ErrorBoundaryProps<_Inputs extends object = never> = W.ErrorBoundaryProps<Inputs>
  }
}

declare module '@reduxjs/waypoint' {
  interface NamedRouteModules {
    todos: typeof import('./routes/todos.js')
    report: typeof import('./routes/report.js')
  }
}
