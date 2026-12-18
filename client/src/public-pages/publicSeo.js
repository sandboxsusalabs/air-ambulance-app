import content from './publicContent'

export const publicPaths = ['/about', '/services', '/coverage', '/partners']
export const legalPaths = ['/privacy', '/terms', '/disclaimer']
export const seoByPath = Object.fromEntries(Object.entries(content.seo).map(([key, value]) => [`/${key}`, value]))

export function metadataFor(pathname, siteUrl) {
  const path = pathname.replace(/\/$/, '') || '/'
  const seo = seoByPath[path]
  const title = seo?.title || content.brandName
  const description = seo?.description || content.about.intro
  const canonical = `${siteUrl.replace(/\/$/, '')}${path}`
  const image = `${siteUrl.replace(/\/$/, '')}/public-share.svg`
  const breadcrumbs = path === '/' ? [] : [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl.replace(/\/$/, '')}/` }, { '@type': 'ListItem', position: 2, name: seo?.title.split('|')[0].trim() || path.slice(1), item: canonical }]
  const graph = [
    { '@type': 'Organization', '@id': `${siteUrl.replace(/\/$/, '')}/#organization`, name: content.brandName, url: `${siteUrl.replace(/\/$/, '')}/`, email: content.contact.email || undefined, telephone: content.contact.phone || undefined, address: content.contact.registeredAddress ? { '@type': 'PostalAddress', streetAddress: content.contact.registeredAddress, addressCountry: 'IN' } : undefined },
    { '@type': 'WebSite', '@id': `${siteUrl.replace(/\/$/, '')}/#website`, name: content.brandName, url: `${siteUrl.replace(/\/$/, '')}/` },
  ]
  if (breadcrumbs.length) graph.push({ '@type': 'BreadcrumbList', itemListElement: breadcrumbs })
  if (path === '/services') graph.push({ '@type': 'FAQPage', mainEntity: content.services.faqs.map((faq) => ({ '@type': 'Question', name: faq.question, acceptedAnswer: { '@type': 'Answer', text: faq.answer } })) })
  return { title, description, canonical, image, jsonLd: { '@context': 'https://schema.org', '@graph': graph } }
}
