import { expectTypeOf, test } from 'vitest'

import { defineStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import * as filtered from '../fixtures/module-types/filtered'
import * as guarded from '../fixtures/module-types/guarded'
import * as project from '../fixtures/module-types/project'
import * as projectSelection from '../fixtures/module-types/project-selection'

test('binding modules retains the loader, selector and component types for each file', () => {
  const createStore = defineStore({ reducer: { showActivity: (state = true) => state } })
  const handler = createDocumentHandler([], { project, projectSelection, filtered }, createStore)

  expectTypeOf(handler).toEqualTypeOf<(request: Request) => Promise<Response>>()

  createDocumentHandler([], {
    // @ts-expect-error The component expects a project ID, but the loader returns a title.
    project: { loader: () => ({ title: 'Home' }), default: project.default },
  })

  // @ts-expect-error The default store does not provide the selector's showActivity state.
  createDocumentHandler([], { projectSelection })
})

test('binding modules checks route middleware against each file’s own inputs', () => {
  createDocumentHandler([], { guarded })

  createDocumentHandler([], {
    filtered: {
      ...filtered,
      middleware: [
        ({ params }) => {
          expectTypeOf(params.id).toEqualTypeOf<string | undefined>()
        },
      ],
    },
  })

  createDocumentHandler([], {
    // @ts-expect-error Route middleware is an array of functions.
    guarded: { ...guarded, middleware: guarded.middleware[0] },
  })
})
