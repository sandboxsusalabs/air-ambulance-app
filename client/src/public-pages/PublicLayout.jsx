import { useState } from 'react'
import { Link } from 'react-router-dom'
import content from './publicContent'
import { PublicSeo } from './PublicSeo.jsx'
import './public-pages.css'

export default function PublicLayout({ path, children }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const contact = content.contact
  return <div className="public-site-root">
    <PublicSeo path={path}/>
    <a className="public-skip-link" href="#public-main">{content.shared.skip}</a>
    <header className="public-header">
      <div className="public-header-inner"><Link className="public-brand" to="/" aria-label={`${content.brandName} home`}>{content.brandName}</Link>
        <button className="public-menu-button" type="button" aria-expanded={menuOpen} aria-controls="public-navigation" aria-label={menuOpen ? content.shared.closeMenu : content.shared.menu} onClick={() => setMenuOpen(!menuOpen)}><span/><span/><span/></button>
        <nav id="public-navigation" className={`public-nav ${menuOpen ? 'is-open' : ''}`} aria-label={content.shared.mainNavigation}>{content.navigation.map((item) => <Link key={item.href} to={item.href} onClick={() => setMenuOpen(false)}>{item.label}</Link>)}<Link className="public-request-button" to="/">{content.shared.request}</Link></nav>
      </div>
    </header>
    {children}
    <footer className="public-footer"><div className="public-footer-inner"><section aria-label={content.shared.legalInformation}><nav className="public-footer-links" aria-label={content.shared.legalLinks}><Link to="/privacy">{content.footer.privacy}</Link><Link to="/terms">{content.footer.terms}</Link><Link to="/disclaimer">{content.footer.disclaimer}</Link></nav>{(contact.email || contact.phone || contact.registeredAddress || contact.registrationNumber) && <div className="public-contact"><h2>{content.shared.contactTitle}</h2>{contact.email && <p>{content.shared.email}: <a href={`mailto:${contact.email}`}>{contact.email}</a></p>}{contact.phone && <p>{content.shared.phone}: <a href={`tel:${contact.phone}`}>{contact.phone}</a></p>}{contact.registeredAddress && <p>{content.shared.registeredAddress}: {contact.registeredAddress}</p>}{contact.registrationNumber && <p>{content.shared.registrationNumber}: {contact.registrationNumber}</p>}</div>}</section><p className="public-emergency-notice">{content.footer.emergency}</p></div></footer>
  </div>
}
