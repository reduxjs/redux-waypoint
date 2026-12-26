import type { Plugin } from 'vite'

import type { ReadBuildModules } from './build-state'

import rsc from '@vitejs/plugin-rsc'
import { normalizePath, perEnvironmentPlugin } from 'vite'

import { entries } from './application-entries'

/** plugin-rsc 0.5 applies its filename filter in this transform. Its other plugins share the main RSC manager. */
function cssExportTransform(plugins: Plugin[]) {
  const plugin = plugins.find(({ name }) => name === 'rsc:rsc-css-export-transform')
  if (!plugin) throw new Error('Could not locate the plugin-rsc CSS export transform.')

  return plugin
}

/**
 * A split module's client view owns its styles. Wrapping its server data exports as styled components can
 * change what a loader returns. Bind the upstream filename filter to the snapshot for this RSC graph.
 */
export function rscPlugins(stateFor: ReadBuildModules) {
  const plugins = rsc({ entries })
  const css = cssExportTransform(plugins)

  const scopedCss = perEnvironmentPlugin(css.name, (environment) => {
    if (environment.name !== 'rsc') return false

    const { splitModules, apiIds } = stateFor(environment.getTopLevelConfig())
    const filter = (file: string) => {
      const id = normalizePath(file)
      return !splitModules.has(id) && !apiIds.has(id)
    }

    return cssExportTransform(rsc({ entries, rscCssTransform: { filter } }))
  })

  return plugins.map((plugin) => (plugin === css ? scopedCss : plugin))
}
