import fs from 'node:fs/promises'
import path from 'node:path'
import { createServer, loadEnv } from 'vite'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'

const root = process.cwd()
const env = loadEnv('production', root, '')
const siteUrl = (process.env.VITE_SITE_URL || env.VITE_SITE_URL || '').trim()
if (!siteUrl) console.warn('VITE_SITE_URL is missing; prerendered canonicals use the reserved https://example.invalid host until deployment configuration is set.')
const canonicalBase = siteUrl || 'https://example.invalid'
const routes = [
  { path: '/about', module: '/src/public-pages/AboutPage.jsx' },
  { path: '/services', module: '/src/public-pages/ServicesPage.jsx' },
  { path: '/coverage', module: '/src/public-pages/CoveragePage.jsx' },
  { path: '/partners', module: '/src/public-pages/PartnersPage.jsx' },
]
const server = await createServer({ configFile: path.join(root, 'vite.config.js'), mode: 'production', appType: 'custom', server: { middlewareMode: true } })
const escapeHtml = (value) => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
try {
  const { metadataFor } = await server.ssrLoadModule('/src/public-pages/publicSeo.js')
  const template = await fs.readFile(path.join(root, 'dist/index.html'), 'utf8')
  for (const route of routes) {
    const { default: Page } = await server.ssrLoadModule(route.module)
    const app = React.createElement(MemoryRouter, { initialEntries: [route.path] }, React.createElement(Page))
    const html = renderToString(app)
    const metadata = metadataFor(route.path, canonicalBase)
    const title = `<title>${escapeHtml(metadata.title)}</title>`
    const tags = [
      `<meta name="description" content="${escapeHtml(metadata.description)}">`, '<meta name="robots" content="index,follow">',
      `<link rel="canonical" href="${escapeHtml(metadata.canonical)}">`, '<meta name="theme-color" content="#f4f8fb">',
      `<meta property="og:title" content="${escapeHtml(metadata.title)}">`, `<meta property="og:description" content="${escapeHtml(metadata.description)}">`,
      '<meta property="og:type" content="website">', `<meta property="og:url" content="${escapeHtml(metadata.canonical)}">`, `<meta property="og:image" content="${escapeHtml(metadata.image)}">`,
      `<meta property="og:image:alt" content="AirCare Dispatch">`,
      '<meta name="twitter:card" content="summary_large_image">', `<meta name="twitter:title" content="${escapeHtml(metadata.title)}">`,
      `<meta name="twitter:description" content="${escapeHtml(metadata.description)}">`, `<meta name="twitter:image" content="${escapeHtml(metadata.image)}">`,
      `<script type="application/ld+json" data-public-jsonld>${JSON.stringify(metadata.jsonLd).replaceAll('<', '\\u003c')}</script>`,
    ].join('\n    ')
    const output = template.replace('<html lang="en">', '<html lang="en-IN">')
      .replace(/<title>[\s\S]*?<\/title>/, title)
      .replace(/\s*<meta name="description"[^>]*>/, '')
      .replace(/\s*<meta name="theme-color"[^>]*>/, '')
      .replace('</head>', `    ${tags}\n  </head>`)
      .replace('<div id="root"></div>', `<div id="root">${html}</div>`)
    await fs.writeFile(path.join(root, 'dist', route.path.slice(1)), output)
    console.log(`Prerendered ${route.path}`)
  }
  const pages = [...routes.map(({ path: route }) => route), '/privacy', '/terms', '/disclaimer']
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((route) => `  <url><loc>${escapeHtml(`${canonicalBase}${route}`)}</loc></url>`).join('\n')}\n</urlset>\n`
  const robots = `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /operator\nDisallow: /driver\nDisallow: /hospital\nDisallow: /track\nDisallow: /t/\nDisallow: /quote\nDisallow: /privacy-center\nDisallow: /api\nSitemap: ${canonicalBase}/sitemap.xml\n`
  await fs.writeFile(path.join(root, 'dist/sitemap.xml'), sitemap)
  await fs.writeFile(path.join(root, 'dist/robots.txt'), robots)
} finally {
  await server.close()
}
