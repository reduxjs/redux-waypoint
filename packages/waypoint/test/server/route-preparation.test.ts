import type { DocumentState } from '../../src/server/module-binding'

import { setImmediate } from 'node:timers/promises'
import { createElement } from 'react'
import { useSelector } from 'react-redux'
import { expect, test, vi } from 'vitest'

import { defineRoutes, index, layout, response, route } from '../../src'
import { createRequestHandler } from '../../src/server/request'
import { createDocumentHandler } from '../fixtures/document'
import { visits } from '../fixtures/visits'
import { createVisitsStore } from '../fixtures/visits-store'
import { deferred, readDocument } from '../helpers/async'

type VisitsStore = ReturnType<typeof createVisitsStore>
type VisitsState = ReturnType<VisitsStore['getState']>

function get(path: string) {
  return new Request(new URL(path, 'https://example.com'))
}

/** Let the loaders' pending work run, then tell whether the handler has answered yet. */
async function hasAnswered(answer: Promise<Response>) {
  const waiting = Symbol('waiting')

  return (await Promise.race([answer, setImmediate(waiting)])) !== waiting
}

test('delays the response for a route’s top-level loader work, then renders without its Pending view', async () => {
  const name = deferred<string>()
  const pending = vi.fn(() => createElement('p', null, 'Loading project'))

  const handle = createDocumentHandler(defineRoutes([route('projects/:id', 'project')]), {
    project: {
      async loader() {
        return { name: await name.promise }
      },
      Pending: pending,
      default: ({ data }) => createElement('h1', null, data.name),
    },
  })

  const answer = handle(get('/projects/7'))
  expect(await hasAnswered(answer)).toBe(false)

  name.resolve('Waypoint')
  const html = await (await answer).text()

  expect(html).toContain('<h1>Waypoint</h1>')
  expect(pending).not.toHaveBeenCalled()
})

test('commits the response once top-level work settles, while a deferred field shows the Pending view', async () => {
  const name = deferred<string>()
  const activity = deferred<string>()

  const handle = createDocumentHandler(defineRoutes([route('projects/:id', 'project')]), {
    project: {
      async loader() {
        const project = await name.promise

        return response({ name: project, activity: activity.promise }, { headers: { 'X-Project': project } })
      },
      Pending: () => createElement('p', null, 'Loading activity'),
      default: ({ data }) => createElement('h1', null, `${data.name}: ${data.activity}`),
    },
  })

  const answer = handle(get('/projects/7'))
  expect(await hasAnswered(answer)).toBe(false)

  name.resolve('Waypoint')
  const page = await answer
  const read = readDocument(page)

  expect(page.status).toBe(200)
  expect(page.headers.get('X-Project')).toBe('Waypoint')
  expect(await read('Loading activity')).not.toContain('<h1>')

  activity.resolve('3 new tasks')
  expect(await read()).toContain('<h1>Waypoint: 3 new tasks</h1>')
})

test('waits for the top-level work of a child its layout omits, but not for the child’s deferred fields', async () => {
  const archive = deferred<void>()

  const handle = createDocumentHandler(defineRoutes([layout('shell', [route('archive', 'archive')])]), {
    shell: { default: () => createElement('p', null, 'The archive is closed') },
    archive: {
      async loader() {
        await archive.promise

        return { entries: new Promise<string[]>(() => {}) }
      },
      default: () => createElement('p', null, 'Archive'),
    },
  })

  const answer = handle(get('/archive'))
  expect(await hasAnswered(answer)).toBe(false)

  archive.resolve()

  expect(await (await answer).text()).toContain('<p>The archive is closed</p>')
})

test('a layout’s first render sees what a deeper asynchronous loader dispatched', async () => {
  const store = createVisitsStore()

  const handle = createDocumentHandler(
    defineRoutes([layout('shell', [index('home')])]),
    {
      shell: {
        select: (state: VisitsState) => ({ count: state.visits }),
        default({ data, children }) {
          const count = useSelector((state: VisitsState) => state.visits)

          return createElement(
            'main',
            null,
            createElement('p', null, `Selected ${data.count}, hook ${count}`),
            children,
          )
        },
      },
      home: {
        async loader({ store }: { store: VisitsStore }) {
          await setImmediate()
          store.dispatch(visits.actions.increment())

          return { title: 'Home' }
        },
        default: ({ data }) => createElement('h1', null, data.title),
      },
    },
    () => store,
  )

  const html = await (await handle(get('/'))).text()

  expect(html).toContain('<main><p>Selected 1, hook 1</p><h1>Home</h1></main>')
})

test('the renderer starts after the loaders’ dispatches, with the state from before them to compare', async () => {
  let states: { initial: DocumentState; rendered: DocumentState } | undefined

  const modules = {
    home: {
      async loader({ store }: { store: VisitsStore }) {
        await setImmediate()
        store.dispatch(visits.actions.increment())

        return {}
      },
      default: () => null,
    },
  }

  const handle = createRequestHandler({
    routes: defineRoutes([index('home')]),
    modules,
    createStore: createVisitsStore,
    render: async (document) => {
      states = { initial: document.initialState, rendered: document.store.getState() }

      return new Response(null)
    },
  })

  await handle(get('/'))

  expect(states).toEqual({
    initial: expect.objectContaining({ visits: 0 }),
    rendered: expect.objectContaining({ visits: 1 }),
  })
})
