import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { findPackageJSON } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, relative } from 'node:path'

const waypoint = new URL('../../packages/waypoint/', import.meta.url)
const basic = new URL('../../examples/basic/', import.meta.url)

/** Install the packed core and its peers once, outside the workspace, for two independent applications. */
async function install(directory: string) {
  await cp(new URL('.artifacts/package.tgz', waypoint), join(directory, 'waypoint.tgz'))
  const dependencies: Record<string, string> = { '@reduxjs/waypoint': 'file:./waypoint.tgz' }

  for (const name of [
    '@reduxjs/toolkit',
    '@types/node',
    '@types/react',
    '@types/react-dom',
    'react',
    'react-dom',
    'react-redux',
    'typescript',
  ]) {
    const manifest = findPackageJSON(name, new URL('package.json', waypoint))
    assert.ok(manifest, `Missing workspace dependency ${name}`)
    dependencies[name] = JSON.parse(await readFile(manifest, 'utf8')).version
  }

  await writeFile(join(directory, 'package.json'), JSON.stringify({ private: true, type: 'module', dependencies }))
  const pnpm = process.env.npm_execpath
  assert.ok(pnpm, 'Run through pnpm pack:check')
  execFileSync(pnpm, ['install', '--prefer-offline', '--strict-peer-dependencies', '--loglevel', 'warn'], {
    cwd: directory,
    stdio: 'inherit',
  })
}

function checkProjects(directory: string) {
  const tsc = join(directory, 'node_modules/typescript/bin/tsc')

  function compile(...args: string[]) {
    return execFileSync(process.execPath, [tsc, ...args], { cwd: directory, encoding: 'utf8' })
  }

  const projects = [
    { app: 'plain', outDir: 'types', module: 'project.server' },
    { app: 'registered', outDir: 'node_modules/.cache/node-types', module: 'routes' },
  ]

  for (const { app, outDir, module } of projects) {
    // Distinguish omitted options from explicit false in both programs.
    for (const config of ['tsconfig.json', 'tsconfig.node.json']) {
      const { compilerOptions } = JSON.parse(compile('-p', join(app, config), '--showConfig'))
      const optIn = app === 'registered' ? true : undefined
      assert.equal(compilerOptions.strict, true)
      assert.equal(compilerOptions.exactOptionalPropertyTypes, optIn)
      assert.equal(compilerOptions.noUncheckedIndexedAccess, optIn)
      assert.equal(compilerOptions.paths, undefined)
    }

    // Account for every output, including build metadata. Nothing belongs in the shared installation.
    const declaration = join(app, outDir, module + '.d.ts')
    const outputs = compile('-b', app, '--listEmittedFiles')
      .trim()
      .split(/\r?\n/)
      .map((line) => relative(directory, line.replace(/^TSFILE: /, '')))
    assert.deepEqual(
      new Set(outputs),
      new Set([declaration, join(app, outDir, 'tsconfig.node.tsbuildinfo'), join(app, 'tsconfig.tsbuildinfo')]),
    )

    const files = compile('-p', app, '--listFilesOnly')
      .split(/\r?\n/)
      .map((file) => relative(directory, file))
    assert.ok(files.includes(declaration), `${app} must consume ${declaration}`)
    assert.ok(!files.includes(join(app, module + '.ts')), `${app} must leave ${module}.ts to the Node project`)
  }
}

const directory = await mkdtemp(join(await realpath(tmpdir()), 'waypoint-presets-'))

try {
  await install(directory)
  await cp(new URL('./presets/', import.meta.url), directory, {
    recursive: true,
    filter: (path) => !['types', 'node_modules'].includes(basename(path)) && !path.endsWith('.tsbuildinfo'),
  })

  // Exercise the example's actual project boundary with a second route manifest.
  for (const file of ['tsconfig.json', 'tsconfig.node.json', 'register.d.ts']) {
    await cp(new URL(file, basic), join(directory, 'registered', file))
  }

  checkProjects(directory)
} finally {
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
}
