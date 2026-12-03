import { createElement } from 'react'
import { describe, expect, test } from 'vitest'

import { defineRoutes, index, layout, route } from '../../src/index'
import { createDocumentHandler } from '../fixtures/document'

const routes = defineRoutes([
  layout('./root.tsx', [
    index('./home.tsx'),
    route('projects/:projectId', './project.tsx', [layout('./project-layout.tsx', [index('./project-index.tsx')])]),
  ]),
])

const handle = createDocumentHandler(routes, {
  './root.tsx': {
    default: ({ children }) => createElement('main', null, children),
  },
  './home.tsx': {
    default: () => createElement('h1', null, 'Home'),
  },
  './project.tsx': {
    default: ({ params, children }) => createElement('article', { 'data-project': params.projectId }, children),
  },
  './project-layout.tsx': {
    default: ({ children }) => createElement('section', null, children),
  },
  './project-index.tsx': {
    default: ({ params }) => createElement('h1', null, params.projectId),
  },
})

describe('document requests', () => {
  test('renders the root index inside its layout as a complete HTML document', async () => {
    const response = await handle(new Request('https://example.com/?tab=home'))

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/^text\/html\b/i)

    const html = await response.text()

    expect(html).toMatch(/^<!doctype html>\s*<html\b/i)
    expect(html).toMatch(/<body\b[^>]*>.*<main><h1>Home<\/h1><\/main>.*<\/body>\s*<\/html>\s*$/s)
  })

  test('supplies empty data and loaderData to a loaderless route module', async () => {
    const document = createDocumentHandler(defineRoutes([index('./home.tsx')]), {
      './home.tsx': {
        default: ({ data, loaderData }) => {
          expect(data).toStrictEqual({})
          expect(loaderData).toStrictEqual({})

          return createElement('h1', null, 'Home')
        },
      },
    })

    const response = await document(new Request('https://example.com/'))

    expect(await response.text()).toContain('<h1>Home</h1>')
  })

  test('passes decoded params through the winning route, layout, and index in nesting order', async () => {
    const response = await handle(new Request('https://example.com/projects/caf%C3%A9%2Fa%252Fb?tab=files'))
    const html = await response.text()

    expect(response.status).toBe(200)
    expect(html).toContain(
      '<main><article data-project="café/a%2Fb"><section><h1>café/a%2Fb</h1></section></article></main>',
    )
  })

  test('escapes a decoded parameter in both document text and attributes', async () => {
    const response = await handle(new Request('https://example.com/projects/%3Cb%3E%26%22'))
    const html = await response.text()

    expect(html).toContain('data-project="&lt;b&gt;&amp;&quot;"')
    expect(html).toContain('<h1>&lt;b&gt;&amp;&quot;</h1>')
  })

  test.each(['/missing', '/projects', '/projects/42/', '/projects/%FF'])('returns 404 for %s', async (path) => {
    const response = await handle(new Request(new URL(path, 'https://example.com')))

    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(await response.text()).toContain('<h1>Not Found</h1>')
  })

  test.each([
    ['/', 200],
    ['/missing', 404],
  ] as const)('returns headers alone for HEAD %s', async (path, status) => {
    const response = await handle(new Request(new URL(path, 'https://example.com'), { method: 'HEAD' }))

    expect(response.status).toBe(status)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.body).toBeNull()
  })

  test('identifies the supported methods for a non-document request', async () => {
    const response = await handle(new Request('https://example.com/', { method: 'POST' }))

    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET, HEAD')
  })

  test('renders independent documents when one handler serves overlapping requests', async () => {
    const [first, second] = await Promise.all([
      handle(new Request('https://example.com/projects/first')),
      handle(new Request('https://example.com/projects/second')),
    ])

    expect(await first.text()).toContain('<h1>first</h1>')
    expect(await second.text()).toContain('<h1>second</h1>')
  })
})
