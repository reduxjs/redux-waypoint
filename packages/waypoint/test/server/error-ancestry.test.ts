import type { RouteDeclaration } from '../../src/routing/route-tree'
import type { ModuleTable } from '../../src/server/module-binding'
import type { MatchedDocument } from '../../src/server/request'

import { createElement } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { defineRoutes, layout, route } from '../../src/index'
import { createRequestHandler } from '../../src/server/request'
import { createDefaultStore } from '../../src/store'

afterEach(() => {
  vi.restoreAllMocks()
})

/** Request a page through the request handler and keep its matched routes, without rendering them. */
async function openPage(declarations: readonly RouteDeclaration[], modules: ModuleTable, path: string) {
  let document: MatchedDocument | undefined

  const handle = createRequestHandler({
    routes: defineRoutes(declarations),
    modules,
    createStore: createDefaultStore,
    render: async (matched) => {
      document = matched

      // The page's work lasts until its body ends, so a body that never ends keeps the selections running.
      return new Response(new ReadableStream())
    },
  })

  const response = await handle(new Request(new URL(path, 'https://example.com')))
  if (!document) throw new Error(`Expected "${path}" to start a page`)

  const { routes } = document

  /** Each occurrence of `file` in the matched chain, from the root. */
  function occurrences(file: string) {
    return routes.filter((presentation) => presentation.file === file)
  }

  /** The error boundary that shows the failures of the outermost occurrence of `file`. */
  function boundaryOf(file: string) {
    const [presentation] = occurrences(file)
    if (!presentation) throw new Error(`Expected "${file}" to match "${path}"`)

    return presentation.errorRegion.boundary
  }

  /** Wait until the outermost occurrence of `file` is ready or failed. */
  async function settled(file: string) {
    const [presentation] = occurrences(file)
    if (!presentation) throw new Error(`Expected "${file}" to match "${path}"`)

    let current = presentation.current()

    while (current.status === 'pending') {
      await current.work.catch(() => {})
      current = presentation.current()
    }

    return current
  }

  return { occurrences, boundaryOf, settled, close: () => response.body?.cancel() }
}

const shell = { default: () => null }

/** A project route without its own ErrorBoundary. */
const plainProject = { loader: () => ({ name: 'Ada' }), default: () => null }

const project = { ...plainProject, ErrorBoundary: () => createElement('p', null, 'Project unavailable') }

const members = {
  loader: (): { count: number } => {
    throw new Error('The members service is unavailable')
  },

  default: () => null,
}

describe('an error region records the depth of the route that declares its ErrorBoundary', () => {
  test('when the declaring route’s own loader fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const failingProject = {
      ...project,
      loader: (): { name: string } => {
        throw new Error('The project database is unavailable')
      },
    }

    const page = await openPage(
      [layout('shell', [route('projects/:id', 'project')])],
      { shell, project: failingProject },
      '/projects/7',
    )

    expect((await page.settled('project')).status).toBe('failed')
    expect(page.boundaryOf('project')).toMatchObject({ file: 'project', depth: 1 })

    await page.close()
  })

  test('when a descendant without an ErrorBoundary fails, the boundary keeps its declaring depth', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const page = await openPage(
      [layout('shell', [route('projects/:id', 'project', [layout('tabs', [route('members', 'members')])])])],
      { shell, project, tabs: shell, members },
      '/projects/7/members',
    )

    expect((await page.settled('members')).status).toBe('failed')
    expect(page.boundaryOf('members')).toMatchObject({ file: 'project', depth: 1 })
    expect(page.boundaryOf('members')).toBe(page.boundaryOf('project'))

    await page.close()
  })

  test('routes outside a declared ErrorBoundary belong to the root error region', async () => {
    const page = await openPage(
      [layout('shell', [route('projects/:id', 'project', [route('members', 'members')])])],
      { shell, project, members: { default: () => null } },
      '/projects/7/members',
    )

    expect(page.boundaryOf('shell')).toBeUndefined()
    expect(page.boundaryOf('members')).toMatchObject({ file: 'project', depth: 1 })

    await page.close()
  })

  test('a file reused at two levels owns each level’s failures at the depth of that occurrence', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const frame = { ErrorBoundary: () => createElement('p', null, 'Frame unavailable'), default: () => null }
    const page = await openPage(
      [layout('frame', [route('projects/:id', 'project', [layout('frame', [route('members', 'members')])])])],
      { frame, project: plainProject, members },
      '/projects/7/members',
    )

    const [outer, inner] = page.occurrences('frame')
    expect(outer?.errorRegion.boundary).toMatchObject({ file: 'frame', depth: 0 })
    expect(inner?.errorRegion.boundary).toMatchObject({ file: 'frame', depth: 2 })
    expect(page.boundaryOf('project')).toBe(outer?.errorRegion.boundary)

    // The members route fails inside the inner occurrence, so its ErrorBoundary reads the routes above that occurrence.
    expect((await page.settled('members')).status).toBe('failed')
    expect(page.boundaryOf('members')).toBe(inner?.errorRegion.boundary)

    await page.close()
  })
})
