import type { InlineConfig, ResolvedConfig } from 'vite'

import type { ApplicationModule } from './application-discovery'

import { realpath } from 'node:fs/promises'
import { resolveConfig } from 'vite'

import { checkDeclarations, writeDeclarations } from './declaration-file'
import { generateDeclarations } from './declarations'

// Vite may load the app's plugin and the CLI from different bundles. Keep the request local to
// this config resolution, even when another application is resolving in the same process.
export const typegenRequest = Symbol.for('@reduxjs/waypoint-vite/typegen')

type TypegenRequest = { modules?: readonly ApplicationModule[] }

export type TypegenConfig = InlineConfig & { [typegenRequest]?: TypegenRequest }

/** Use the same module identities and relative imports for the CLI and the development server. */
export async function generateApplicationTypes(
  config: ResolvedConfig,
  modules: readonly ApplicationModule[],
  operation: 'check' | 'write',
) {
  const root = config.resolve.preserveSymlinks ? config.root : await realpath(config.root)
  const source = generateDeclarations(root, modules)

  if (operation === 'check') await checkDeclarations(root, source)
  else await writeDeclarations(root, source)
}

/** Resolve the development configuration without starting a server. Only the CLI owns writes here. */
export async function typegen(operation: 'check' | 'write', config: InlineConfig = {}) {
  const request: TypegenRequest = {}
  const inline: TypegenConfig = { ...config, [typegenRequest]: request }
  const resolved = await resolveConfig(inline, 'serve')
  if (!request.modules) throw new Error('Add waypoint() to your Vite plugins before running `waypoint typegen`.')

  await generateApplicationTypes(resolved, request.modules, operation)
}
