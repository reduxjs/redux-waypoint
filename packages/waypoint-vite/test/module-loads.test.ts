import { afterEach, expect, test, vi } from 'vitest'

import { deferred } from '../../waypoint/test/helpers/async'
import { clientModulesLoaded, watchModuleLoads } from '../src/runtime/browser/module-loads'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Load modules the way plugin-rsc does, with one promise for each id that every request for it shares. */
function moduleLoader() {
  const modules = new Map<string, ReturnType<typeof deferred<object>>>()

  function module(id: string) {
    let loading = modules.get(id)
    if (!loading) modules.set(id, (loading = deferred<object>()))

    return loading
  }

  return {
    load: (id: string) => module(id).promise,
    finish: (id: string) => module(id).resolve({}),
  }
}

/** Resolve with `'waiting'` if the promise is still pending after the next task, or `'settled'` otherwise. */
function settledYet(promise: Promise<unknown>) {
  return Promise.race([
    promise.then(() => 'settled'),
    new Promise((resolve) => setTimeout(resolve)).then(() => 'waiting'),
  ])
}

test('a destination waits only for the modules it names that are still loading', async () => {
  const loader = moduleLoader()
  vi.stubGlobal('__vite_rsc_client_require__', loader.load)
  watchModuleLoads()

  const load = (id: string) => globalThis.__vite_rsc_client_require__?.(id)

  // Another response loads a component the destination doesn't use. In development, each response tags its ids.
  void load('/components/Note.tsx')
  void load('/routes/layout.tsx$$cache=destination')
  void load('/routes/page.tsx$$cache=destination')

  const loaded = clientModulesLoaded(['/routes/layout.tsx', '/routes/page.tsx', '/routes/ready.tsx'])
  loader.finish('/routes/layout.tsx$$cache=destination')
  expect(await settledYet(loaded)).toBe('waiting')

  loader.finish('/routes/page.tsx$$cache=destination')
  expect(await settledYet(loaded)).toBe('settled')

  // A module that has finished loading has nothing left to wait for.
  expect(await settledYet(clientModulesLoaded(['/routes/page.tsx']))).toBe('settled')
})
