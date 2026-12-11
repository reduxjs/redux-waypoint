import type { ReactNode } from 'react'

import type { PresentationScope } from '../../src/server/route-presentation'

import { createElement } from 'react'
import { expect, test } from 'vitest'

import { expectConsoleError } from '../../../../test/expected-console-error'
import { defineRoutes, index, layout } from '../../src/index'
import { createDefaultStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { deferred, readDocument } from '../helpers/async'

type Level = { pending: boolean; title: Promise<string> }

/**
 * A shell, a middle layout and a page. The shell owns the error region of the routes below it, and its data is ready
 * unless the test passes its title. The middle and page load the titles the test passes, and each exports Pending only
 * when the test asks for it. The middle is ready, without Pending, unless the test passes one.
 */
function shellApp(
  scope: PresentationScope,
  { shell, middle, page }: { shell?: Promise<string>; middle?: Level; page: Level },
) {
  const shellTitle = shell ?? Promise.resolve('Shell')
  const middleLevel = middle ?? { pending: false, title: Promise.resolve('Middle') }

  const routes = defineRoutes([layout('shell', [layout('middle', [index('page')])])])
  const modules = {
    shell: {
      loader: () => ({ title: shellTitle }),
      Pending: () => createElement('p', null, 'Loading shell'),
      ErrorBoundary: () => createElement('p', null, 'Shell unavailable'),
      default: ({ data, children }: { data: { title: string }; children: ReactNode }) =>
        createElement('main', null, createElement('h1', null, data.title), children),
    },
    middle: {
      loader: () => ({ title: middleLevel.title }),
      ...(middleLevel.pending && { Pending: () => createElement('p', null, 'Loading middle') }),
      default: ({ data, children }: { data: { title: string }; children: ReactNode }) =>
        createElement('section', null, createElement('h2', null, data.title), children),
    },
    page: {
      loader: () => ({ title: page.title }),
      ...(page.pending && { Pending: () => createElement('p', null, 'Loading page') }),
      default: ({ data }: { data: { title: string } }) => createElement('h2', null, data.title),
    },
  }

  return createDocumentHandler(routes, modules, createDefaultStore, [], scope)
}

test('a streamed document shows a ready boundary owner while a child behind its own Pending loads', async () => {
  const title = deferred<string>()
  const read = readDocument(
    await shellApp('boundary', { page: { pending: true, title: title.promise } })(new Request('https://example.com/')),
  )

  const first = await read('Loading page')
  expect(first).toContain('<h1>Shell</h1>')

  title.resolve('Page ready')
  expect(await read()).toContain('<h2>Page ready</h2>')
})

test('in the region scope that complete documents use, a boundary owner waits for its whole region', async () => {
  const title = deferred<string>()
  const read = readDocument(
    await shellApp('region', { page: { pending: true, title: title.promise } })(new Request('https://example.com/')),
  )

  expect(await read('Loading shell')).not.toContain('<h1>Shell</h1>')

  title.resolve('Page ready')
  const later = await read()
  expect(later).toContain('<h1>Shell</h1>')
  expect(later).toContain('<h2>Page ready</h2>')
})

test('a boundary owner still waits for a child that React reveals with it, and shows its failure in its place', async () => {
  const failure = new Error('private page failure')
  expectConsoleError('Module "page" failed.', failure)

  const title = deferred<string>()
  const read = readDocument(
    await shellApp('boundary', { page: { pending: false, title: title.promise } })(new Request('https://example.com/')),
  )

  expect(await read('Loading shell')).not.toContain('<h1>Shell</h1>')

  title.reject(failure)
  const later = await read()
  expect(later).toContain('<p>Shell unavailable</p>')
  expect(later).not.toContain('<h1>Shell</h1>')
  expect(later).not.toContain('private page failure')
})

test('a failure behind its own Pending after the owner appeared shows the owner’s ErrorBoundary where the child would be', async () => {
  const failure = new Error('private page failure')
  expectConsoleError('Module "page" failed.', failure)

  const title = deferred<string>()
  const read = readDocument(
    await shellApp('boundary', { page: { pending: true, title: title.promise } })(new Request('https://example.com/')),
  )

  expect(await read('Loading page')).toContain('<h1>Shell</h1>')

  title.reject(failure)
  const later = await read()
  expect(later).toContain('<p>Shell unavailable</p>')
  expect(later).not.toContain('private page failure')
})

test('an intermediate route’s Pending lets the owner appear before the routes below it', async () => {
  const middle = deferred<string>()
  const page = deferred<string>()
  const handle = shellApp('boundary', {
    middle: { pending: true, title: middle.promise },
    page: { pending: false, title: page.promise },
  })
  const read = readDocument(await handle(new Request('https://example.com/')))

  expect(await read('Loading middle')).toContain('<h1>Shell</h1>')

  middle.resolve('Middle ready')
  page.resolve('Page ready')
  const later = await read()
  expect(later).toContain('<h2>Middle ready</h2>')
  expect(later).toContain('<h2>Page ready</h2>')
})

test('a pending boundary owner shows a failure behind a Pending at once, without waiting for its own data', async () => {
  const failure = new Error('private page failure')
  expectConsoleError('Module "page" failed.', failure)

  const shell = deferred<string>()
  const title = deferred<string>()
  const read = readDocument(
    await shellApp('boundary', { shell: shell.promise, page: { pending: true, title: title.promise } })(
      new Request('https://example.com/'),
    ),
  )

  await read('Loading shell')

  title.reject(failure)
  const later = await read('Shell unavailable')
  expect(later).not.toContain('<h1>')
  expect(later).not.toContain('private page failure')

  shell.resolve('Shell')
})
