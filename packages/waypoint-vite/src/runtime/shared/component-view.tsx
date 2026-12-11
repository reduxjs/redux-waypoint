/// <reference types="vite/client" />

import type { ErrorBoundaryProps, PendingProps } from '@reduxjs/waypoint'
import type { InputSchemas } from '@reduxjs/waypoint/internal/selection'
import type { ComponentType, ReactNode } from 'react'

import type { BrowserSelector, ComponentEntry, ComponentLoads, FlightInputs, FlightRecord } from './flight-model'
import type { ViewFields } from './selected-route'

import { UnknownAncestry } from '@reduxjs/waypoint/internal/navigation'
import { serializeComponentInputs } from '@reduxjs/waypoint/internal/selection'
import {
  Component,
  createContext,
  Suspense,
  use,
  useCallback,
  useContext,
  useEffect,
  useId,
  useSyncExternalStore,
} from 'react'

import { publicModuleError } from './flight-model'
import {
  BoundaryView,
  ComponentChildrenProvider,
  ComponentRetry,
  DeliveredComponent,
  ModuleView,
  useCallerInputs,
  useDocument,
  useHydrating,
  useRouteInputs,
} from './presentation'

export type ComponentViews = {
  default: ComponentType<ViewFields>
  select?: BrowserSelector
  Pending?: ComponentType<PendingProps<InputSchemas>>
  ErrorBoundary?: ComponentType<ErrorBoundaryProps<InputSchemas>>
}

type Scope = { inputs: FlightInputs; document: boolean }

/**
 * Where a component's loader can start. Without a loader there is nothing to start. A loader runs while the server
 * renders a page, and a component that declares a `props` schema can also load when the browser asks for it.
 */
export type ComponentLoading = 'none' | 'server' | 'browser'

const ComponentScope = createContext<Scope | undefined>(undefined)
export const ComponentProvider = ComponentScope.Provider

const emptyRecord: FlightRecord = { entries: [], nullPrototype: false }

export function DefaultComponentError({ error }: Pick<ErrorBoundaryProps, 'error'>) {
  return <p role="alert">{error.message}</p>
}

/** Show the module's ErrorBoundary in place of a component response that failed to arrive or to render. */
class RequestBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/**
 * A refresh names the components the page shows, which may live outside the route tree, for example behind browser
 * state. SSR discovery renders their frames, so the refresh commits with their content.
 *
 * A frame renders beside the tree, where the routes that enclose the component aren't known. If its view reads a route,
 * discovery stops there without failing the refresh. A copy that the tree reaches has its own routes and discovers the
 * components inside it. Otherwise those components load after the refresh commits, as they do inside a component the
 * browser requests.
 */
export function ShownFrame({ frameKey }: { frameKey: string }) {
  return (
    <Suspense fallback={null}>
      <UnknownAncestry>
        <FrameContent frameKey={frameKey} />
      </UnknownAncestry>
    </Suspense>
  )
}

function FrameContent({ frameKey }: { frameKey: string }) {
  return useDocument().delivery.frames?.read(frameKey, true)
}

/** A response's views wait for its own update frames. */
function Loaded({ entry }: { entry: ComponentEntry }) {
  const { content, updates } = use(entry.loaded)

  return <DeliveredComponent updates={updates}>{content}</DeliveredComponent>
}

/**
 * The generated facade owns the boundary. Each occurrence renders its own component,
 * even when two occurrences get their data from the same navigation frame or browser request.
 */
