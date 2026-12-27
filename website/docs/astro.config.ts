import { unified } from '@astrojs/markdown-remark'
import starlight from '@astrojs/starlight'
import { defineConfig } from 'astro/config'
import starlightLinksValidator from 'starlight-links-validator'

import { site, siteName } from '../shared/metadata'
import { sidebar } from './sidebar'
import { remarkLinks, repository } from './src/links'
import { base, introduction } from './src/version'

export default defineConfig({
  site,
  base,
  // Temporary release projects contain their own Astro config. Don't restart docs:dev for those.
  vite: { server: { watch: { ignored: ['**/.artifacts/**'] } } },
  trailingSlash: 'always',
  redirects: {
    '/': base + introduction,
    '/getting-started': base + introduction,
  },
  markdown: { processor: unified({ remarkPlugins: [remarkLinks] }) },
  integrations: [
    starlight({
      title: siteName,
      head: [
        { tag: 'meta', attrs: { property: 'og:locale', content: 'en_US' } },
        { tag: 'link', attrs: { rel: 'sitemap', href: '/docs/sitemap-index.xml' } },
      ],
      logo: { src: './public/favicon.svg', alt: '🧭' },
      components: { SiteTitle: './src/SiteTitle.astro' },
      routeMiddleware: './src/route-middleware.ts',
      social: [{ icon: 'github', label: 'GitHub', href: repository }],
      markdown: { processedDirs: ['../../docs'] },
      customCss: ['./src/theme.css'],
      plugins: [starlightLinksValidator()],
      sidebar,
    }),
  ],
})
