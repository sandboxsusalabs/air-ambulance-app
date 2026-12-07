import { useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import api from './services/api'
import EmergencyPage from './pages/EmergencyPage'
import ConditionStep from './pages/ConditionStep'
import HospitalsStepShell from './pages/HospitalsStepShell'
import FlowStepIndicator from './components/FlowStepIndicator'
import DriverDashboard from './pages/DriverDashboard'
import OperatorDashboard from './pages/OperatorDashboard'
import LiveTrackingPage from './pages/LiveTrackingPage'
import MyBookingsPage from './pages/MyBookingsPage'
import { useFlowStore } from './state/flowStore'
import { useAuthStore } from './state/authStore'
import ErrorBoundary from './components/ErrorBoundary'
import './pages/ConditionStep.css'
import './auth.css'

const routeFor = (role) => ({ rider: '/', driver: '/driver', operator: '/operator', admin: '/admin' })[role] || '/'
function returnRouteFor(role, returnTo) {
  if (role === 'rider' && typeof returnTo === 'string' && returnTo.startsWith('/') && !returnTo.startsWith('//')) return returnTo
  if (role === 'driver' && returnTo === '/driver') return returnTo
  if (role === 'operator' && returnTo === '/operator') return returnTo
  if (role === 'admin' && returnTo === '/admin') return returnTo
  return routeFor(role)
}
function Flow() {
  const step = useFlowStore((state) => state.step)
  const goBack = useFlowStore((state) => state.goBack)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined
    StatusBar.setStyle({ style: Style.Dark }).catch(() => {})
    StatusBar.setBackgroundColor({ color: '#f8fbfd' }).catch(() => {})
    StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {})
    let listener
    CapacitorApp.addListener('backButton', () => {
      const state = useFlowStore.getState()
      if (state.nativeBackHandler?.()) return
      if (state.step === 'condition') CapacitorApp.exitApp()
      else state.goBack()
    }).then((handle) => { listener = handle })
    return () => { listener?.remove() }
  }, [])
  if (step === 'condition') return <ConditionStep />
  if (step === 'hospitals') return <HospitalsStepShell />
  return <div className="flow-journey-shell"><EmergencyPage /><div className="flow-journey-controls"><FlowStepIndicator active="journey" onBack={goBack} /></div></div>
}

function Welcome() {
  const navigate = useNavigate()
  return <main className="auth-shell"><section className="auth-card"><div className="auth-brand">AIRCARE <span>DISPATCH</span></div><p className="auth-kicker">MEDICAL TRANSPORT, COORDINATED</p><h1>Continue as</h1><p className="auth-copy">Choose how you’ll use AirCare. Riders can explore the service before signing in.</p>
    <div className="role-options"><button onClick={() => navigate('/login', { state: { role: 'rider' } })}><b>Rider</b><small>Plan and request a medical journey</small></button><button onClick={() => navigate('/login', { state: { role: 'driver' } })}><b>Driver</b><small>Manage ground ambulance duties</small></button><button onClick={() => navigate('/login', { state: { role: 'operator' } })}><b>Air Operator</b><small>Coordinate aircraft and flight crews</small></button></div>
    <button className="guest-button" onClick={() => navigate('/browse')}>Browse as a rider</button>
    <p className="auth-admin-link">Administrator? <Link to="/login" state={{ role: 'admin' }}>Sign in here</Link></p>
  </section></main>
}

