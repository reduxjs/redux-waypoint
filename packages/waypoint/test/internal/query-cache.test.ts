import type { StateChanges } from '../../src/internal/hydration'

import { createApi, fakeBaseQuery, setupListeners } from '@reduxjs/toolkit/query'
import { setTimeout as delay } from 'node:timers/promises'
import { expect, test, vi } from 'vitest'

import {
  deliverChanges,
  refreshDelivery,
  restoreSlices,
  startDelivery,
  stateChanges,
} from '../../src/internal/hydration'
import { changedQueries } from '../../src/internal/query-cache'
import { prepareStore } from '../../src/store'
import { deferred } from '../helpers/async'

const route = { pathname: '/projects/alpha/summary', pattern: '/projects/:id/summary' }

type Summary = { id: string; openTasks: number }
type ServiceError = { status: number }

/** A summary request that stays open until the test answers it. */
type SummaryRequest = {
  id: string
  signal: AbortSignal
  respond(openTasks: number): void
  fail(status: number): void
}

/**
 * Create a store with an RTK Query API for a project service. The server and the browser each create their own API
 * instance with the same reducer path, as their separate bundles do.
 */
function createProjectService() {
  const requests: SummaryRequest[] = []
  const lifecycles: string[] = []

  const api = createApi({
    reducerPath: 'projectsApi',
    baseQuery: fakeBaseQuery<ServiceError>(),
    endpoints: (build) => ({
      getSummary: build.query<Summary, string>({
        queryFn(id, { signal }) {
          const answer = deferred<{ data: Summary } | { error: ServiceError }>()
          requests.push({
            id,
            signal,
            respond: (openTasks) => answer.resolve({ data: { id, openTasks } }),
            fail: (status) => answer.resolve({ error: { status } }),
          })

          return answer.promise
        },
        onCacheEntryAdded(id) {
          lifecycles.push(id)
        },
      }),
      closeTask: build.mutation<number, string>({ queryFn: () => ({ data: 1 }) }),
    }),
  })

  const store = prepareStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(api.middleware),
    apis: [api],
  })(route)

  type RequestOptions = Parameters<typeof api.endpoints.getSummary.initiate>[1]

  return {
    api,
    store,
    requests,
    lifecycles,
    /** Subscribe to a project's summary, as a query hook does. */
    subscribe: (id: string, options?: RequestOptions) => store.dispatch(api.endpoints.getSummary.initiate(id, options)),
    summary: (id: string) => api.endpoints.getSummary.select(id)(store.getState()),
  }
}

type ProjectService = ReturnType<typeof createProjectService>
type Answer = { openTasks: number } | { status: number }

/** Answer summary requests in a fresh server store and return the changes its response delivers. */
async function serverChanges(answers: Record<string, Answer>) {
  const server = createProjectService()
  const before = server.store.getState()
  const results = Object.keys(answers).map((id) => server.subscribe(id))

  for (const request of server.requests) {
    const answer = answers[request.id]!
    if ('openTasks' in answer) request.respond(answer.openTasks)
    else request.fail(answer.status)
  }

  await Promise.all(results)
  return stateChanges(before, server.store.getState())
}

function navigate(browser: ProjectService, changes: StateChanges) {
  deliverChanges(browser.store, startDelivery(route, changes))
}

/** A response's changes reach the browser when a page starts, in the page's update frames, or in a refresh. */
const deliveries: Record<string, (browser: ProjectService, changes: StateChanges) => void> = {
  'a navigation': navigate,
  'an update frame'(browser, changes) {
    const page = startDelivery(route, { slices: {} })
    deliverChanges(browser.store, page)
    deliverChanges(browser.store, restoreSlices(page.meta, changes))
  },
  'a refresh': (browser, changes) => deliverChanges(browser.store, refreshDelivery(changes, {})),
}

