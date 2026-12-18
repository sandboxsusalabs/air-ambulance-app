import { Link, useParams } from 'react-router-dom'
import FeasibilityPanel from '../components/FeasibilityPanel'
import './operatorPortal.css'
import './feasibility.css'

export default function OperatorFeasibility() { const { bookingId } = useParams(); return <main className="operator-portal feasibility-page"><header><Link to="/operator">← Operator dashboard</Link><p>ACTIVE AIR DUTY</p><h1>Feasibility checklist</h1><p>Record operational checks for this mission.</p></header><FeasibilityPanel bookingId={bookingId} /></main> }