function Login() {
  const navigate = useNavigate()
  const location = useLocation()
  const [role, setRole] = useState(location.state?.role || 'rider')
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [otp, setOtp] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event) => {
    event.preventDefault(); setError(''); setBusy(true)
    try {
      if (!otpSent) { await api.post('/auth/request-otp', { phone, role }); setOtpSent(true) }
      else {
        const { data } = await api.post('/auth/verify-otp', { phone, otp, name, role })
        useAuthStore.getState().setAuth(data.token, data.user)
        navigate(returnRouteFor(data.user.role, location.state?.returnTo), { replace: true })
      }
    } catch (requestError) { setError(requestError.userMessage || requestError.response?.data?.message || 'Could not sign in. Please try again.') }
    finally { setBusy(false) }
  }
  return <main className="auth-shell"><section className="auth-card login-card"><Link className="auth-back" to="/">← Choose a role</Link><div className="auth-brand">AIRCARE <span>DISPATCH</span></div><p className="auth-kicker">SECURE DEMO SIGN IN</p><h1>{otpSent ? 'Enter your code' : 'Sign in with phone'}</h1><p className="auth-copy">We’ll send a one-time code to verify your account. Demo code: <b>123456</b>.</p>
    <form className="auth-form" onSubmit={submit}><label>Continue as<select value={role} onChange={(event) => setRole(event.target.value)} disabled={otpSent}><option value="rider">Rider</option><option value="driver">Driver</option><option value="operator">Air Operator</option><option value="admin">Administrator</option></select></label>
    <label>Phone number<input autoComplete="tel" inputMode="tel" required value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="e.g. 9000000001" disabled={otpSent} /></label>
    {otpSent && <><label>Your name (optional)<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Name" /></label><label>One-time code<input autoComplete="one-time-code" inputMode="numeric" required maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value)} placeholder="123456" /></label></>}
    {error && <p className="auth-error" role="alert">{error}</p>}<button className="auth-submit" disabled={busy}>{busy ? 'Please wait…' : otpSent ? 'Verify and continue' : 'Send one-time code'}</button></form></section></main>
}

function Placeholder({ role }) { return <main className="auth-shell"><section className="auth-card"><div className="auth-brand">AIRCARE <span>DISPATCH</span></div><p className="auth-kicker">{role.toUpperCase()} WORKSPACE</p><h1>Dispatch workspace</h1><p className="auth-copy">Your {role} tools will appear here.</p></section></main> }
function ProtectedRole({ role, children }) {
  const location = useLocation()
  const token = useAuthStore((state) => state.token)
  const userRole = useAuthStore((state) => state.user?.role)
  if (!token) return <Navigate to="/login" replace state={{ role, returnTo: location.pathname }} />
  if (userRole !== role) return <Navigate to={routeFor(userRole)} replace />
  return children
}

function AuthRedirectHandler() {
  const navigate = useNavigate()
  const location = useLocation()
  useEffect(() => {
    const handleExpired = () => {
      if (location.pathname === '/login') return
      const role = location.pathname.startsWith('/driver') ? 'driver' : location.pathname.startsWith('/operator') ? 'operator' : location.pathname.startsWith('/admin') ? 'admin' : 'rider'
      navigate('/login', { replace: true, state: { role, returnTo: location.pathname } })
    }
    window.addEventListener('dispatch:auth-expired', handleExpired)
    return () => window.removeEventListener('dispatch:auth-expired', handleExpired)
  }, [location.pathname, navigate])
  return null
}

export default function App() {
  const token = useAuthStore((state) => state.token)
  const role = useAuthStore((state) => state.user?.role)
  return <><AuthRedirectHandler /><Routes><Route path="/" element={token ? role && role !== 'rider' ? <Navigate to={routeFor(role)} replace /> : <Flow /> : <Welcome />} /><Route path="/browse" element={<Flow />} /><Route path="/login" element={<Login />} /><Route path="/my-bookings" element={<ProtectedRole role="rider"><MyBookingsPage /></ProtectedRole>} /><Route path="/track/:bookingId" element={<ProtectedRole role="rider"><ErrorBoundary><LiveTrackingPage /></ErrorBoundary></ProtectedRole>} /><Route path="/driver" element={<ProtectedRole role="driver"><ErrorBoundary><DriverDashboard /></ErrorBoundary></ProtectedRole>} /><Route path="/operator" element={<ProtectedRole role="operator"><ErrorBoundary><OperatorDashboard /></ErrorBoundary></ProtectedRole>} /><Route path="/admin" element={<ProtectedRole role="admin"><Placeholder role="admin" /></ProtectedRole>} /><Route path="*" element={<Navigate to="/" replace />} /></Routes></>
}
