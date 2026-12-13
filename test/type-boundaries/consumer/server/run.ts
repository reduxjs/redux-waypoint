import type { ContextKey, RequestContext } from '@reduxjs/waypoint'

import assert from 'node:assert/strict'

// This entry runs directly in Node after emission, so its specifiers name the emitted files.
import { actions, loader } from './project.js'
import { currentSession } from './session.js'
import { createStore } from './store.js'

// Middleware would set this value during a request. A loader test can provide it directly.
const values = new Map<object, unknown>([[currentSession, { id: '7', name: 'Ada' }]])
const context: RequestContext = {
  get<Value>(key: ContextKey<Value>) {
    assert.ok(values.has(key), `Unexpected request context "${key.name}".`)
    return values.get(key) as Value
  },
}

const store = createStore({ pathname: '/projects/42', pattern: '/projects/:id' })
const result = loader({
  params: {},
  search: { limit: '10' },
  request: new Request('https://example.test/projects/42'),
  store,
  context,
})
assert.deepEqual(await result.project, { id: '42', name: 'Project 42' })
assert.equal(result.path, store.getState().waypoint.pathname)
assert.deepEqual(result.session, { id: '7', name: 'Ada' })

// Waypoint validates the input before it calls the handler, which receives the parsed value.
const input = await actions.rename.input['~standard'].validate({ name: ' Renamed ', pinned: 'yes' })
assert.ok(!input.issues)

const renamed = await actions.rename.handler(input.value, {
  params: { projectId: '0042' },
  search: { limit: '10' },
  request: new Request('https://example.test/projects/42', { method: 'POST' }),
  store,
  context,
})
assert.deepEqual(renamed, { id: '0042', name: 'Renamed', pinned: true, renamedBy: 'Ada' })
