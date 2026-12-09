import type { BaseQueryApi } from '@reduxjs/toolkit/query'

import type { ActionArgs, LoaderArgs, RequestMiddleware } from '../../src'
import type { RouteNode } from '../../src/routing/route-tree'

import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'
import { createElement } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { z } from 'zod'

import { action, createContextKey, defineRoutes, route } from '../../src'
import { actionIdentity } from '../../src/actions/protocol'
import { deliverChanges, startDelivery, stateChanges } from '../../src/internal/hydration'
import { createRequestContext } from '../../src/request-context'
import { actionOwner } from '../../src/server/actions'
import { prepareStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { deferred } from '../helpers/async'

type Book = { id: string; title: string; reader: string }

/**
 * A reader's shelf, which only the server can open. The API module declares what it provides, so it needs no import
 * from the server code that implements it.
 */
interface Shelf {
  find(id: string): Promise<Book | undefined>
}

/** Middleware sets the signed-in reader's shelf for every request. */
const shelf = createContextKey<Shelf>('shelf')

/** The store's thunk extra argument. Only the stores of server requests have a shelf. */
type ShelfExtra = { shelf: Shelf | undefined }

/** `SERVER_ONLY` answers a query that runs where there is no shelf, such as in the browser. */
type ShelfError = { status: 404 } | { status: 'SERVER_ONLY'; error: string }

const shelfOf = (api: BaseQueryApi) => (api.extra as ShelfExtra).shelf

const booksApi = createApi({
  reducerPath: 'booksApi',
  baseQuery: fakeBaseQuery<ShelfError>(),
  tagTypes: ['Book'],
  endpoints: (build) => ({
    getBook: build.query<Book, string>({
      providesTags: (_result, _error, id) => [{ type: 'Book', id }],
      async queryFn(id, api) {
        const reading = shelfOf(api)
        if (!reading) return { error: { status: 'SERVER_ONLY', error: `"${api.endpoint}" runs only on the server.` } }

        const book = await reading.find(id)
        return book ? { data: book } : { error: { status: 404 } }
      },
    }),
  }),
})

const createStore = prepareStore({
  reducer: { [booksApi.reducerPath]: booksApi.reducer },
  middleware(getDefaultMiddleware, context) {
    // Only the stores of server requests receive the request context, so only their queries can open a shelf.
    const extraArgument: ShelfExtra = { shelf: context?.get(shelf) }

    return getDefaultMiddleware({ thunk: { extraArgument } }).concat(booksApi.middleware)
  },
  apis: [booksApi],
})
type BookStore = ReturnType<typeof createStore>

/** The library's connection string. The implementation has it, and no page, state or answer may show it. */
const connection = 'postgres://library:hunter2@db.internal'

/**
 * Open the reader's shelf on the server. A test can delay a reader's lookups and let them finish later, so requests can
 * overlap.
 */
function createLibrary() {
  const held = new Map<string, Promise<void>>()
  const lookups: string[] = []

  const shelfFor = (reader: string) => ({
    connection,
    async find(id: string) {
      lookups.push(`${reader}:${id}`)
      await held.get(reader)

      return { id, title: `Book ${id}`, reader }
    },
  })

  /** Bind the shelf to the reader that the request names, as session middleware binds a database client. */
  const openShelf: RequestMiddleware = ({ request, context }) => {
    context.set(shelf, shelfFor(request.headers.get('X-Reader') ?? 'guest'))
  }

  return { held, lookups, shelfFor, middleware: [openShelf] }
}

const routes = defineRoutes([route('books/:id', 'book')])

type BookModule = { params: z.ZodObject<{ id: z.ZodString }> }

/**
 * A book page whose loader and action look the book up. The loader records each state it reads. The middleware opens
 * the library's shelves unless a test passes its own.
 */
function libraryApp(library = createLibrary(), states: unknown[] = [], middleware = library.middleware) {
  return createDocumentHandler(
    routes,
    {
      book: {
        params: z.object({ id: z.string() }),
        async loader({ params, store }: LoaderArgs<BookModule, BookStore>) {
          const book = await store.dispatch(booksApi.endpoints.getBook.initiate(params.id)).unwrap()
          states.push(store.getState())

          return { book }
        },
        actions: {
          borrow: action({
            input: z.undefined(),
            async handler(_input, { params, store }: ActionArgs<BookModule, BookStore>) {
              const book = await store.dispatch(booksApi.endpoints.getBook.initiate(params.id)).unwrap()

              return { borrowed: `${book.title} for ${book.reader}` }
            },
          }),
        },
        default: ({ data }) => createElement('p', null, `${data.book.title} for ${data.book.reader}`),
      },
    },
    createStore,
    middleware,
  )
}

function readBook(id: string, reader: string) {
  return new Request(`https://example.com/books/${id}`, { headers: { 'X-Reader': reader } })
}

async function borrowRequest(id: string, reader: string) {
  const node: RouteNode = routes.find((candidate) => candidate.file === 'book')!

  return new Request(`https://example.com/books/${id}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://example.com',
      'Sec-Fetch-Site': 'same-origin',
      'X-Reader': reader,
      'X-Waypoint-Action': actionIdentity(await actionOwner(routes, node), 'borrow'),
    },
  })
}

describe('a query with a server-only implementation', () => {
  test('runs in a loader with the implementation that middleware bound to the request', async () => {
    const library = createLibrary()
    const states: unknown[] = []
    const handle = libraryApp(library, states)

    const html = await (await handle(readBook('alpha', 'Ada'))).text()

    expect(html).toContain('<p>Book alpha for Ada</p>')
    expect(library.lookups).toEqual(['Ada:alpha'])
    expect(JSON.stringify(states)).toContain('Book alpha')
    expect(JSON.stringify(states) + html).not.toContain('hunter2')
  })

  test('uses each request’s own implementation when requests overlap', async () => {
    const library = createLibrary()
    const adaHeld = deferred<void>()
    library.held.set('Ada', adaHeld.promise)
    const handle = libraryApp(library)

    const ada = handle(readBook('alpha', 'Ada'))

    try {
      const grace = await handle(readBook('alpha', 'Grace'))
      expect(await grace.text()).toContain('<p>Book alpha for Grace</p>')
    } finally {
      adaHeld.resolve()
    }

    expect(await (await ada).text()).toContain('<p>Book alpha for Ada</p>')
  })

  test('runs in an action with its request’s implementation, and the action answers with the result', async () => {
    const library = createLibrary()
    const handle = libraryApp(library)

    const answer = await handle(await borrowRequest('beta', 'Grace'))

    expect(await answer.json()).toEqual({ data: { borrowed: 'Book beta for Grace' } })
    expect(library.lookups).toEqual(['Grace:beta'])
  })

  test('fails the request when middleware set no implementation, instead of running without one', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    try {
      const handle = libraryApp(createLibrary(), [], [])
      const response = await handle(readBook('alpha', 'Ada'))

      expect(response.status).toBe(500)
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringMatching(/"shelf" has no value/) }),
      )
    } finally {
      log.mockRestore()
    }
  })

  test('fails with the endpoint’s error in a store without the request context, as in the browser', async () => {
    const browserStore = createStore({ pathname: '/books/alpha', pattern: '/books/:id' })

    const result = await browserStore.dispatch(booksApi.endpoints.getBook.initiate('alpha'))

    expect(result).toMatchObject({
      isError: true,
      error: { status: 'SERVER_ONLY', error: '"getBook" runs only on the server.' },
    })
  })
})

describe('a delivered entry in a browser store, which has no implementation', () => {
  const page = { pathname: '/books', pattern: '/books' }

  /** Look the books up in a server request's store, and deliver their entries to a browser store as a page does. */
  async function deliverBooks(ids: string[]) {
    const { middleware, loaders, seal } = createRequestContext()
    middleware.set(shelf, createLibrary().shelfFor('Ada'))
    seal()

    const server = createStore(page, undefined, loaders)
    const before = server.getState()
    await Promise.all(ids.map((id) => server.dispatch(booksApi.endpoints.getBook.initiate(id))))

    const browser = createStore(page)
    deliverChanges(browser, startDelivery(page, stateChanges(before, server.getState())))

    return browser
  }

  test('fails with the endpoint’s error and keeps its data when it’s refetched, invalidated or polled', async () => {
    const browser = await deliverBooks(['alpha', 'beta', 'gamma'])
    const book = (id: string) => booksApi.endpoints.getBook.select(id)(browser.getState())

    await browser.dispatch(booksApi.endpoints.getBook.initiate('alpha', { forceRefetch: true }))

    browser.dispatch(booksApi.util.invalidateTags([{ type: 'Book', id: 'beta' }]))
    await Promise.all(browser.dispatch(booksApi.util.getRunningQueriesThunk()))

    const polling = browser.dispatch(
      booksApi.endpoints.getBook.initiate('gamma', { subscriptionOptions: { pollingInterval: 10 } }),
    )
    await vi.waitFor(() => expect(book('gamma').status).toBe('rejected'))
    polling.unsubscribe()

    for (const id of ['alpha', 'beta', 'gamma']) {
      expect(book(id)).toMatchObject({
        status: 'rejected',
        data: { id, reader: 'Ada' },
        error: { status: 'SERVER_ONLY' },
      })
    }
  })
})
