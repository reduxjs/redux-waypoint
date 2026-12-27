import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  globSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { publishingRepository } from '../../tools/release/packages.ts'
import { isStableVersion } from '../../tools/release/versions.ts'

const name = '@reduxjs/waypoint'
const astro = fileURLToPath(new URL('bin/astro.mjs', import.meta.resolve('astro/package.json')))

async function npmLatest() {
  const response = await fetch('https://registry.npmjs.org/@reduxjs%2fwaypoint', {
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`npm returned HTTP ${response.status} for ${name}`)

  const record: { name: string; 'dist-tags'?: { latest?: unknown } } = await response.json()
  if (record?.name !== name) throw new Error(`Expected npm metadata for ${name}`)
  return record['dist-tags']?.latest
}

async function releaseTag() {
  const version = process.env.WAYPOINT_DOCS_VERSION ?? (await npmLatest())
  if (!isStableVersion(version)) throw new Error(`Invalid ${name} latest version: ${version}. Expected X.Y.Z.`)
  return 'v' + version
}

/** A depth-one fetch in a disposable repository leaves the caller's refs, index and working tree alone. */
function checkoutRelease(root: string, tag: string, destination: string) {
  const ref = 'refs/tags/' + tag
  const local = spawnSync('git', ['show-ref', '--verify', '--quiet', ref], { cwd: root }).status === 0
  const source = local ? root : `https://github.com/${publishingRepository}.git`

  execFileSync('git', ['init', '--quiet', destination])
  execFileSync('git', ['fetch', '--quiet', '--depth=1', '--no-tags', source, ref], { cwd: destination })
  execFileSync('git', ['checkout', '--quiet', '--detach', 'FETCH_HEAD'], { cwd: destination })

  const pkg = JSON.parse(readFileSync(join(destination, 'packages/waypoint/package.json'), 'utf8'))
  if (pkg.name !== name || pkg.version !== tag.slice(1)) {
    throw new Error(`Invalid documentation snapshot for ${name} at ${tag}`)
  }
}

function prepareSite(site: string, release: string) {
  // Only pre-versioning releases have this fixed config shape. Copy their declarations
  // without loading the old integrations or guessing the order from today's guides.
  const sidebar = join(release, 'sidebar.ts')
  if (!existsSync(sidebar)) {
    const config = readFileSync(join(release, 'astro.config.ts'), 'utf8')
    const section = config.match(/function section\b.*?\n}/s)?.[0]
    const items = config.match(/^([ \t]*)sidebar: (\[.*?^\1\]),/ms)?.[2]
    if (!section || !items) throw new Error('Missing sidebar in the release documentation config.')
    writeFileSync(sidebar, `${section}\nexport const sidebar = ${items}\n`)
  }

  // Keep public assets, navigation and all relative paths to the original docs and examples.
  rmSync(join(release, 'src'), { recursive: true })
  for (const path of ['astro.config.ts', 'src', '../shared/metadata.ts']) {
    cpSync(join(site, path), join(release, path), { recursive: true })
  }
}

/** Publish one directory only after both revisions pass their own static builds. */
export async function buildDocs(site = import.meta.dirname) {
  const tag = await releaseTag().catch((cause) => {
    throw new Error(`Could not resolve the published version of ${name} for Latest.`, { cause })
  })
  console.log(`Building Latest from ${tag} and Next from the working tree.`)

  // Nest the snapshot under the site so both Astro projects resolve the same node_modules.
  mkdirSync(join(site, '.artifacts'), { recursive: true })
  using work = mkdtempDisposableSync(join(site, '.artifacts/docs-'))
  const root = resolve(site, '../..')
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  const snapshot = join(work.path, 'release')
  const release = join(snapshot, 'website/docs')
  checkoutRelease(root, tag, snapshot)
  prepareSite(site, release)

  const latest = join(work.path, 'latest')
  const next = join(work.path, 'next')

  function build(project: string, output: string, sourceRef: string, other: string) {
    execFileSync(process.execPath, [astro, 'build', '--outDir', output], {
      cwd: project,
      stdio: 'inherit',
      env: {
        ...process.env,
        WAYPOINT_DOCS_TAG: tag,
        WAYPOINT_DOCS_REF: sourceRef,
        WAYPOINT_OTHER_DOCS: join(other, 'docs'),
      },
    })

    if (!existsSync(join(output, 'getting-started/introduction/index.html'))) {
      throw new Error(`Missing documentation introduction for ${sourceRef}.`)
    }
  }

  build(release, latest, tag, root)
  build(site, next, commit, snapshot)

  // Assemble only after Pagefind and link validation have finished for each independent site.
  for (const file of globSync('sitemap-*.xml', { cwd: next })) rmSync(join(next, file))
  renameSync(next, join(latest, 'next'))
  rmSync(join(site, 'dist'), { recursive: true, force: true })
  renameSync(latest, join(site, 'dist'))
}

if (import.meta.main) await buildDocs()
