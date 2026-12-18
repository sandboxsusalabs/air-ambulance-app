import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { metadataFor } from './publicSeo'
import content from './publicContent'

const siteUrl = import.meta.env.VITE_SITE_URL || 'https://example.invalid'
export function PublicSeo({ path }) {
  useEffect(() => {
    const metadata = metadataFor(path, siteUrl)
    document.title = metadata.title
    const upsert = (selector, attributes, value) => {
      let node = document.head.querySelector(selector)
      if (!node) { node = document.createElement('meta'); document.head.append(node) }
      Object.entries(attributes).forEach(([key, item]) => node.setAttribute(key, item))
      node.setAttribute('content', value)
    }
    upsert('meta[name="description"]', { name: 'description' }, metadata.description)
    upsert('meta[name="theme-color"]', { name: 'theme-color' }, '#f4f8fb')
    upsert('meta[property="og:title"]', { property: 'og:title' }, metadata.title)
    upsert('meta[property="og:description"]', { property: 'og:description' }, metadata.description)
    upsert('meta[property="og:type"]', { property: 'og:type' }, 'website')
    upsert('meta[property="og:url"]', { property: 'og:url' }, metadata.canonical)
    upsert('meta[property="og:image"]', { property: 'og:image' }, metadata.image)
    upsert('meta[property="og:image:alt"]', { property: 'og:image:alt' }, content.brandName)
    upsert('meta[name="twitter:card"]', { name: 'twitter:card' }, 'summary_large_image')
    upsert('meta[name="twitter:title"]', { name: 'twitter:title' }, metadata.title)
    upsert('meta[name="twitter:description"]', { name: 'twitter:description' }, metadata.description)
    upsert('meta[name="twitter:image"]', { name: 'twitter:image' }, metadata.image)
    let canonical = document.head.querySelector('link[rel="canonical"]')
    if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.append(canonical) }
    canonical.href = metadata.canonical
    let json = document.head.querySelector('script[data-public-jsonld]')
    if (!json) { json = document.createElement('script'); json.type = 'application/ld+json'; json.dataset.publicJsonld = 'true'; document.head.append(json) }
    json.textContent = JSON.stringify(metadata.jsonLd)
  }, [path])
  return null
}

export function RouteRobots() {
  const { pathname } = useLocation()
  useEffect(() => {
    const publicPaths = ['/about', '/services', '/coverage', '/partners', '/privacy', '/terms', '/disclaimer']
    const indexable = publicPaths.includes(pathname.replace(/\/$/, '') || '/')
    let tag = document.head.querySelector('meta[name="robots"]')
    if (indexable) { tag?.remove(); return }
    if (!tag) { tag = document.createElement('meta'); tag.name = 'robots'; document.head.append(tag) }
    tag.content = 'noindex, nofollow'
  }, [pathname])
  return null
}