export function bindComponent(file: string, view: ComponentViews, loading: ComponentLoading) {
  const ErrorView = view.ErrorBoundary ?? DefaultComponentError
  const hasLoader = loading !== 'none'

  /**
   * Load the component with a request of its own. A failed request shows the ErrorBoundary, and its retry, like a retry
   * of an ErrorBoundary inside the response, asks again for this component alone.
   */
  function Requested({ caller, scope, components }: { caller: string; scope: Scope; components: ComponentLoads }) {
    const inputs = useRouteInputs(scope.inputs)
    const callerProps = useCallerInputs(caller)

    // A retry replaces the failed request, and every occurrence of these props then reads the new one.
    useSyncExternalStore(components.subscribe, components.getVersion, components.getVersion)
    const entry = components.load(file, caller)
    const retry = useCallback(() => components.retry(file, caller, entry), [components, caller, entry])

    const failure = <ErrorView {...callerProps} {...inputs} error={publicModuleError(true)} retry={retry} />

    return (
      <RequestBoundary key={entry.id} fallback={failure}>
        <ComponentRetry.Provider value={retry}>
          <Loaded entry={entry} />
        </ComponentRetry.Provider>
      </RequestBoundary>
    )
  }

  /**
   * Reuse the result the server rendered for this position or these props. Otherwise a component with a `props`
   * schema loads with a request of its own, and a component with only a selector renders in the browser.
   */
  function Content({ caller, frameKey, scope }: { caller: string; frameKey: string; scope: Scope }) {
    const context = useDocument()
    const hydrating = useHydrating()

    const inputs = useRouteInputs(scope.inputs)
    const callerProps = useCallerInputs(caller)

    if (context.mode === 'document') context.slots.reachComponent(frameKey, file, caller)
    else if (context.mode === 'discovery') context.reachComponent(frameKey, file, caller)

    const waitForFrame = hydrating || (!scope.document && hasLoader)
    const serverContent = context.delivery.frames?.read(frameKey, waitForFrame)

    // The server rendered this content as part of the page, so its error boundaries retry by refreshing the page, even
    // inside a component that the browser loaded.
    if (serverContent !== undefined) {
      return <ComponentRetry.Provider value={undefined}>{serverContent}</ComponentRetry.Provider>
    }

    if (loading === 'browser' && context.mode === 'browser') {
      return <Requested caller={caller} scope={scope} components={context.delivery.components} />
    }

    // Only the server can start this loader. This delivery didn't render these inputs.
    if (hasLoader) {
      const message =
        import.meta.env.DEV && loading === 'server'
          ? `No server result is available for managed component "${file}" with these inputs. ` +
            'Export a props schema that accepts the caller inputs unchanged to enable independent browser loading.'
          : 'No server result is available for these component inputs.'

      return <ErrorView {...callerProps} {...inputs} error={{ message }} />
    }

    return (
      <ComponentRetry.Provider value={undefined}>
        <ModuleView
          key={caller}
          file={file}
          caller={caller}
          component={view.default}
          select={view.select}
          ErrorBoundary={ErrorView}
          data={emptyRecord}
          loaderData={emptyRecord}
          inputs={scope.inputs}
          snapshot={undefined}
          through={0}
        />
      </ComponentRetry.Provider>
    )
  }

  /** This is the component the app imports. Its Pending view, if any, wraps this occurrence. */
  return function BoundComponent({ children, ...inputs }: { children?: ReactNode } & Record<string, unknown>) {
    const id = useId()
    const scope = useContext(ComponentScope)
    if (!scope) throw new Error('Managed components require a Waypoint document.')

    const context = useDocument()
    const showComponent = context.mode === 'browser' ? context.showComponent : undefined

    // Only hydration replays the same render tree. A navigation can retain a different
    // layout tree in the browser, so look up the server result by its loader inputs.
    const caller = serializeComponentInputs(inputs)

    // A refresh renders every loadable component the page shows, so they don't load again after it commits.
    useEffect(() => (loading === 'browser' ? showComponent?.(file, caller) : undefined), [showComponent, caller])
    const frameKey = JSON.stringify(scope.document ? [id, file, caller] : [file, caller])
    const content = (
      <ComponentChildrenProvider value={children}>
        <Content key={caller} frameKey={frameKey} caller={caller} scope={scope} />
      </ComponentChildrenProvider>
    )

    if (!view.Pending) return content

    const fallback = (
      <BoundaryView
        component={view.Pending}
        caller={caller}
        inputs={scope.inputs}
        snapshot={undefined}
        through={0}
        failed={false}
      />
    )

    return <Suspense fallback={fallback}>{content}</Suspense>
  }
}
