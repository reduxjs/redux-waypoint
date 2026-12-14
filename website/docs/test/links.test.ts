import { createMarkdownProcessor } from '@astrojs/markdown-remark'
import { expect, test, vi } from 'vitest'

import { remarkLinks } from '../src/links'

const markdown = await createMarkdownProcessor({ remarkPlugins: [remarkLinks] })
const fileURL = new URL('../../../docs/guides/routing/index.md', import.meta.url)

test('resolves Markdown and reference links from nested source directories', async () => {
  const { code, metadata } = await markdown.render(
    `[Home](../../index.md#where-to-start)
[All guides](../index.md)
[Redux][redux]

[redux]: ../redux/index.md?from=routing#keep-a-preference-across-pages`,
    { fileURL },
  )

  expect(metadata.frontmatter.slug).toBe('/guides/routing/')
  expect(code).toContain('href="/docs/#where-to-start"')
  expect(code).toContain('href="/docs/guides/"')
  expect(code).toContain('href="/docs/guides/redux/?from=routing#keep-a-preference-across-pages"')
})

test('gives the validator the same slug as a non-index page', async () => {
  const { metadata } = await markdown.render('[Routing](./index.md)', {
    fileURL: new URL('dynamic-routes.md', fileURL),
  })

  expect(metadata.frontmatter.slug).toBe('/guides/routing/dynamic-routes/')
})

test('links to repository files and directories on GitHub, including literal route brackets', async () => {
  const { code } = await markdown.render(
    `[Contribute](../../../CONTRIBUTING.md#setup)
[Route](../../../examples/file-routing/routes/books/[bookId]/index.tsx#L2)
[Examples](../../../examples/)`,
    { fileURL },
  )

  const repository = 'https://github.com/timdorr/redux-waypoint'
  expect(code).toContain(`href="${repository}/blob/main/CONTRIBUTING.md#setup"`)
  expect(code).toContain(`href="${repository}/blob/main/examples/file-routing/routes/books/%5BbookId%5D/index.tsx#L2"`)
  expect(code).toContain(`href="${repository}/tree/main/examples"`)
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

![Compass](../../../website/docs/public/favicon.svg)
![Compass][icon]

[icon]: ../../../website/docs/public/favicon.svg`,
    { fileURL },
  )

  for (const link of links) expect(code).toContain(`href="${link}"`)
  expect(code).not.toContain('github.com')
  expect(metadata.localImagePaths).toEqual(['../../../website/docs/public/favicon.svg'])
})

test.each(['./missing.md', '../../../examples/missing.ts', './missing.png'])(
  'identifies the page and missing target for %s',
  async (link) => {
    // Astro logs and rethrows Markdown errors. Only intercept this expected diagnostic.
    const message = `docs/guides/routing/index.md: Invalid relative link ${link}`
    const report = console.error
    using error = vi.spyOn(console, 'error').mockImplementation((...args) => {
      if (!String(args[0]).includes(message)) report(...args)
    })

    const label = link.endsWith('.png') ? '![Missing]' : '[Missing]'
    await expect(markdown.render(`${label}(${link})`, { fileURL })).rejects.toThrow(message)
    expect(error).toHaveBeenCalledOnce()
  },
)
