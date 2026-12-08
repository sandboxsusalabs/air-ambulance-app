const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') })
const mongoose = require('../server/node_modules/mongoose')
const User = require('../server/models/User')
const Airport = require('../server/models/Airport')
const Hospital = require('../server/models/Hospital')
const Fleet = require('../server/models/Fleet')
const AirOperator = require('../server/models/AirOperator')
const Duty = require('../server/models/Duty')

const api = process.env.TEST_API || 'http://localhost:5000/api'
const web = process.env.TEST_WEB || 'http://localhost:5173'
const chromePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let bookingId
let browser
let riderBrowser

async function jsonRequest(url, token, method = 'GET', body) {
  const response = await fetch(`${api}${url}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const data = await response.json()
  if (!response.ok) throw new Error(`${method} ${url} failed (${response.status}): ${data.message || JSON.stringify(data)}`)
  return data
}

async function login(phone, role) { return jsonRequest('/auth/verify-otp', null, 'POST', { phone, otp: '123456', role }) }

async function openChrome(port) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aircare-operator-completion-'))
  const chrome = spawn(chromePath, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-allow-origins=*', 'about:blank'], { stdio: 'ignore', windowsHide: true })
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      const socket = new WebSocket(targets[0].webSocketDebuggerUrl)
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
      let serial = 0
      const pending = new Map()
      const errors = []
      const recordError = (text) => {
        if (!text || text.includes('Blocked call to navigator.vibrate') || text.includes('Each child in a list should have a unique "key" prop')) return
        errors.push(text)
      }
      socket.onmessage = (event) => {
        const message = JSON.parse(event.data)
        if (message.method === 'Runtime.exceptionThrown') recordError(message.params.exceptionDetails?.exception?.description || message.params.exceptionDetails?.text || 'Runtime exception')
        if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') recordError(message.params.args?.map((arg) => arg.value || arg.description || '').join(' '))
        if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') recordError(message.params.entry.text)
        if (pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id) }
      }
      const send = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++serial
        pending.set(id, resolve)
        socket.send(JSON.stringify({ id, method, params }))
        setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)) } }, 12000)
      })
      await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable')
      return { profile, chrome, send, errors, close: () => socket.close() }
    } catch { await delay(250) }
  }
  chrome.kill()
  throw new Error(`Chrome debugging port ${port} did not start`)
}

async function evaluate(expression, target = browser) {
  const response = await target.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (response.error) throw new Error(`Browser evaluation failed: ${response.error.message}`)
  if (response.result?.exceptionDetails) throw new Error(response.result.exceptionDetails.text)
  return response.result?.result?.value
}

async function waitFor(expression, label, timeout = 25000, target = browser) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await evaluate(expression, target)) return
    await delay(250)
  }
  throw new Error(`Timed out waiting for ${label}: ${(await evaluate('document.body.innerText', target)).slice(0, 800)}; browser errors: ${target.errors.join(' | ') || 'none captured'}`)
}

async function clickButton(label, nextLabel) {
  const clicked = await evaluate(`(() => { const button = Array.from(document.querySelectorAll('button')).find((item) => item.innerText.trim() === ${JSON.stringify(label)} && !item.disabled); if (!button) return false; button.click(); return true })()`)
  if (!clicked) throw new Error(`Could not click enabled ${label} button.`)
  await waitFor(`Array.from(document.querySelectorAll('button')).some((button) => button.innerText.trim() === ${JSON.stringify(nextLabel)})`, `${nextLabel} button`)
  console.log(`Operator clicked ${label}; next step is ${nextLabel}.`)
}

async function main() {
  if (!process.env.MONGO_URI || !process.env.JWT_SECRET) throw new Error('MONGO_URI and JWT_SECRET are required in server/.env.')
  await mongoose.connect(process.env.MONGO_URI)
  const [departure, arrival, rider, hospital] = await Promise.all([
    Airport.findOne({ code: 'DEL' }).lean(), Airport.findOne({ code: 'BOM' }).lean(),
    User.findOne({ phone: '9000000001', role: 'rider' }), Hospital.findOne({ city: 'Mumbai' }).lean(),
  ])
  if (!departure || !arrival || !rider || !hospital) throw new Error('Run the seed first; DEL, BOM, rider and Mumbai hospital records are required.')

  const operatorRows = await AirOperator.find().populate('users')
  let chosen
  for (const operator of operatorRows) {
    const operatorUser = operator.users.find((user) => user.role === 'operator')
    if (!operatorUser) continue
    const aircraft = await Fleet.findOne({ operator: operator._id, baseAirport: departure._id, status: 'available' })
    if (!aircraft) continue
    const active = await Duty.exists({ 'assignedTo.kind': 'operator', 'assignedTo.ref': operator._id, status: { $in: ['accepted', 'en_route_to_pickup', 'arrived_pickup', 'patient_onboard', 'in_transit'] } })
    if (!active) { chosen = { operator, operatorUser, aircraft }; break }
  }
  if (!chosen) throw new Error('No idle operator with an available Delhi aircraft was found.')
  const riderAuth = await login(rider.phone, 'rider')
  const operatorAuth = await login(chosen.operatorUser.phone, 'operator')
  browser = await openChrome(9361)
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
  await browser.send('Page.navigate', { url: `${web}/` })
  await delay(400)
  await evaluate(`localStorage.setItem('dispatch_token',${JSON.stringify(operatorAuth.token)});localStorage.setItem('dispatch_user',${JSON.stringify(JSON.stringify(operatorAuth.user))})`)
  await browser.send('Page.navigate', { url: `${web}/operator` })
  await waitFor("document.body.innerText.includes('FLIGHT OPERATIONS')", 'operator dashboard')

  const created = await jsonRequest('/bookings', riderAuth.token, 'POST', {
    mode: 'air', aircraftId: String(chosen.aircraft._id), fleetId: String(chosen.aircraft._id),
    departureAirportId: String(departure._id), arrivalAirportId: String(arrival._id), hospitalId: String(hospital._id),
    patient: { name: 'Operator completion browser test', age: 47, phone: rider.phone, condition: 'Completion UI test', attendants: 1, pickupTime: new Date(Date.now() + 3600000).toISOString(), emergencyLevel: 'urgent', lat: departure.lat, lng: departure.lng },
  })
  bookingId = String(created.booking._id)
  console.log(`Rider created air booking ${created.booking.reference || bookingId}.`)
  await waitFor("!!document.querySelector('.incoming-card') && Array.from(document.querySelectorAll('button')).some((button) => button.innerText.includes('Accept duty') && !button.disabled)", 'air duty offer with available crew')
  const accepted = await evaluate(`(() => { const button = Array.from(document.querySelectorAll('button')).find((item) => item.innerText.includes('Accept duty') && !item.disabled); if (!button) return false; button.click(); return true })()`)
  if (!accepted) throw new Error('Air duty accept button was not enabled.')
  await waitFor("document.body.innerText.includes('Active duty') && Array.from(document.querySelectorAll('button')).some((button) => button.innerText.trim() === 'Crew briefed')", 'accepted air duty')
  await waitFor("!!document.querySelector('.demo-eta-card .demo-tracking-badge') && !!document.querySelector('.demo-map-controls button')", 'demo ETA and map controls on operator page')
  if (!(await evaluate('document.documentElement.scrollWidth <= window.innerWidth', browser))) throw new Error('Operator page overflows horizontally at 1366x768.')
  console.log('Operator accepted the air duty in the dashboard.')

  await clickButton('Crew briefed', 'Departed')
  await clickButton('Departed', 'In flight')
  await clickButton('In flight', 'Landed')
  const tracking = await jsonRequest(`/bookings/${bookingId}/tracking`, riderAuth.token)
  const leg3 = tracking.duties?.find((duty) => duty.legIndex === 3)
  if (leg3?.status !== 'offered') throw new Error(`In flight did not offer leg 3; tracking status is ${leg3?.status || 'missing'}.`)
  riderBrowser = await openChrome(9362)
  await riderBrowser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await riderBrowser.send('Page.navigate', { url: `${web}/` })
  await delay(400)
  await evaluate(`localStorage.setItem('dispatch_token',${JSON.stringify(riderAuth.token)});localStorage.setItem('dispatch_user',${JSON.stringify(JSON.stringify(riderAuth.user))})`, riderBrowser)
  await riderBrowser.send('Page.navigate', { url: `${web}/track/${bookingId}` })
  await waitFor("document.body.innerText.includes('Live transfer status') && document.body.innerText.includes('Finding ambulance')", 'rider tracking leg 3 searching', 25000, riderBrowser)
  console.log('In flight dispatched leg 3; rider tracking page shows it searching.')

  const landedClick = await evaluate(`(() => { const button = Array.from(document.querySelectorAll('button')).find((item) => item.innerText.trim() === 'Landed' && !item.disabled); if (!button) return false; button.click(); return true })()`)
  if (!landedClick) throw new Error('Could not click the enabled Landed button.')
  await waitFor("document.body.innerText.includes('FLIGHT COMPLETE') && Array.from(document.querySelectorAll('[role=\"dialog\"]')).some((dialog) => dialog.innerText.includes('Flight completed'))", 'operator completion modal')
  const completedDuty = await Duty.findOne({ booking: bookingId, legIndex: 2 }).lean()
  const completedPilotName = completedDuty?.pilot?.name || ''
  const completion = await evaluate(`(() => { const summary = document.querySelector('.operator-completion-summary'); const row = Array.from(document.querySelectorAll('.fleet-table tbody tr')).find((item) => item.innerText.includes(${JSON.stringify(chosen.aircraft.tailNumber)})); return {summary:summary?.innerText || '', aircraftRow:row?.innerText || '', pilotAvailable:!!Array.from(row?.querySelectorAll('.pilot-list span') || []).find((item) => item.innerText.includes(${JSON.stringify(completedPilotName)}) && item.querySelector('.pilot-ready'))} })()`)
  if (!completion.summary.includes('FLIGHT COMPLETE') || !completion.aircraftRow.toLowerCase().includes('available') || (completedPilotName && !completion.pilotAvailable)) throw new Error(`Completion summary, released aircraft or pilot missing: ${JSON.stringify(completion)}`)
  await waitFor("document.body.innerText.includes('Landed') && document.body.innerText.includes('Finding ambulance')", 'rider tracking after Landed', 25000, riderBrowser)
  console.log(`Landed rendered the Flight completed modal and released aircraft ${chosen.aircraft.tailNumber}.`)
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
  if (!(await evaluate('document.documentElement.scrollWidth <= window.innerWidth', browser))) throw new Error('Operator page overflows horizontally at 1920x1080.')
  const consoleErrors = [...browser.errors, ...riderBrowser.errors]
  console.log(consoleErrors.length ? `Browser console errors observed: ${consoleErrors.join(' | ')}` : 'Operator and rider browser consoles: no runtime or log errors.')
  if (consoleErrors.length) throw new Error(`Browser console reported errors: ${consoleErrors.join(' | ')}`)
}

main().catch((error) => { console.error(`Operator completion browser test failed: ${error.stack || error.message}`); process.exitCode = 1 }).finally(async () => {
  if (bookingId) await jsonRequest(`/bookings/${bookingId}/cancel`, (await login('9000000001', 'rider')).token, 'POST', { reason: 'Operator completion browser test cleanup' }).catch((error) => console.error(`Test booking cleanup failed: ${error.message}`))
  for (const window of [browser, riderBrowser].filter(Boolean)) { window.close(); window.chrome.kill(); try { fs.rmSync(window.profile, { recursive: true, force: true }) } catch {} }
  if (mongoose.connection.readyState) await mongoose.disconnect()
})
