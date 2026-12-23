// @ts-check
import node from '@astrojs/node'
import react from '@astrojs/react'
import starlight from '@astrojs/starlight'
import { defineConfig } from 'astro/config'

import cloudflare from '@astrojs/cloudflare'

// https://astro.build/config
export default defineConfig({
  adapter: cloudflare(),
  site: 'https://dispersa.dev',
  integrations: [
    starlight({
      title: 'Dispersa',
      logo: {
        light: './src/assets/dispersa-lockup.svg',
        dark: './src/assets/dispersa-lockup-on-dark.svg',
        replacesTitle: true,
      },
      favicon: '/favicon.svg',
      head: [
        { tag: 'link', attrs: { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' } },
        { tag: 'link', attrs: { rel: 'icon', href: '/favicon.ico', sizes: 'any' } },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' } },
        { tag: 'link', attrs: { rel: 'manifest', href: '/site.webmanifest' } },
        { tag: 'meta', attrs: { property: 'og:type', content: 'website' } },
        { tag: 'meta', attrs: { property: 'og:site_name', content: 'Dispersa' } },
        { tag: 'meta', attrs: { property: 'og:locale', content: 'en_US' } },
        {
          tag: 'meta',
          attrs: { property: 'og:image', content: 'https://dispersa.dev/og-image.png' },
        },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        {
          tag: 'meta',
          attrs: {
            property: 'og:image:alt',
            content: 'Dispersa: design tokens, dispersed to every platform',
          },
        },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        {
          tag: 'meta',
          attrs: { name: 'twitter:image', content: 'https://dispersa.dev/og-image.png' },
        },
        {
          tag: 'meta',
          attrs: {
            name: 'twitter:image:alt',
            content: 'Dispersa: design tokens, dispersed to every platform',
          },
        },
        {
          tag: 'meta',
          attrs: {
            name: 'theme-color',
            content: '#16161D',
            media: '(prefers-color-scheme: dark)',
          },
        },
        {
          tag: 'meta',
          attrs: {
            name: 'theme-color',
            content: '#ffffff',
            media: '(prefers-color-scheme: light)',
          },
        },
      ],
      customCss: [
        '@fontsource-variable/inter',
        '@fontsource/jetbrains-mono/400.css',
        '@fontsource/jetbrains-mono/500.css',
        '@fontsource/jetbrains-mono/600.css',
        './src/styles/custom.css',
      ],
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/dispersa-core/dispersa',
        },
      ],
      sidebar: [
        { label: 'Introduction', link: '/' },
        { label: 'Understanding Tokens', autogenerate: { directory: 'tokens' } },
        { label: 'Getting Started', autogenerate: { directory: 'getting-started' } },
        { label: 'Core Concepts', autogenerate: { directory: 'concepts' } },
        { label: 'Output Formats', autogenerate: { directory: 'outputs' } },
        { label: 'Extending Dispersa', autogenerate: { directory: 'extending' } },
        { label: 'Guides', autogenerate: { directory: 'guides' } },
        { label: 'API Reference', autogenerate: { directory: 'reference' } },
      ],
      editLink: {
        baseUrl: 'https://github.com/dispersa-core/dispersa/edit/main/apps/docs/',
      },
    }),
    react(),
  ],
})