test('changed settled entries are delivered with only their public fields', async () => {
  const server = createProjectService()
  const before = server.store.getState()
  const results = [server.subscribe('alpha'), server.subscribe('beta')]

  server.requests[0]!.respond(3)
  server.requests[1]!.fail(503)
  await Promise.all(results)

  expect(changedQueries(before, server.store.getState())).toStrictEqual({
    projectsApi: {
      'getSummary("alpha")': {
        status: 'fulfilled',
        endpointName: 'getSummary',
        arg: 'alpha',
        data: { id: 'alpha', openTasks: 3 },
      },
      'getSummary("beta")': {
        status: 'rejected',
        endpointName: 'getSummary',
        arg: 'beta',
        error: { status: 503 },
        requestId: expect.any(String),
        startedTimeStamp: expect.any(Number),
      },
    },
  })
})

test('pending, removed and unchanged entries are not delivered', async () => {
  const server = createProjectService()
  const alpha = server.subscribe('alpha')
  server.requests[0]!.respond(3)
  await alpha

  const settled = server.store.getState()
  const beta = server.subscribe('beta')
  expect(changedQueries(settled, server.store.getState())).toBeUndefined()

  server.requests[1]!.respond(4)
  await beta
  expect(Object.keys(changedQueries(settled, server.store.getState())?.projectsApi ?? {})).toEqual([
    'getSummary("beta")',
  ])

  server.store.dispatch(server.api.util.resetApiState())
  expect(changedQueries(settled, server.store.getState())).toBeUndefined()
})

test('RTK Query bookkeeping is never delivered', async () => {
  vi.useFakeTimers()

  try {
    const server = createProjectService()
    const created = server.store.getState()

    // The first action registers the middleware. The application then reports focus and network changes.
    setupListeners(server.store.dispatch, (dispatch, { onFocusLost, onOffline }) => {
      dispatch(onFocusLost())
      dispatch(onOffline())
      return () => {}
    })

    expect(server.store.getState().projectsApi.config).toMatchObject({ focused: false, online: false })
    expect(stateChanges(created, server.store.getState())).toStrictEqual({ slices: {} })

    const alpha = server.subscribe('alpha')
    server.requests[0]!.respond(3)
    await alpha
    const settled = server.store.getState()

    // Another subscriber reuses the entry. RTK Query copies its subscriptions into the store on a timer.
    server.subscribe('alpha')
    await vi.advanceTimersByTimeAsync(500)
    await server.store.dispatch(server.api.endpoints.closeTask.initiate('alpha'))

    const { projectsApi } = server.store.getState()
    expect(projectsApi.subscriptions).not.toBe(settled.projectsApi.subscriptions)
    expect(projectsApi.mutations).not.toBe(settled.projectsApi.mutations)
    expect(stateChanges(settled, server.store.getState())).toStrictEqual({ slices: {} })
  } finally {
    vi.useRealTimers()
  }
})

test('a delivered result creates the browser entry, and a query hook then reuses it without a request', async () => {
  const browser = createProjectService()
  navigate(browser, await serverChanges({ alpha: { openTasks: 5 } }))

  expect(browser.summary('alpha')).toMatchObject({ status: 'fulfilled', data: { id: 'alpha', openTasks: 5 } })

  await expect(browser.subscribe('alpha')).resolves.toMatchObject({ data: { openTasks: 5 } })
  expect(browser.requests).toHaveLength(0)
})

test('a delivered result replaces a settled browser result or failure', async () => {
  const browser = createProjectService()
  const alpha = browser.subscribe('alpha')
  browser.requests[0]!.respond(2)
  await alpha

  navigate(browser, await serverChanges({ alpha: { openTasks: 5 } }))
  expect(browser.summary('alpha')).toMatchObject({ status: 'fulfilled', data: { openTasks: 5 } })

  const beta = browser.subscribe('beta')
  browser.requests[1]!.fail(503)
  await beta

  navigate(browser, await serverChanges({ beta: { openTasks: 6 } }))
  expect(browser.summary('beta')).toMatchObject({ status: 'fulfilled', data: { openTasks: 6 } })
  expect(browser.summary('beta')).not.toHaveProperty('error')
})

