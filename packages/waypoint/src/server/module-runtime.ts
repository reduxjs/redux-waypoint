import type { Store } from '@reduxjs/toolkit'

import type { LoaderArgs } from '../module-types'
import type { RouteNode } from '../route-tree'
import type { BoundaryModule } from './module-boundaries'
import type { ModuleData } from './module-selection'

import { createPromiseReader, prepareModuleData } from './load-module'

type ModuleComponents = Pick<BoundaryModule<Store<unknown>>, 'default' | 'Pending' | 'Error'>
type ModuleReadiness =
  | { status: 'pending' }
  | { status: 'ready'; fields: ModuleData; serverState: unknown }
  | { status: 'failed' }
type CurrentSelection = () => ModuleReadiness

/**
 * All suspended views can wait on the same change. A wakeup only signals that a
 * view should check its current selection again. It never carries obsolete data.
 */
function presentationChanges(store: Store<unknown> | undefined, signal: AbortSignal) {
  let pending: Promise<void> | undefined
  let notify: (() => void) | undefined

  function wake() {
    notify?.()
  }

  function wait(): Promise<void> {
    signal.throwIfAborted()

    pending ??= new Promise<void>((resolve) => {
      const state = store?.getState()
      const unsubscribe = store?.subscribe(() => {
        if (!Object.is(state, store.getState())) wake()
      })

      notify = () => {
        unsubscribe?.()
        signal.removeEventListener('abort', wake)
        pending = undefined
        notify = undefined
        resolve()
      }

      signal.addEventListener('abort', wake, { once: true })
    })

    return pending
  }

  return { wait, wake }
}

/** Pending selections already follow Redux. Reuse a settled projection only while its Redux snapshot is current. */
function observeSelection<AppStore extends Store<unknown>>(
  project: ReturnType<typeof prepareModuleData<AppStore>>,
  select: BoundaryModule<AppStore>['select'],
  store: AppStore,
  wake: () => void,
  onError: (error: unknown) => void,
): CurrentSelection {
  let readiness: ModuleReadiness | undefined
  let selectedState: unknown

  const pick: typeof select =
    select &&
    ((state, context) => {
      // Includes the final evaluation when a dependency settles.
      selectedState = state
      return select(state, context)
    })

  function ready(fields: ModuleData): ModuleReadiness {
    return { status: 'ready', fields, serverState: selectedState }
  }

  return () => {
    if (readiness && (!pick || readiness.status === 'pending' || Object.is(selectedState, store.getState()))) {
      return readiness
    }

    selectedState = store.getState()
    const result = project(pick)
    if (result instanceof Promise) {
      readiness = { status: 'pending' }
      void result.then(
        (fields) => {
          readiness = ready(fields)
          wake()
        },
        (error: unknown) => {
          readiness = { status: 'failed' }
          onError(error)
          wake()
        },
      )
    } else {
      readiness = ready(result)
    }

    return readiness
  }
}

/** An Error owner can only reveal its layout once every member it would replace is ready. */
class ErrorOwner {
  readonly members: RoutePresentation[] = []

  constructor(readonly component?: ModuleComponents['Error']) {}

  status(): ModuleReadiness['status'] {
    let status: 'ready' | 'pending' = 'ready'
    for (const member of this.members) {
      const readiness = member.current()
      if (readiness.status === 'failed') return 'failed'
      if (readiness.status === 'pending') status = 'pending'
    }

    return status
  }
}

/** Each occurrence of a file takes its own snapshot when its default or error presentation begins. */
export class RoutePresentation {
  private presented?: Exclude<ModuleReadiness, { status: 'pending' }>

  constructor(
    readonly module: ModuleComponents,
    readonly owner: ErrorOwner,
    readonly selectionStore: Store<unknown> | undefined,
    private readonly selection: CurrentSelection,
  ) {
    owner.members.push(this)
  }

  current(): ModuleReadiness {
    return this.presented ?? this.selection()
  }

  present(): ModuleReadiness {
    const result = this.current()

    // After a shell has streamed, a suspended ancestor may be the only position
    // still able to present the owner's failure. A hidden child can wake it.
    if (result.status === 'pending') {
      return this.owner.status() === 'failed' ? { status: 'failed' } : result
    }

    this.presented = result
    return result
  }
}

/**
 * Start one loader per distinct matched file before evaluating any selector. An
 * application can synchronously dispatch from its last loader. Every selector
 * must see that change, including selectors for earlier files in the chain.
 */
export function prepareRouteModules<AppStore extends Store<unknown>>(
  chain: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundaryModule<AppStore>>,
  args: LoaderArgs<unknown, AppStore>,
  signal: AbortSignal,
) {
  const reader = createPromiseReader()
  const files = new Set(chain.map(({ file }) => file))
  const executions = Array.from(files, (file) => {
    const module = bindings.get(file)!
    return { file, module, project: prepareModuleData(file, module.loader, args, reader, signal) }
  })

  const changes = presentationChanges(executions.some(({ module }) => module.select) ? args.store : undefined, signal)
  const root = new ErrorOwner()
  let failRoot!: (value: null) => void
  const rootFailure = new Promise<null>((resolve) => {
    failRoot = resolve
  })

  const selections = new Map<string, CurrentSelection>()
  for (const { file, module, project } of executions) {
    const selection = observeSelection(project, module.select, args.store, changes.wake, (error) => {
      if (signal.aborted) return
      console.error(`Module "${file}" failed.`, error)
      if (root.status() === 'failed') failRoot(null)
    })

    selection()
    selections.set(file, selection)
  }

  let owner = root
  const routes = chain.map(({ file }) => {
    const module = bindings.get(file)!
    if (module.Error) owner = new ErrorOwner(module.Error)
    return new RoutePresentation(module, owner, module.select ? args.store : undefined, selections.get(file)!)
  })

  return { routes, waitForChange: changes.wait, rootFailure }
}
