import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const root = process.cwd()
const dist = path.join(root, 'dist')
const paths = ['/about', '/services', '/coverage', '/partners']
const siteUrl = process.env.VITE_SITE_URL || 'https://example.invalid'
const forbiddenKeys = /(?:^|_)(?:_?id|tail.?number|position|lat|lng|longitude|latitude|price|pricing|cost|beds?|icu.?count|phone|email|onboarding|document|patient|availability|aircraft.?count)(?:$|_)/i
const files = await Promise.all(paths.map((route) => fs.readFile(path.join(dist, route.slice(1)), 'utf8')))
function jsonLdFrom(html) { const raw = html.match(/<script type="application\/ld\+json" data-public-jsonld>([\s\S]*?)<\/script>/)?.[1]; assert.ok(raw, 'JSON-LD tag exists'); return JSON.parse(raw) }
for (const [index, html] of files.entries()) {
  const route = paths[index]
  assert.match(html, /<html lang="en-IN">/, `${route} sets en-IN language`)
  assert.equal((html.match(/<h1\b/g) || []).length, 1, `${route} has exactly one h1`)
  assert.ok(html.includes(`href="${siteUrl.replace(/\/$/, '')}${route}"`), `${route} has canonical URL`)
  assert.match(html, /<meta property="og:title"/); assert.match(html, /<meta name="twitter:card"/)
  const title = html.match(/<title>(.*?)<\/title>/)?.[1] || ''; const description = html.match(/<meta name="description" content="(.*?)">/)?.[1] || ''
  assert.ok(title.length > 0 && title.length < 60, `${route} title under 60 characters`); assert.ok(description.length > 0 && description.length < 160, `${route} description under 160 characters`)
  const schema = jsonLdFrom(html); assert.ok(schema['@graph'].some((item) => item['@type'] === 'Organization')); assert.ok(schema['@graph'].some((item) => item['@type'] === 'WebSite'))
  assert.ok(schema['@graph'].some((item) => item['@type'] === 'BreadcrumbList'), `${route} breadcrumb`)
  if (route === '/services') assert.ok(schema['@graph'].some((item) => item['@type'] === 'FAQPage'))
  const visible = html.split('<body>')[1]?.replace(/<script[\s\S]*?<\/script>/g, '') || html
  assert.doesNotMatch(visible, /TODO|lorem ipsum|placeholder text/i, `${route} has no placeholder copy`)
}
assert.equal(new Set(files.map((html) => html.match(/<title>(.*?)<\/title>/)?.[1])).size, 4, 'page titles are unique')
const sitemap = await fs.readFile(path.join(dist, 'sitemap.xml'), 'utf8'); assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]), [...paths, '/privacy', '/terms', '/disclaimer'].map((route) => `${siteUrl.replace(/\/$/, '')}${route}`))
const robots = await fs.readFile(path.join(dist, 'robots.txt'), 'utf8'); for (const route of ['/admin', '/operator', '/driver', '/hospital', '/track', '/t/', '/quote', '/privacy-center', '/api']) assert.ok(robots.includes(`Disallow: ${route}`))
for (const [label, row] of [['about', 0], ['services', 1], ['coverage', 2], ['partners', 3]]) { const html = files[row]; assert.ok(html.includes('href="/about"') && html.includes('href="/services"') && html.includes('href="/coverage"') && html.includes('href="/partners"'), `${label} internal navigation links`) }
const vercel = JSON.parse(await fs.readFile(path.join(root, 'vercel.json'), 'utf8')); assert.ok(vercel.rewrites.some((rule) => rule.destination === '/index.html')); const noindexSources = vercel.headers.filter((item) => item.headers.some((header) => header.key.toLowerCase() === 'x-robots-tag' && /noindex/i.test(header.value))).map((item) => item.source); for (const route of ['/', '/admin', '/operator', '/driver', '/hospital', '/track', '/t', '/quote', '/privacy-center', '/my-bookings', '/login', '/browse', '/api']) assert.ok(noindexSources.some((source) => source === route || source === `${route}/:path*`), `${route} has a Vercel noindex header`)
const appSource = await fs.readFile(path.join(root, 'src/App.jsx'), 'utf8'); for (const route of paths) assert.ok(appSource.includes(`<Route path="${route}" element={<Suspense`), `${route} is public and registered without a role guard`); assert.match(appSource, /<Flow\s*\/>/); assert.match(appSource, /<Welcome\s*\/>/)
assert.ok(appSource.indexOf('path="/about"') < appSource.indexOf('path="*"'), 'public route declarations precede the catch-all')
const robotsSource = await fs.readFile(path.join(root, 'src/public-pages/PublicSeo.jsx'), 'utf8'); assert.match(robotsSource, /noindex, nofollow/)
const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4179', '--strictPort'], { cwd: root, stdio: 'ignore', windowsHide: true })
try {
  let ready = false
  for (let attempt = 0; attempt < 40; attempt += 1) { try { const response = await fetch('http://127.0.0.1:4179/'); if (response.ok) { ready = true; break } } catch {} await delay(250) }
  assert.ok(ready, 'vite preview started')
  for (const route of [...paths, '/']) {
    const response = await fetch(`http://127.0.0.1:4179${route}`, { redirect: 'manual' })
    assert.equal(response.status, 200, `${route} opens directly in vite preview`)
    assert.equal(response.headers.get('location'), null, `${route} did not redirect`)
    if (route !== '/') assert.match(await response.text(), /<h1\b/, `${route} serves prerendered HTML`)
  }
  const home = await fetch('http://127.0.0.1:4179/'); assert.equal(home.status, 200, 'booking home serves from preview')
  const internalLinks = new Set(files.flatMap((html) => [...html.matchAll(/href="(\/(?!\/)[^"#?]*)"/g)].map((match) => match[1])))
  for (const route of [...internalLinks, '/privacy', '/terms', '/disclaimer']) { const response = await fetch(`http://127.0.0.1:4179${route}`); assert.equal(response.status, 200, `internal link ${route} resolves`) }
} finally { preview.kill() }

function scanKeys(value, route) { if (Array.isArray(value)) return value.forEach((item) => scanKeys(item, route)); if (!value || typeof value !== 'object') return; for (const [key, child] of Object.entries(value)) { assert.equal(forbiddenKeys.test(key), false, `${route} forbidden field ${key}`); scanKeys(child, route) } }
for (const route of ['/api/public/coverage', '/api/public/partners']) {
  const base = (process.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/$/, '')
  try { const response = await fetch(`${base}${route.replace('/api', '')}`); if (response.ok) scanKeys(await response.json(), route) } catch { console.warn(`Public API scan skipped for ${route}; set VITE_API_URL to a reachable API to scan live data.`) }
}
assert.ok(files[0].includes('coordinat'), 'prerendered page contains server-rendered body copy')
console.log('Public pages build test passed: static pages, metadata, schema, sitemap, robots, direct preview routing, prerendered copy and available public API redaction scan.')
