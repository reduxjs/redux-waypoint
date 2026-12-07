import type { SelectArgs } from '../../src/index'
import type { RouteDeclaration } from '../../src/routing/route-tree'
import type { ModuleTable } from '../../src/server/module-binding'
import type { MatchedDocument } from '../../src/server/request'

import { setImmediate } from 'node:timers/promises'
import { createElement } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { z } from 'zod'

import { defineRoutes, index, layout, route } from '../../src/index'
import { serializeComponentInputs } from '../../src/modules/component-inputs'
import { createRequestContext } from '../../src/request-context'
import { componentLoaders } from '../../src/server/component-loaders'
import { createRequestHandler } from '../../src/server/request'
import { createDefaultStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { deferred } from '../helpers/async'

afterEach(() => {
  vi.restoreAllMocks()
})

function captureErrorLog() {
  return vi.spyOn(console, 'error').mockImplementation(() => {})
}

/**
 * Request a page through the request handler and keep its matched routes, so a test can follow each route's selection
 * without rendering it. `browserFiles` names the route files whose selectors also run in the browser.
 */
async function openPage(
  declarations: readonly RouteDeclaration[],
  modules: ModuleTable,
  path: string,
  browserFiles?: ReadonlySet<string>,
) {
  let document: MatchedDocument | undefined

  const handle = createRequestHandler(
    defineRoutes(declarations),
    modules,
    createDefaultStore,
    async (matched) => {
      document = matched

      // The page's work lasts until its body ends, so a body that never ends keeps the selections running.
      return new Response(new ReadableStream())
    },
    [],
    undefined,
    browserFiles,
  )

  const response = await handle(new Request(new URL(path, 'https://example.com')))
  if (!document) throw new Error(`Expected "${path}" to start a page`)

  const { routes } = document

  /** The current selection of the outermost route of `file`. */
  function selection(file: string) {
    const presentation = routes.find((route) => route.file === file)
    if (!presentation) throw new Error(`Expected "${file}" to match "${path}"`)

    return presentation.current()
  }

  /** Wait until the selection of `file` is ready or failed. */
  async function settled(file: string) {
    let current = selection(file)

    while (current.status === 'pending') {
      await current.work.catch(() => {})
      current = selection(file)
    }

    return current
  }

  return { routes, selection, settled, close: () => response.body?.cancel() }
}

/** Selected data of a ready selection, so an assertion can compare it in one step. */
function dataOf(result: { status: string; fields?: { data: Record<string, unknown> } }) {
  if (result.status !== 'ready' || !result.fields) throw new Error(`Expected a ready selection, got ${result.status}`)

  return result.fields.data
}

const shell = {
  loader: () => ({ title: 'Waypoint' }),
  default: () => null,
}

const project = {
  params: z.object({ id: z.coerce.number() }),
  search: z.object({ compare: z.string().optional() }),
  loader: () => ({ name: 'Ada' }),
  default: () => null,
}

const members = {
  loader: () => ({ count: 3 }),
  default: () => null,
}

describe('a route’s selector reading the routes above it', () => {
  test('reads the validated params, search and loader data of its parent and of distant ancestors', async () => {
    const memberList = {
      select(_state: unknown, { params, routeData }: SelectArgs<{}>) {
        const projectRoute = routeData<typeof project>('/projects/:id')

        return {
          ownId: params.id,
          projectId: projectRoute.params.id,
          compare: projectRoute.search.compare,
          name: projectRoute.loaderData.name,
          count: routeData<typeof members>('/projects/:id/members').loaderData.count,
          title: routeData<typeof shell>('/').loaderData.title,
        }
      },

      default: () => null,
    }

    const page = await openPage(
      [layout('shell', [route('projects/:id', 'project', [route('members', 'members', [index('member-list')])])])],
      { shell, project, members, 'member-list': memberList },
      '/projects/7/members?compare=main',
    )

    expect(dataOf(page.selection('member-list'))).toEqual({
      ownId: '7',
      projectId: 7,
      compare: 'main',
      name: 'Ada',
      count: 3,
      title: 'Waypoint',
    })

    await page.close()
  })

  test('reads params and search at once, and waits for the loader data only when it reads it', async () => {
    const record = deferred<{ name: string }>()
    const slowProject = { ...project, loader: () => record.promise }

    const membersByParams = {
      ...members,
      select: (_state: unknown, { routeData }: SelectArgs<{}>) => ({
        projectId: routeData<typeof project>('/projects/:id').params.id,
      }),
    }

    const memberList = {
      select: (_state: unknown, { routeData }: SelectArgs<{}>) => ({
        name: routeData<typeof project>('/projects/:id').loaderData.name,
      }),

      default: () => null,
    }

    const page = await openPage(
      [route('projects/:id', 'project', [route('members', 'members', [index('member-list')])])],
      { project: slowProject, members: membersByParams, 'member-list': memberList },
      '/projects/7/members',
    )

    expect(page.selection('project').status).toBe('pending')
    expect(dataOf(page.selection('members'))).toEqual({ projectId: 7 })
    expect(page.selection('member-list').status).toBe('pending')

    record.resolve({ name: 'Ada' })

    expect(dataOf(await page.settled('member-list'))).toEqual({ name: 'Ada' })
    await page.close()
  })

  test('waits for a deferred field of an ancestor’s loader data, and a rejection names that ancestor to retry', async () => {
    const errors = captureErrorLog()
    const update = deferred<string>()

    const projectWithUpdate = {
      ...project,
      loader: () => ({ name: 'Ada', update: update.promise }),
      select: (_state: unknown, { loaderData }: { loaderData: { name: string } }) => ({ name: loaderData.name }),
    }

    const latest = {
      select: (_state: unknown, { read, routeData }: SelectArgs<{}>) => ({
        latest: read(routeData<typeof projectWithUpdate>('/projects/:id').loaderData.update),
      }),

      default: () => null,
    }

    const page = await openPage(
      [route('projects/:id', 'project', [index('latest')])],
      { project: projectWithUpdate, latest },
      '/projects/7',
    )

    expect(dataOf(page.selection('project'))).toEqual({ name: 'Ada' })
    expect(page.selection('latest').status).toBe('pending')

    const failure = new Error('The update service is unavailable')
    update.reject(failure)

    expect(await page.settled('latest')).toEqual({ status: 'failed', error: failure, producer: 'project' })
    expect(errors).toHaveBeenCalledExactlyOnceWith('Module "latest" failed.', failure)

    await page.close()
  })

  test('leaves an ancestor’s loader failure to that ancestor, so the route that reads it stays pending', async () => {
    const errors = captureErrorLog()
    const record = deferred<{ name: string }>()
    const failingProject = { ...project, loader: () => record.promise }

    const memberList = {
      select: (_state: unknown, { routeData }: SelectArgs<{}>) => ({
        name: routeData<typeof project>('/projects/:id').loaderData.name,
      }),

      default: () => null,
    }

    const page = await openPage(
      [route('projects/:id', 'project', [index('member-list')])],
      { project: failingProject, 'member-list': memberList },
      '/projects/7',
    )

    const failure = new Error('The project database is unavailable')
    record.reject(failure)

    expect(await page.settled('project')).toEqual({ status: 'failed', error: failure, producer: 'project' })

    await setImmediate()
    expect(page.selection('member-list').status).toBe('pending')
    expect(errors).toHaveBeenCalledExactlyOnceWith('Module "project" failed.', failure)

    await page.close()
  })

  test('a document shows only the ancestor’s Error view when its loader fails under a route that reads it', async () => {
    const errors = captureErrorLog()

    const handle = createDocumentHandler(defineRoutes([route('projects/:id', 'project', [index('overview')])]), {
      project: {
        loader: async (): Promise<{ name: string }> => {
          throw new Error('The project database is unavailable')
        },

        Error: () => createElement('p', null, 'Project unavailable'),
        default: ({ children }) => createElement('main', null, children),
      },

      overview: {
        select: (_state: unknown, { routeData }: SelectArgs<{}>) => ({
          name: routeData<{ loader: () => Promise<{ name: string }> }>('/projects/:id').loaderData.name,
        }),

        Error: () => createElement('p', null, 'Overview unavailable'),
        default: ({ data }) => createElement('h1', null, data.name),
      },
    })

    const html = await (await handle(new Request('https://example.com/projects/7'))).text()

    expect(html).toContain('<p>Project unavailable</p>')
    expect(html).not.toContain('Overview unavailable')
    expect(errors).toHaveBeenCalledExactlyOnceWith('Module "project" failed.', expect.any(Error))
  })

  test.each([
    {
      name: 'no enclosing route has',
      declarations: [route('projects/:id', 'project', [route('members', 'members')])],
      pattern: '/teams/:id' as const,
      message: 'No enclosing route has the pattern "/teams/:id". Enclosing routes: "/projects/:id" (project).',
    },
    {
      name: 'only the reading route has',
      declarations: [route('projects/:id', 'project', [route('members', 'members')])],
      pattern: '/projects/:id/members' as const,
      message: 'No enclosing route has the pattern "/projects/:id/members"',
    },
    {
      name: 'a route and a pathless layout share',
      declarations: [route('projects/:id', 'project', [layout('tabs', [route('members', 'members')])])],
      pattern: '/projects/:id' as const,
      message: 'The pattern "/projects/:id" names more than one enclosing route',
    },
  ])('fails the reading route’s selection when $name the pattern', async ({ declarations, pattern, message }) => {
    const errors = captureErrorLog()

    const reader = {
      select: (_state: unknown, { routeData }: SelectArgs<{}>) => ({
        id: routeData<typeof project>(pattern).params.id,
      }),

      default: () => null,
    }

    const tabs = { default: () => null }
    const page = await openPage(declarations, { project, tabs, members: reader }, '/projects/7/members')
    const result = await page.settled('members')

    expect(result).toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: expect.stringContaining(message) }),
      producer: undefined,
    })
    expect(errors).toHaveBeenCalledExactlyOnceWith('Module "members" failed.', expect.any(Error))

    await page.close()
  })

  test.each([
    { pattern: '/' as const, status: 'ready' },
    { pattern: '/projects/:id' as const, status: 'failed' },
  ])('a reused file reads only the routes above its outermost occurrence: $pattern is $status', async (example) => {
    captureErrorLog()

    const panel = {
      select: (_state: unknown, { routeData }: SelectArgs<{}>) => ({
        found: Object.keys(routeData<typeof project>(example.pattern).params),
      }),

      default: () => null,
    }

    const page = await openPage(
      [layout('shell', [layout('panel', [route('projects/:id', 'project', [index('panel')])])])],
      { shell, panel, project },
      '/projects/7',
    )

    const occurrences = page.routes.filter((presentation) => presentation.file === 'panel')
    expect(occurrences.map((presentation) => presentation.node.kind)).toEqual(['layout', 'index'])

    const result = await page.settled('panel')
    expect(result.status).toBe(example.status)
    expect(occurrences.map((presentation) => presentation.current())).toEqual([result, result])

    if (result.status === 'failed') {
      expect(result.error).toEqual(
        new Error('No enclosing route has the pattern "/projects/:id". Enclosing routes: "/" (shell).'),
      )
    }

    await page.close()
  })

  test('an index reads the layout that shares its pattern', async () => {
    const home = {
      select: (_state: unknown, { routeData }: SelectArgs<{}>) => ({
        title: routeData<typeof shell>('/').loaderData.title,
      }),

      default: () => null,
    }

    const page = await openPage([layout('shell', [index('home')])], { shell, home }, '/')

    expect(dataOf(page.selection('home'))).toEqual({ title: 'Waypoint' })
    await page.close()
  })
})