test('a delivered result wins over a browser request already running for its key, without aborting it', async () => {
  const browser = createProjectService()
  const owner = browser.subscribe('alpha')
  const joined = browser.subscribe('alpha')
  const [request] = browser.requests

  navigate(browser, await serverChanges({ alpha: { openTasks: 5 } }))

  // The delivered data shows at once, while the entry keeps fetching.
  expect(browser.summary('alpha')).toMatchObject({ status: 'pending', data: { openTasks: 5 } })
  expect(request?.signal.aborted).toBe(false)

  // Refetching joins the running request rather than starting another.
  void owner.refetch()
  expect(browser.requests).toHaveLength(1)

  request?.respond(2)
  await expect(owner).resolves.toMatchObject({ data: { openTasks: 5 } })
  await expect(joined).resolves.toMatchObject({ data: { openTasks: 5 } })
  expect(browser.summary('alpha')).toMatchObject({ status: 'fulfilled', data: { openTasks: 5 } })
})

test('a browser request that was running when a result arrived can still fail next to the delivered data', async () => {
  const browser = createProjectService()
  const alpha = browser.subscribe('alpha')

  navigate(browser, await serverChanges({ alpha: { openTasks: 5 } }))
  browser.requests[0]!.fail(503)
  await alpha

  expect(browser.summary('alpha')).toMatchObject({
    status: 'rejected',
    data: { openTasks: 5 },
    error: { status: 503 },
  })
})

test('a browser request started after a delivery wins over it', async () => {
  const browser = createProjectService()
  navigate(browser, await serverChanges({ alpha: { openTasks: 5 } }))

  const refetched = browser.subscribe('alpha', { forceRefetch: true })
  browser.requests[0]!.respond(8)
  await refetched

  expect(browser.summary('alpha')).toMatchObject({ status: 'fulfilled', data: { openTasks: 8 } })
})

test.each(Object.entries(deliveries))(
  'a failure delivered in %s without browser data is recorded, and a query hook retries it once',
  async (_, deliver) => {
    const browser = createProjectService()
    deliver(browser, await serverChanges({ beta: { status: 503 } }))

    expect(browser.summary('beta')).toMatchObject({ status: 'rejected', error: { status: 503 } })
    expect(browser.summary('beta')).not.toHaveProperty('data')

    const retry = browser.subscribe('beta')
    expect(browser.requests.map(({ id }) => id)).toEqual(['beta'])

    browser.requests[0]!.respond(4)
    await retry
    expect(browser.summary('beta')).toMatchObject({ status: 'fulfilled', data: { openTasks: 4 } })
  },
)

test.each(Object.entries(deliveries))(
  'a failure delivered in %s keeps settled browser data, as a failed refetch does, and a query hook reuses it',
  async (_, deliver) => {
    const browser = createProjectService()
    const alpha = browser.subscribe('alpha')
    browser.requests[0]!.respond(2)
    await alpha

    deliver(browser, await serverChanges({ alpha: { status: 503 } }))
    expect(browser.summary('alpha')).toMatchObject({
      status: 'rejected',
      data: { openTasks: 2 },
      error: { status: 503 },
    })

    browser.subscribe('alpha')
    expect(browser.requests).toHaveLength(1)
  },
)

test('a delivered failure leaves an entry alone while a browser request for it is running', async () => {
  const browser = createProjectService()
  browser.subscribe('alpha')
  const running = browser.store.getState().projectsApi.queries['getSummary("alpha")']

  navigate(browser, await serverChanges({ alpha: { status: 503 } }))

  expect(browser.store.getState().projectsApi.queries['getSummary("alpha")']).toBe(running)
})

test('a failure written without browser data starts no cache lifecycle for its key, even after later results', async () => {
  const browser = createProjectService()
  navigate(browser, await serverChanges({ beta: { status: 503 } }))

  const retry = browser.subscribe('beta')
  browser.requests[0]!.respond(4)
  await retry

  const fetched = browser.subscribe('gamma')
  browser.requests[1]!.respond(1)
  await fetched

  navigate(browser, await serverChanges({ beta: { openTasks: 6 } }))

  // RTK Query starts a lifecycle only for an entry that a request or an upsert creates.
  expect(browser.lifecycles).toEqual(['gamma'])
})

