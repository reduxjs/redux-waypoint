import type { compilePost } from './compile'

type Post = Awaited<ReturnType<typeof compilePost>>

const files = import.meta.glob<Post>(['@blog/*.md', '!@blog/README.md'], {
  eager: true,
  import: 'default',
  query: '?post',
})

const posts = Object.values(files).sort((a, b) => b.timestamp - a.timestamp || a.slug.localeCompare(b.slug, 'en'))

/** A Worker can serve requests on either side of a scheduled publication without being rebuilt. */
export function publishedPosts() {
  const now = Date.now()
  return posts.filter((post) => post.timestamp <= now)
}
