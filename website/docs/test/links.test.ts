import { createMarkdownProcessor } from '@astrojs/markdown-remark'
import { expect, test, vi } from 'vitest'

import { remarkLinks } from '../src/links'

const markdown = await createMarkdownProcessor({ remarkPlugins: [remarkLinks] })
const fileURL = new URL('../../../docs/guides/routing.md', import.meta.url)

test('resolves Markdown and reference links to a top-level page, section index and sibling guide', async () => {
  const { code, metadata } = await markdown.render(
    `[Contributing](../contributing.md#set-up-the-repository)
[All guides](./index.md)
[Redux][redux]

[redux]: ./redux.md?from=routing#keep-a-preference-across-pages`,
    { fileURL },
  )

  expect(metadata.frontmatter.slug).toBe('/guides/routing/')
  expect(code).toContain('href="/docs/contributing/#set-up-the-repository"')
  expect(code).toContain('href="/docs/guides/"')
  expect(code).toContain('href="/docs/guides/redux/?from=routing#keep-a-preference-across-pages"')
})

test('links from a section index to a guide at its directory URL', async () => {
  const { code, metadata } = await markdown.render('[Routing](./routing.md#file-based-routing)', {
    fileURL: new URL('index.md', fileURL),
  })

  expect(metadata.frontmatter.slug).toBe('/guides/')
  expect(code).toContain('href="/docs/guides/routing/#file-based-routing"')
})

test('links to the docs README and inventory on GitHub from the contribution guide', async () => {
  const { code } = await markdown.render('[Docs](./README.md#where-to-start) [Plans](./inventory.md)', {
    fileURL: new URL('../contributing.md', fileURL),
  })

  const docs = 'https://github.com/timdorr/redux-waypoint/blob/main/docs'
  expect(code).toContain(`href="${docs}/README.md#where-to-start"`)
  expect(code).toContain(`href="${docs}/inventory.md"`)
})

test('links to repository files and directories on GitHub, including literal route brackets', async () => {
  const { code } = await markdown.render(
    `[Contribute](../../CONTRIBUTING.md#setup)
[Route](../../examples/file-routing/routes/books/[bookId]/index.tsx#L2)
[Examples](../../examples/)`,
    { fileURL },
  )

  const repository = 'https://github.com/timdorr/redux-waypoint'
  expect(code).toContain(`href="${repository}/blob/main/CONTRIBUTING.md#setup"`)
  expect(code).toContain(`href="${repository}/blob/main/examples/file-routing/routes/books/%5BbookId%5D/index.tsx#L2"`)
  expect(code).toContain(`href="${repository}/tree/main/examples"`)
})

test('offers the starter ZIP on the site and keeps ordinary example links on GitHub', async () => {
  const readme = '../../examples/storefront/README.md'
  const { code } = await markdown.render(
    `[Download starter project](${readme}#download-starter-project) [Source](${readme})`,
    {
      fileURL: new URL('../tutorial/getting-started.md', fileURL),
    },
  )

  expect(code).toContain('href="/docs/downloads/waypoint-outfitters.zip"')
  expect(code).toContain('href="https://github.com/timdorr/redux-waypoint/blob/main/examples/storefront/README.md"')
})

test('leaves images, web URLs, email, and local fragments alone', async () => {
  const links = [
    'https://example.org/file.md',
    '//example.org/file.md',
    'mailto:team@example.org',
    '/docs/',
    '#example',
  ]
  const { code, metadata } = await markdown.render(
    `${links.map((url) => `[Link](${url})`).join(' ')}

![Compass](../../website/docs/public/favicon.svg)
![Compass][icon]

[icon]: ../../website/docs/public/favicon.svg`,
    { fileURL },
  )

  for (const link of links) expect(code).toContain(`href="${link}"`)
  expect(code).not.toContain('github.com')
  expect(metadata.localImagePaths).toEqual(['../../website/docs/public/favicon.svg'])
})

test.each(['./missing.md', '../../examples/missing.ts', './missing.png'])(
  'identifies the page and missing target for %s',
  async (link) => {
    // Astro logs and rethrows Markdown errors. Only intercept this expected diagnostic.
    const message = `docs/guides/routing.md: Invalid relative link ${link}`
    const report = console.error
    using error = vi.spyOn(console, 'error').mockImplementation((...args) => {
      if (!String(args[0]).includes(message)) report(...args)
    })

    const label = link.endsWith('.png') ? '![Missing]' : '[Missing]'
    await expect(markdown.render(`${label}(${link})`, { fileURL })).rejects.toThrow(message)
    expect(error).toHaveBeenCalledOnce()
  },
)
