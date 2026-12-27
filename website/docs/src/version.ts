import { parseFrontmatter } from '@astrojs/markdown-remark'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const publishedTag = process.env.WAYPOINT_DOCS_TAG
export const sourceRef = process.env.WAYPOINT_DOCS_REF ?? 'main'
export const next = Boolean(publishedTag && sourceRef !== publishedTag)
export const base = next ? '/docs/next/' : '/docs/'
export const introduction = 'getting-started/introduction/'

/** The two sites use the same filename-based slugs, but a page can be missing or still a draft. */
export function counterpart(slug: string) {
  const otherBase = next ? '/docs/' : '/docs/next/'
  const directory = process.env.WAYPOINT_OTHER_DOCS

  if (directory && slug) {
    for (const file of [slug + '.md', slug + '/index.md']) {
      const path = join(directory, file)
      if (existsSync(path) && !parseFrontmatter(readFileSync(path, 'utf8')).frontmatter.draft) {
        return otherBase + slug + '/'
      }
    }
  }

  return otherBase + introduction
}