test('an update frame from a replaced delivery dispatches no upserts and writes no failures', async () => {
  const browser = createProjectService()
  const replaced = startDelivery(route, { slices: {} })
  deliverChanges(browser.store, replaced)
  deliverChanges(browser.store, startDelivery(route, { slices: {} }))

  const late = restoreSlices(replaced.meta, await serverChanges({ alpha: { openTasks: 5 }, beta: { status: 503 } }))
  const dispatch = vi.spyOn(browser.store, 'dispatch')
  deliverChanges(browser.store, late)

  expect(dispatch.mock.calls).toEqual([[late]])
  expect(browser.summary('alpha').status).toBe('uninitialized')
  expect(browser.summary('beta').status).toBe('uninitialized')
})

test('results for endpoints the browser API lacks are skipped and reported, while their failures are recorded', async () => {
  const server = createProjectService()
  const withTeam = server.api.injectEndpoints({
    endpoints: (build) => ({
      getOwner: build.query<string, string>({ queryFn: () => ({ data: 'Ada' }) }),
      getMembers: build.query<string[], string>({ queryFn: () => ({ error: { status: 403 } }) }),
    }),
  })

  const before = server.store.getState()
  const results = [
    server.store.dispatch(withTeam.endpoints.getOwner.initiate('alpha')),
    server.store.dispatch(withTeam.endpoints.getMembers.initiate('alpha')),
    server.subscribe('alpha'),
  ]
  server.requests[0]!.respond(5)
  await Promise.all(results)

  const browser = createProjectService()
  const report = vi.spyOn(console, 'error').mockImplementation(() => {})

  try {
    navigate(browser, stateChanges(before, server.store.getState()))

    expect(report).toHaveBeenCalledOnce()
    expect(report.mock.calls[0]?.[0]).toMatch(/endpoints "getOwner" are not defined on the browser API "projectsApi"/)
  } finally {
    report.mockRestore()
  }

  const { queries } = browser.store.getState().projectsApi
  expect(Object.keys(queries)).toEqual(['getSummary("alpha")', 'getMembers("alpha")'])
  expect(browser.summary('alpha')).toMatchObject({ status: 'fulfilled', data: { openTasks: 5 } })

  // Recording a failure needs no endpoint, so the browser still selects the error the server selected.
  expect(queries['getMembers("alpha")']).toMatchObject({ status: 'rejected', error: { status: 403 } })
})

test('a delivery notifies store subscribers once', async () => {
  const browser = createProjectService()
  browser.subscribe('beta')

  const changes = await serverChanges({ alpha: { openTasks: 5 }, beta: { openTasks: 6 }, gamma: { status: 503 } })
  const notified = vi.fn()
  browser.store.subscribe(notified)

  navigate(browser, changes)

  // RTK auto-batches its upserts and would otherwise notify again after a short timer.
  await delay(20)
  expect(notified).toHaveBeenCalledOnce()
  expect(browser.summary('beta')).toMatchObject({ status: 'pending', data: { openTasks: 6 } })
})

test('a delivery leaves unrelated entries and RTK Query bookkeeping alone', async () => {
  const browser = createProjectService()
  const gamma = browser.subscribe('gamma')
  browser.requests[0]!.respond(1)
  await gamma

  browser.subscribe('beta')
  setupListeners(browser.store.dispatch, (dispatch, { onFocusLost, onOffline }) => {
    dispatch(onFocusLost())
    dispatch(onOffline())
    return () => {}
  })

  const before = browser.store.getState().projectsApi
  navigate(browser, await serverChanges({ alpha: { openTasks: 5 } }))
  const after = browser.store.getState().projectsApi

  expect(after.queries['getSummary("gamma")']).toBe(before.queries['getSummary("gamma")'])
  expect(after.queries['getSummary("beta")']).toBe(before.queries['getSummary("beta")'])
  expect(after.subscriptions).toBe(before.subscriptions)
  expect(after.config).toBe(before.config)
  expect(after.config).toMatchObject({ focused: false, online: false })
})
