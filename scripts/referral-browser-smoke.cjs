const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') })
const mongoose = require('../server/node_modules/mongoose')
const Booking = require('../server/models/Booking')
const Duty = require('../server/models/Duty')
const Referral = require('../server/models/Referral')
const ReferralAudit = require('../server/models/ReferralAudit')
const ReferralAlert = require('../server/models/ReferralAlert')

const api = process.env.TEST_API || 'http://localhost:5000/api'
const web = process.env.TEST_WEB || 'http://localhost:5173'
const chromePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const profiles = []
const windows = []
let bookingId = null

async function login(phone, role) {
  const response = await fetch(`${api}/auth/verify-otp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, role, otp: '123456' }) })
  const data = await response.json()
  if (!response.ok) throw new Error(data.message || `Could not authenticate ${role}`)
  return data
}
async function openWindow(port) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aircare-referral-'))
  profiles.push(profile)
  const child = spawn(chromePath, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-allow-origins=*', 'about:blank'], { stdio: 'ignore', windowsHide: true })
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      const socket = new WebSocket(targets[0].webSocketDebuggerUrl)
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
      let serial = 0
      const pending = new Map()
      socket.onmessage = (event) => { const message = JSON.parse(event.data); if (pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id) } }
      const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++serial; pending.set(id, resolve); socket.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)) } }, 12000) })
      await send('Page.enable'); await send('Runtime.enable')
      const result = { child, socket, send, profile }
      windows.push(result)
      return result
    } catch { await pause(250) }
  }
  child.kill()
  throw new Error(`Chrome did not open on remote debugging port ${port}`)
}
async function text(window) {
  return (await window.send('Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true })).result.result.value || ''
}
async function waitFor(window, target, timeout = 15000) {
  const until = Date.now() + timeout
  while (Date.now() < until) { const body = await text(window); if (body.includes(target)) return body; await pause(250) }
  throw new Error(`Timed out waiting for "${target}": ${(await text(window)).slice(0, 500)}`)
}
async function authPage(window, auth, route) {
  await window.send('Page.navigate', { url: web }); await pause(700)
  await window.send('Runtime.evaluate', { expression: `localStorage.setItem('dispatch_token',${JSON.stringify(auth.token)});localStorage.setItem('dispatch_user',${JSON.stringify(JSON.stringify(auth.user))})` })
  await window.send('Page.navigate', { url: `${web}${route}` })
}
async function apiRequest(url, token, method = 'GET', body) {
  const response = await fetch(`${api}${url}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const data = await response.json()
  if (!response.ok) throw new Error(`${method} ${url}: ${data.message || response.status}`)
  return data
}

async function run() {
  if (!fs.existsSync(chromePath)) throw new Error(`Chrome not found at ${chromePath}`)
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env')
  await mongoose.connect(process.env.MONGO_URI)
  let riderWindow; let hospitalWindow; let adminWindow
  try {
  const [rider, hospital, admin] = await Promise.all([login('9000000001', 'rider'), login('9000000005', 'hospital'), login('9000000004', 'admin')])
  const hospitals = (await apiRequest('/hospitals')).hospitals || []
  const destination = hospitals.find((item) => item.name === 'Apollo Hospitals, Greams Road' && item.city === 'Chennai')
  if (!destination) throw new Error('Demo Apollo Hospitals, Greams Road is missing; run the main seed first.')
  [riderWindow, hospitalWindow, adminWindow] = await Promise.all([openWindow(9351), openWindow(9352), openWindow(9353)])
    await Promise.all([authPage(riderWindow, rider, '/'), authPage(hospitalWindow, hospital, '/hospital'), authPage(adminWindow, admin, '/admin/referrals')])
    await waitFor(hospitalWindow, 'Good to see you')
    await waitFor(adminWindow, 'Hospital referrals')
    await hospitalWindow.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 30, y: 30, button: 'left', clickCount: 1 })
    await hospitalWindow.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 30, y: 30, button: 'left', clickCount: 1 })
    const created = await apiRequest('/bookings', rider.token, 'POST', {
      patient: { name: 'Browser Smoke Patient', age: 45, gender: 'female', phone: '9887766554', condition: 'Browser Smoke Patient requires cardiac care.', lat: 13.04, lng: 80.22, attendants: 1, pickupTime: new Date().toISOString(), emergencyLevel: 'urgent' },
      type: 'instant', mode: 'ground', hospitalId: String(destination._id), distanceKm: 10, durationMinutes: 28,
    })
    bookingId = created.booking._id
    await waitFor(hospitalWindow, 'New hospital referral', 18000)
    await waitFor(adminWindow, created.booking.reference, 18000)
    await riderWindow.send('Page.navigate', { url: `${web}/track/${bookingId}` })
    await waitFor(riderWindow, 'Hospital confirmation')
    await hospitalWindow.send('Page.navigate', { url: `${web}/hospital/referrals` })
    await waitFor(hospitalWindow, 'Review referral')
    await hospitalWindow.send('Runtime.evaluate', { expression: `Array.from(document.querySelectorAll('a')).find((item)=>item.innerText.includes('Review referral'))?.click()` })
    await waitFor(hospitalWindow, 'Respond to referral')
    await hospitalWindow.send('Runtime.evaluate', { expression: `Array.from(document.querySelectorAll('button')).find((item)=>item.innerText.trim()==='Accept')?.click()` })
    await waitFor(hospitalWindow, "Clinical acceptance remains the hospital's responsibility.")
    await waitFor(riderWindow, 'Accepted')
    await adminWindow.send('Runtime.evaluate', { expression: 'location.reload()' })
    await waitFor(adminWindow, 'Accepted')
    await hospitalWindow.send('Page.navigate', { url: `${web}/hospital/referrals?tab=incoming` })
    await waitFor(hospitalWindow, 'DEMO TRACKING')
    await waitFor(hospitalWindow, 'requires cardiac care')
    console.log('Three browser sessions passed: rider tracking, hospital alert and acceptance, admin referral list, and incoming patient demo ETA.')
  } finally {
    if (bookingId) {
      const referral = await Referral.findOne({ booking: bookingId }).select('_id').lean()
      if (referral) { await ReferralAudit.deleteMany({ referral: referral._id }); await ReferralAlert.deleteMany({ referral: referral._id }); await Referral.deleteOne({ _id: referral._id }) }
      await Duty.deleteMany({ booking: bookingId }); await Booking.deleteOne({ _id: bookingId })
    }
    for (const window of windows) { window.socket.close(); window.child.kill() }
    for (const profile of profiles) { try { fs.rmSync(profile, { recursive: true, force: true }) } catch { /* Profile cleanup is best effort after Chrome exits. */ } }
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect()
  }
}

run().catch((error) => { console.error(`Referral browser smoke failed: ${error.stack || error.message}`); process.exitCode = 1 })
