import { expectTypeOf, test } from 'vitest'

import { prepareStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import * as filtered from '../fixtures/module-types/filtered'
import * as project from '../fixtures/module-types/project'
import * as projectSelection from '../fixtures/module-types/project-selection'

test('binding modules retains the loader, selector and component types for each file', () => {
  const createStore = prepareStore({ reducer: { showActivity: (state = true) => state } })
  const handler = createDocumentHandler([], { project, projectSelection, filtered }, createStore)

  expectTypeOf(handler).toEqualTypeOf<(request: Request) => Promise<Response>>()

  createDocumentHandler([], {
    // @ts-expect-error The component expects a project ID, but the loader returns a title.
    project: { loader: () => ({ title: 'Home' }), default: project.default },
  })

  // @ts-expect-error The default store does not provide the selector's showActivity state.
  createDocumentHandler([], { projectSelection })
})
