import type { Example, ExampleFile } from './examples.ts'

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const tsc = join(import.meta.dirname, 'node_modules/typescript/bin/tsc')

/** A browser project consumes declarations from its Node project, just like the example applications. */
function writeProject(directory: string, files: Example) {
  const node: string[] = []
  const browser: string[] = []

  for (const { name, code } of files) {
    const path = join(directory, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, code)

    // Server Component views share the application's JSX and DOM types with the interactive components they render.
    if (/\.server(\.d)?\.ts$/.test(name) || name === 'vite.config.ts' || name === 'routes.ts') {
      node.push(name)
    } else {
      browser.push(name)
    }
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
      const folder = `example-${index}`
      for (const file of files) sources.set(`${folder}/${file.name}`, file)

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
