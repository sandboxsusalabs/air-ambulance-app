import { Link } from 'react-router-dom'
import PublicLayout from './PublicLayout'
import content from './publicContent'

export default function AboutPage() {
  const page = content.about
  return <PublicLayout path="/about"><main id="public-main" className="public-main"><section className="public-hero"><p className="public-eyebrow">{page.eyebrow}</p><h1>{page.title}</h1><p className="public-lead">{page.intro}</p></section><div className="public-content-grid">{page.sections.map((section, index) => <section className="public-info-card" key={section.title}><span className="public-card-number">0{index + 1}</span><h2>{section.title}</h2><p>{section.body}</p>{section.link && <Link className="public-inline-link" to={section.link}>{section.linkLabel} →</Link>}</section>)}</div><section className="public-cta"><div><h2>{content.shared.aboutCta}</h2><p>{content.shared.aboutCtaBody}</p></div><Link className="public-request-button" to="/">{content.shared.request}</Link></section></main></PublicLayout>
}
