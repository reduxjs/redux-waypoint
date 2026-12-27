import type { RemarkPlugin } from '@astrojs/markdown-remark'

import { statSync } from 'node:fs'
import { relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { visit } from 'unist-util-visit'

import { base, sourceRef } from './version'

export const repository = 'https://github.com/reduxjs/redux-waypoint'

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url))

function repositoryPath(path: string) {
  return relative(repositoryRoot, path).split(sep).join('/')
}

/** The authoring convention uses lowercase kebab-case paths and index.md for directory overviews. */
function pagePath(path: string) {
  return path.replace(/\/index\.md$/, '/').replace(/\.md$/, '/')
}

/** Resolve links relative to the Markdown source before Astro changes its directory and extension. */
export const remarkLinks: RemarkPlugin = () => {
  return (tree, file) => {
    if (!file.path) return

    const source = repositoryPath(file.path)
    if (!source.startsWith('docs/')) return

    // Links Validator otherwise infers the page slug relative to src/content/docs/.
    const frontmatter = file.data.astro?.frontmatter
    if (frontmatter) frontmatter.slug = pagePath(source).slice('docs'.length)

    // Reference links and images both store their URL in a definition.
    const images = new Set<string>()
    visit(tree, 'imageReference', (node) => {
      images.add(node.identifier)
    })

    visit(tree, (node) => {
      if (node.type !== 'link' && node.type !== 'definition' && node.type !== 'image') return
      if (node.url.startsWith('/docs/')) {
        node.url = base + node.url.slice('/docs/'.length)
        return
      }
      if (!node.url || /^(?:[a-z][a-z\d+.-]*:|[/?#])/i.test(node.url)) return

      const target = new URL(node.url, pathToFileURL(file.path))
      const path = repositoryPath(fileURLToPath(target))
      const entry = statSync(target, { throwIfNoEntry: false })
      if (!entry || path === '..' || path.startsWith('../')) {
        return file.fail(`${source}: Invalid relative link ${node.url}`, node)
      }

      // Leave local images to Astro's asset pipeline.
      if (node.type === 'image' || (node.type === 'definition' && images.has(node.identifier))) return

      const suffix = target.search + target.hash
      // GitHub readers land on setup instructions. The static site can offer the archive directly.
      if (path === 'examples/storefront/README.md' && suffix === '#download-starter-project') {
        node.url = base + 'downloads/waypoint-outfitters.zip'
        return
      }

      const repositoryOnly =
        path.endsWith('/README.md') || path.endsWith('/inventory.md') || path === 'docs/contributing.md'
      if (path.startsWith('docs/') && !repositoryOnly) {
        if (path.endsWith('.md')) node.url = `${base}${pagePath(path.slice('docs/'.length))}${suffix}`
        return
      }

      const view = entry.isDirectory() ? 'tree' : 'blob'
      const encodedPath = path.split('/').map(encodeURIComponent).join('/')
      node.url = `${repository}/${view}/${sourceRef}/${encodedPath}${suffix}`
    })
  }
}
