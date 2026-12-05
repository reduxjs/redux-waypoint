import type { RequestContext } from '@reduxjs/waypoint'

import assert from 'node:assert/strict'

// This entry runs directly in Node after emission, so its specifiers name the emitted files.
import { loader } from './project.js'
import { createStore } from './store.js'

// This loader reads no request context.
const context: RequestContext = {
  get(key) {
    throw new Error(`Unexpected request context "${key.name}".`)
  },
}

const store = createStore({ pathname: '/projects/42', pattern: '/projects/:id' })
const result = loader({
  params: {},
  search: { limit: 10 },
  request: new Request('https://example.test/projects/42'),
  store,
  context,
})
assert.deepEqual(await result.project, { id: '42', name: 'Project 42' })
assert.equal(result.path, store.getState().waypoint.pathname)
