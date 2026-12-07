/**
 * `@vitejs/plugin-rsc/browser` installs this global to load the module of each client reference Flight decodes. It
 * returns one promise per module. React renders the module's components synchronously only after that promise has
 * settled. Until then, an element that uses one suspends.
 */
type LoadClientModule = (id: string) => unknown

declare global {
  var __vite_rsc_client_require__: LoadClientModule | undefined
}

/** One set for each caller that collects loads. */
const collections = new Set<Set<PromiseLike<unknown>>>()

/** React marks each load it has seen settle. */
function isLoading(module: unknown): module is PromiseLike<unknown> {
  if (typeof module !== 'object' || module === null || typeof Reflect.get(module, 'then') !== 'function') return false

  const status = Reflect.get(module, 'status')
  return status !== 'fulfilled' && status !== 'rejected'
}

/**
 * Watch the module loads that Flight starts. Call this once, after plugin-rsc installs its loader and before a
 * navigation decodes Flight. Without that loader, there is nothing to wait for.
 */
export function watchModuleLoads() {
  const load = globalThis.__vite_rsc_client_require__
  if (!load) return

  globalThis.__vite_rsc_client_require__ = (id) => {
    const module = load(id)
    if (isLoading(module)) for (const loads of collections) loads.add(module)

    return module
  }
}

/**
 * Collect the module loads that Flight starts from now on, including a load already in progress that it asks for
 * again. A failed load stays with React, which reports it where the module renders.
 */
export function collectModuleLoads() {
  const loads = new Set<PromiseLike<unknown>>()
  collections.add(loads)

  return {
    /** Wait for the loads collected so far. */
    async settled() {
      await Promise.allSettled(loads)
    },
    stop() {
      collections.delete(loads)
    },
  }
}