describe('routes whose selectors also run in the browser', () => {
  /**
   * The shell and the detail index render only on the server. The project and its members also render in the
   * browser. The project reads the shell, and the detail reads both routes above it.
   */
  const declarations = [
    layout('shell', [route('projects/:id', 'project', [index('detail'), route('members', 'members')])]),
  ]

  const modules = {
    shell,

    project: {
      ...project,
      select: (_state: unknown, { routeData }: SelectArgs<{}>) => ({
        title: routeData<typeof shell>('/').loaderData.title,
      }),
    },

    detail: {
      select: (_state: unknown, { routeData }: SelectArgs<{}>) => ({
        title: routeData<typeof shell>('/').loaderData.title,
        id: routeData<typeof project>('/projects/:id').params.id,
      }),

      default: () => null,
    },

    members: {
      select: (_state: unknown, { routeData }: SelectArgs<{}>) => ({
        id: routeData<typeof project>('/projects/:id').params.id,
      }),

      default: () => null,
    },
  }

  const browserFiles = new Set(['project', 'members'])

  test('a client route’s selector fails when it names a server-only route, as it would in the browser', async () => {
    const errors = captureErrorLog()
    const page = await openPage(declarations, modules, '/projects/7', browserFiles)

    expect(await page.settled('project')).toEqual({
      status: 'failed',
      error: new Error(
        'The route "/" renders only on the server, so code that runs in the browser can’t read its data. Read it in ' +
          'the select of a server-only route, or pass what the browser needs down as props.',
      ),
    })
    expect(errors).toHaveBeenCalledExactlyOnceWith('Module "project" failed.', expect.any(Error))

    await page.close()
  })

  test('a server-only route’s selector reads server-only and client routes alike', async () => {
    captureErrorLog()
    const page = await openPage(declarations, modules, '/projects/7', browserFiles)

    expect(dataOf(page.selection('detail'))).toEqual({ title: 'Waypoint', id: 7 })
    await page.close()
  })

  test('a client route’s selector reads a client route above it', async () => {
    captureErrorLog()
    const page = await openPage(declarations, modules, '/projects/7/members', browserFiles)

    expect(dataOf(page.selection('members'))).toEqual({ id: 7 })
    await page.close()
  })

  test('without browser files, every route renders on the server and reads any route above it', async () => {
    const page = await openPage(declarations, modules, '/projects/7')

    expect(dataOf(page.selection('project'))).toEqual({ title: 'Waypoint' })
    await page.close()
  })
})

test('a managed component’s selector can’t read route data, since it can render under any route', async () => {
  const request = new Request('https://example.com/projects/7')
  const store = createDefaultStore({ pathname: '/projects/7', pattern: '/projects/:id' })
  const { loaders: context, seal } = createRequestContext()
  seal()

  const start = componentLoaders({ request, store, context }, { params: { id: '7' }, search: {} }, request.signal)
  const card = start(
    'ProjectCard',
    { select: (_state, { routeData }) => ({ id: routeData<typeof project>('/projects/:id').params.id }) },
    serializeComponentInputs({}),
  )

  const pending = card.current()
  if (pending.status === 'pending') await pending.work.catch(() => {})

  expect(card.current()).toEqual({
    status: 'failed',
    error: new Error('A managed component’s selector can’t read route data. Read it with useRouteData in its view.'),
    producer: undefined,
  })
})
