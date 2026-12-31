import type { ComponentFile } from '../src/component-files'

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, createServer, normalizePath } from 'vite'
import { expect, test } from 'vitest'

import { componentExports } from '../src/component-files'
import { clientViewSpecifier } from '../src/module-ids'
import { routeModules } from '../src/route-modules'

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url))

const examples = [
  {
    moduleKind: 'route module',
    lines: [
      "import type { ReactNode } from 'react'",
      '',
      'export function loader() { return { title: "Projects" } }',
      '',
      'export default function Page(): ReactNode {',
      '  return <h1>Projects: {loader().title}</h1>',
      '}',
    ],
    line: 6,
    token: 'loader',
    reason: 'references the server loader',
    view: true,
  },
  {
    moduleKind: 'managed component',
    lines: [
      'interface ActionMap { [key: string]: unknown }',
      '',
      'export const actions: ActionMap = {}',
      'export default function Project() { return <p /> }',
    ],
    line: 3,
    token: 'actions',
    reason: 'Declare actions on the route',
    view: false,
  },
  {
    moduleKind: 'route module',
    lines: ['type Title = string', '', '  register(<p>Hello</p>)', 'export default () => null'],
    line: 3,
    token: 'register',
    reason: 'Move the work into a function',
    view: false,
  },
]

for (const example of examples) {
  test.each(['development', 'production'])(
    `%s points to the original TSX when a ${example.moduleKind} fails separation (${example.token})`,
    async (mode) => {
      const root = await mkdtemp(join(fixtures, '.diagnostic-'))
      const file = normalizePath(join(root, 'Project.tsx'))
      const components = new Map<string, ComponentFile>()
      if (example.moduleKind === 'managed component') {
        components.set(file, { file: 'Project.tsx', loader: false, hasInputs: false, reexportsInputs: false })
      }

      const config = {
        root,
        cacheDir: join(root, '.vite'),
        optimizeDeps: { noDiscovery: true },
        configFile: false as const,
        logLevel: 'silent' as const,
        plugins: routeModules(() => ({
          splitModules: new Set([file]),
          apiIds: new Set(),
          serverFiles: new Set<string>(),
          middlewareIds: new Set(),
          components,
          componentsDir: { path: root, physical: root },
        })),
      }
      const url = example.view ? clientViewSpecifier('/Project.tsx') : '/Project.tsx'
      const sourceLine = example.lines[example.line - 1]!
      const column = sourceLine.indexOf(example.token)
      const frame = `${example.line} | ${sourceLine}\n  | ${' '.repeat(column)}^`
      const sourceLocation = `${file}:${example.line}:${column + 1}`
      const message = `Cannot separate ${example.moduleKind}`

      try {
        await writeFile(file, example.lines.join('\r\n'))
        if (mode === 'development') {
          const server = await createServer({ ...config, server: { middlewareMode: true, watch: null } })
          try {
            const result = server.environments.client.transformRequest(url)
            await expect(result).rejects.toMatchObject({
              message: expect.stringContaining(message),
              id: file,
              loc: { line: example.line, column },
              frame: example.view ? `${sourceLocation}\n${frame}` : frame,
            })
            await expect(result).rejects.toHaveProperty('message', expect.stringContaining(example.reason))
          } finally {
            await server.close()
          }
        } else {
          const result = build({
            ...config,
            build: { write: false, rolldownOptions: { input: example.view ? clientViewSpecifier(file) : file } },
          })
          await expect(result).rejects.toThrow(message)
          await expect(result).rejects.toThrow(example.reason)
          await expect(result).rejects.toThrow(frame)
          await expect(result).rejects.toThrow(example.view ? sourceLocation : `${file}:${example.line}:${column}`)
        }
      } finally {
        await rm(root, { recursive: true, force: true, maxRetries: 3 })
      }
    },
  )
}

test('component discovery points to invalid syntax in the authored file', async () => {
  const root = await mkdtemp(join(fixtures, '.diagnostic-'))
  const file = join(root, 'Invalid.tsx')
  try {
    await writeFile(file, 'type Props = {}\nexport const loader = ;')
    expect(() => componentExports(file)).toThrow(
      `${file}:2:23\n2 | export const loader = ;\n  |                       ^`,
    )
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
})
