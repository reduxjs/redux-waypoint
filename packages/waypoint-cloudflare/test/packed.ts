import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { findPackageJSON } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Install the tarball outside the workspace so the consumer sees only the published entry points and its own globals.
const directory = await mkdtemp(join(await realpath(tmpdir()), 'waypoint-cloudflare-'))

try {
  await cp(new URL('../.artifacts/package.tgz', import.meta.url), join(directory, 'adapter.tgz'))
  const dependencies: Record<string, string> = { '@reduxjs/waypoint-cloudflare': 'file:./adapter.tgz' }
  for (const name of ['@types/node', 'typescript', 'vite']) {
    const manifest = findPackageJSON(name, import.meta.url)
    assert.ok(manifest, `Missing workspace dependency ${name}`)
    dependencies[name] = JSON.parse(await readFile(manifest, 'utf8')).version
  }

  await writeFile(join(directory, 'package.json'), JSON.stringify({ private: true, type: 'module', dependencies }))
  // Like the workspace, use workerd's platform package without running its install script.
  await writeFile(join(directory, 'pnpm-workspace.yaml'), 'permissions:\n  workerd:\n    build: false\n')

  const pnpm = process.env.npm_execpath
  assert.ok(pnpm, 'Run through pnpm pack:check')
  execFileSync(pnpm, ['install', '--prefer-offline', '--strict-peer-dependencies', '--loglevel', 'warn'], {
    cwd: directory,
    stdio: 'inherit',
  })

  await writeFile(
    join(directory, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        module: 'NodeNext',
        target: 'ES2022',
        lib: ['ES2022'],
        types: ['node'],
        strict: true,
        skipLibCheck: false,
        noEmit: true,
      },
    }),
  )
  await writeFile(
    join(directory, 'vite.config.ts'),
    `
    import { cloudflare } from '@reduxjs/waypoint-cloudflare'
    import { defineConfig } from 'vite'

    export const minimal = defineConfig({ plugins: [cloudflare({ name: 'reader' })] })

    export default defineConfig({
      plugins: [
        cloudflare({
          name: 'library',
          entrypoint: 'worker.ts',
          exports: { Counter: { type: 'durable-object', storage: 'sqlite' } },
          limits: { cpuMs: 50 },
          env: { SETTINGS: { type: 'json', value: { sections: ['books', 'authors'] } } },
        }),
      ],
    })
  `,
  )

  const tsc = join(directory, 'node_modules/typescript/bin/tsc')
  execFileSync(process.execPath, [tsc, '-p', '.'], { cwd: directory, stdio: 'inherit' })
} finally {
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
}
