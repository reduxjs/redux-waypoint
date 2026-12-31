import type { ApplicationModule } from '../../packages/waypoint-vite/src/application-discovery.ts'
import type { Example, ExampleFile } from './examples.ts'

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { normalizePath, runnerImport } from 'vite'

import { createCopy, overlaysThrough } from '../../examples/storefront/checkpoints/create.ts'
import { generateDeclarations } from '../../packages/waypoint-vite/src/declarations.ts'

// Load the plugin's source inspector with Vite so its extensionless imports work in the Node CLI.
// Only the inspector runs. Examples can contain incomplete routes and must never execute their Vite configs.
const inspector = normalizePath(join(import.meta.dirname, '../../packages/waypoint-vite/src/module-source.ts'))
const { module: inspectorModule } = await runnerImport<
  typeof import('../../packages/waypoint-vite/src/module-source.ts')
>(inspector, { configFile: false })

const tsc = join(import.meta.dirname, 'node_modules/typescript/bin/tsc')

// Match whole lines so a fragment cannot accidentally match part of an identifier.
export function containsExcerpt(source: string, excerpt: string) {
  const lines = (code: string) =>
    '\n' +
    code
      .trim()
      .split(/\r?\n/)
      .map((line) => line.trimStart())
      .join('\n') +
    '\n'
  return excerpt.trim() !== '' && lines(source).includes(lines(excerpt))
}

/** A browser project consumes declarations from its Node project, just like the example applications. */
function writeProject(directory: string, files: Example) {
  const checkpoint = files[0]?.checkpoint
  if (checkpoint) {
    createCopy(directory, overlaysThrough(checkpoint))
    for (const file of files) {
      const source = readFileSync(join(directory, file.name), 'utf8')
      if (!containsExcerpt(source, file.code)) {
        throw new Error(`${file.page}:${file.fenceLine}: Example differs from ${checkpoint}/${file.name}`)
      }
    }
    return 'tsconfig.json'
  }

  const node: string[] = []
  const browser: string[] = []
  const modules: ApplicationModule[] = []

  for (const { name, code, kind } of files) {
    const path = join(directory, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, code)

    // Server Component views share the application's JSX and DOM types with the interactive components they render.
    if (/\.server(\.d)?\.ts$/.test(name) || name === 'vite.config.ts' || name === 'routes.ts' || name === 'server.ts') {
      node.push(name)
    } else {
      browser.push(name)

      if (kind === 'route') {
        // A page excerpt may show only its loader. Rely on .api.ts to identify API routes.
        modules.push({ ...inspectorModule.inspectRoute(path, false), file: path, mounts: [] })
      } else if (kind === 'component') {
        const { hasInputs, reexportsInputs } = inspectorModule.inspectComponent(path)
        modules.push({ kind, file: path, hasInputs, reexportsInputs })
      }
    }
  }

  if (modules.length) {
    writeFileSync(join(directory, 'waypoint.d.ts'), generateDeclarations(directory, modules))
    browser.push('waypoint.d.ts')
  }

  // A standalone snippet can use top-level await and a grouped helper must export anything it wants to share.
  const options = {
    jsxImportSource: '@reduxjs/waypoint',
    exactOptionalPropertyTypes: true,
    noUncheckedIndexedAccess: true,
    moduleDetection: 'force',
  }

  if (node.length) {
    const config = {
      extends: '@reduxjs/waypoint/tsconfig.node.json',
      compilerOptions: { ...options, customConditions: ['node'], outDir: './node_modules/.cache/node-types' },
      files: node,
    }
    writeFileSync(join(directory, 'tsconfig.node.json'), JSON.stringify(config))
  }

  if (browser.length) {
    const config = {
      extends: '@reduxjs/waypoint/tsconfig.json',
      compilerOptions: { ...options, customConditions: ['browser'] },
      files: browser,
      references: node.length ? [{ path: './tsconfig.node.json' }] : [],
    }
    writeFileSync(join(directory, 'tsconfig.json'), JSON.stringify(config))
  }

  return browser.length ? 'tsconfig.json' : 'tsconfig.node.json'
}

/** Match the stable, non-pretty tsc location prefix. Leave diagnostic codes, messages and continuations intact. */
function diagnostics(output: string, directory: string, sources: Map<string, ExampleFile>) {
  return output
    .replaceAll('\\', '/')
    .replaceAll(directory.replaceAll('\\', '/') + '/', '')
    .replace(/^(.+?)\((\d+),(\d+)\): /gm, (prefix, path: string, line: string, column: string) => {
      const file = sources.get(path)
      if (!file) return prefix

      const offset = file.columnOffsets[Number(line) - 1] ?? 0
      return `${file.page}:${file.fenceLine + Number(line)}:${offset + Number(column)} (${file.name}): `
    })
    .replace(/(['"])example-\d+\//g, '$1')
    .trim()
}

/** Use one solution build so TypeScript can reuse work without sharing globals or module augmentations. */
export function checkExamples(examples: Example[]) {
  if (!examples.length) return

  const parent = join(import.meta.dirname, '.artifacts')
  mkdirSync(parent, { recursive: true })
  const directory = mkdtempSync(join(parent, 'examples-'))

  try {
    const sources = new Map<string, ExampleFile>()
    const references = examples.map((files, index) => {
      const checkpoint = files[0]?.checkpoint
      const folder = checkpoint ? `example-${index}/${checkpoint}` : `example-${index}`

      // Use the full checkpoint's line numbers when several excerpts share one file.
      if (checkpoint) mkdirSync(join(directory, `example-${index}`))
      else {
        for (const file of files) sources.set(`${folder}/${file.name}`, file)
      }

      const config = writeProject(join(directory, folder), files)
      return { path: `./${folder}/${config}` }
    })
    writeFileSync(join(directory, 'tsconfig.json'), JSON.stringify({ files: [], references }))

    const result = spawnSync(process.execPath, [tsc, '-b', '--pretty', 'false'], {
      cwd: directory,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    })
    if (result.error) throw result.error
    if (result.status !== 0) {
      const message = diagnostics(result.stdout + result.stderr, directory, sources)
      throw new Error(message || `TypeScript exited with ${result.signal ?? result.status}.`)
    }
  } finally {
    rmSync(directory, { recursive: true, force: true, maxRetries: 3 })
  }
}
