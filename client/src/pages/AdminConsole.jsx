import { Link, useParams } from 'react-router-dom'
import { ClipboardList, Settings, Users, Building2, BarChart3, ShieldCheck, Database, Clock3, UserRoundCog, Share2, Globe, Bell } from 'lucide-react'
import './adminConsole.css'

const cards = [
  { title: 'Users', description: 'Manage accounts, roles, access and sessions.', to: '/admin/console/users', Icon: Users },
  { title: 'Partners', description: 'Invite and review operator and hospital partners.', to: '/admin/console/partners', Icon: Building2 },
  { title: 'Public listings', description: 'Manage partner visibility on public pages and preview each listing.', to: '/admin/console/public-listing', Icon: Globe },
  { title: 'Notifications', description: 'Review platform notifications and delivery counts.', to: '/admin/console/notifications', Icon: Bell },
  { title: 'Settings', description: 'Manage module settings, notification templates and master lists.', to: '/admin/console/settings', Icon: Settings },
  { title: 'Audit log', description: 'Search the read-only administration and operational audit trail.', to: '/admin/console/audit', Icon: ClipboardList },
  { title: 'Reports', description: 'Review operations, response and fare summaries; export CSV.', to: '/admin/console/reports', Icon: BarChart3 },
  { title: 'Consent review', description: 'Review emergency-authority consent records and verify the hash chain.', to: '/admin/console/consent', Icon: ShieldCheck },
  { title: 'Data inventory', description: 'Review sensitive data fields, purposes, access and retention.', to: '/admin/console/data-inventory', Icon: Database },
  { title: 'Retention and legal holds', description: 'Review dry runs, retention policies and active legal holds.', to: '/admin/console/retention', Icon: Clock3 },
  { title: 'Privacy requests', description: 'Review access, correction, erasure and grievance requests.', to: '/admin/console/privacy-requests', Icon: UserRoundCog },
  { title: 'Pickup changes', description: 'Review requested pickup location changes.', to: '/admin/console/pickup-changes', Icon: ClipboardList },
  { title: 'Aircraft positions', description: 'Review current position reports and aircraft history.', to: '/admin/console/aircraft-positions', Icon: Building2 },
  { title: 'Operator documents', description: 'Review operator compliance documents and expiry status.', to: '/admin/console/documents', Icon: ShieldCheck },
  { title: 'Operational feasibility', description: 'Review operator feasibility checklists and manage template versions.', to: '/admin/console/feasibility', Icon: ClipboardList },
  { title: 'Tracking links', description: 'Review access and revoke shared journey links.', to: '/admin/console/tracking-links', Icon: Share2 },
]
export function AdminConsoleHome() { return <main className="admin-console"><header><Link to="/admin">← Admin dashboard</Link><p>ADMINISTRATION</p><h1>Admin Console</h1><span>Manage users and partner onboarding.</span></header><section className="console-grid">{cards.map(({ title, description, to, Icon, soon }) => <Link className={`console-card ${soon ? 'soon' : ''}`} to={to} key={title}><Icon size={22}/><h2>{title}</h2><p>{description}</p>{soon && <small>Coming soon</small>}</Link>)}</section></main> }
export function AdminConsolePlaceholder() { const { section } = useParams(); const title = cards.find((c) => c.to.endsWith(`/${section}`))?.title || 'Console'; return <main className="admin-console"><Link to="/admin/console">← Admin Console</Link><h1>{title}</h1><p>This section is planned for the next release.</p></main> }
