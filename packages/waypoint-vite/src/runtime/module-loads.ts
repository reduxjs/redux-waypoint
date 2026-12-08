/**
 * `@vitejs/plugin-rsc/browser` installs this global to load the module of each client reference Flight decodes. It
 * returns one promise per id, and React renders the module's components synchronously only after that promise has
 * settled. Until then, an element that uses one suspends.
 *
 * This file is the only part of Waypoint that relies on the global, which plugin-rsc doesn't document. Without it, a
 * navigation has no module loads to wait for.
 */
type LoadClientModule = (id: string) => unknown

declare global {
  var __vite_rsc_client_require__: LoadClientModule | undefined
}

/** The module loads still in progress, by the id that Flight asked for. */
const loading = new Map<string, PromiseLike<unknown>>()

/** React marks each load it has seen settle. */
function isLoading(module: unknown): module is PromiseLike<unknown> {
  if (typeof module !== 'object' || module === null || typeof Reflect.get(module, 'then') !== 'function') return false

  const status = Reflect.get(module, 'status')
  return status !== 'fulfilled' && status !== 'rejected'
}

/**
 * Outside a production build, plugin-rsc tags the id in each response with a suffix of its own, which its loader removes
 * before it loads the module. The server reports each id without it.
 */
function untaggedId(id: string) {
  return id.split('$$cache=')[0] ?? id
}

/**
 * Watch the module loads that Flight starts. Call this once, after plugin-rsc installs its loader and before a
 * navigation decodes Flight.
 */
export function watchModuleLoads() {
  const load = globalThis.__vite_rsc_client_require__
  if (!load) return

  globalThis.__vite_rsc_client_require__ = (id) => {
    const module = load(id)

    if (isLoading(module) && !loading.has(id)) {
      loading.set(id, module)

      const settle = () => loading.delete(id)
      module.then(settle, settle)
    }

    return module
  }
}

/**
 * Wait for the client modules with these ids that are still loading, whichever response started them. React has
 * already asked for each one, so its own handlers run first and the module is ready once this settles. A failed load
 * stays with React, which reports it where the module renders.
 */
export async function clientModulesLoaded(ids: readonly string[]) {
  const wanted = new Set(ids)
  const pending = [...loading].filter(([id]) => wanted.has(untaggedId(id))).map(([, module]) => module)

  await Promise.allSettled(pending)
}
