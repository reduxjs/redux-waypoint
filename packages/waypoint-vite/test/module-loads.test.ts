import { afterEach, expect, test, vi } from 'vitest'

import { deferred } from '../../waypoint/test/helpers/async'
import { collectModuleLoads, watchModuleLoads } from '../src/runtime/module-loads'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Load modules the way plugin-rsc does, with one promise for each module that every request for it shares. */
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

test('a destination waits for the module loads Flight asks for while it collects them', async () => {
  const loader = moduleLoader()
  vi.stubGlobal('__vite_rsc_client_require__', loader.load)
  watchModuleLoads()

  const load = (id: string) => globalThis.__vite_rsc_client_require__?.(id)

  // A superseded visit started these loads. The destination asks for the layout again.
  void load('superseded')
  void load('layout')

  const loads = collectModuleLoads()
  void load('layout')
  void load('page')
  loads.stop()
  void load('later')

  const settled = loads.settled()
  loader.finish('layout')
  expect(await settledYet(settled)).toBe('waiting')

  loader.finish('page')
  expect(await settledYet(settled)).toBe('settled')
})
