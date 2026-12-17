import { expect, test } from 'vitest'

import { compilePost } from '../blog/compile'

const file = 'blog/readers.md'
const timestamp = '2026-12-18T10:00:00-05:00'

test('a Markdown filename becomes the slug and code fences use the homepage themes', async () => {
  const post = await compilePost(
    file,
    [
      '---',
      'title: "Readers: a guide"',
      `publishedAt: ${timestamp}`,
      'description: >-',
      '  A short',
      '  guide.',
      'author: Sam',
      '---',
      '## Reading',
      '',
      'See [the docs](/docs/).',
      '',
      '~~~tsx',
      'const heading = <h1>Books</h1>',
      '~~~',
    ].join('\r\n'),
  )

  expect(post).toMatchObject({
    slug: 'readers',
    title: 'Readers: a guide',
    description: 'A short guide.',
    author: 'Sam',
    publishedAt: timestamp,
  })
  expect(post.html).toContain('<h2>Reading</h2>')
  expect(post.html).toContain('<a href="/docs/">the docs</a>')
  expect(post.html).toContain('--shiki-light')
  expect(post.html).toContain('--shiki-dark')
})

test('only title and publication time are required, and raw HTML and unknown fences are escaped', async () => {
  const source = `---
title: Readers
publishedAt: 2026-01-01T00:00:00Z
---
<script>alert(1)</script>

~~~example
<a>
~~~
`
  const post = await compilePost(file, source)
  expect(post.html).toContain('&lt;script&gt;')
  expect(post.html).toContain('&lt;a&gt;')
  expect(post.html).not.toContain('<script>')
})

test.each([
  ['title', `publishedAt: ${timestamp}`],
  ['title', `title: " "\npublishedAt: ${timestamp}`],
  ['publishedAt', 'title: Readers'],
  ['publishedAt', 'title: Readers\npublishedAt: 2026-12-18'],
  ['publishedAt', 'title: Readers\npublishedAt: 2026-12-18T10:00:00'],
  ['publishedAt', 'title: Readers\npublishedAt: 2026-02-29T10:00:00Z'],
  ['publishedAt', 'title: Readers\npublishedAt: 2026-12-18T10:00:00+25:00'],
  ['description', `title: Readers\npublishedAt: ${timestamp}\ndescription: false`],
  ['author', `title: Readers\npublishedAt: ${timestamp}\nauthor: [Sam]`],
])('reports the filename and invalid %s for %s', async (field, fields) => {
  await expect(compilePost(file, `---\n${fields}\n---\n`)).rejects.toThrow(
    new RegExp(`blog/readers\\.md:.*${field}`, 's'),
  )
})

test.each(['No front matter', '---\ntitle: Readers', '---\ntitle: [\n---'])(
  'identifies the file when front matter is missing or malformed',
  async (source) => {
    await expect(compilePost(file, source)).rejects.toThrow(/blog\/readers\.md: .*YAML front matter/)
  },
)
