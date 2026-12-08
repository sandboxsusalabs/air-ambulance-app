const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') })
const mongoose = require('../server/node_modules/mongoose')
const User = require('../server/models/User')
const Booking = require('../server/models/Booking')
const Duty = require('../server/models/Duty')
const Airport = require('../server/models/Airport')
const Hospital = require('../server/models/Hospital')
const Fleet = require('../server/models/Fleet')

const api = process.env.TEST_API || 'http://localhost:5000/api'
const web = process.env.TEST_WEB || 'http://localhost:5173'
const chromePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let browser
let bookingId

async function request(route, token, method = 'GET', body) {
  const response = await fetch(`${api}${route}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const data = await response.json()
  if (!response.ok) throw new Error(`${method} ${route} failed (${response.status}): ${data.message || JSON.stringify(data)}`)
  return data
}

async function launchChrome() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aircare-rider-completion-'))
  const chrome = spawn(chromePath, ['--remote-debugging-port=9371', `--user-data-dir=${profile}`, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-allow-origins=*', 'about:blank'], { stdio: 'ignore', windowsHide: true })
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const [target] = await (await fetch('http://127.0.0.1:9371/json')).json()
      const socket = new WebSocket(target.webSocketDebuggerUrl)
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
      let sequence = 0
      const pending = new Map()
      socket.onmessage = (event) => { const message = JSON.parse(event.data); if (pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id) } }
      const send = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++sequence; pending.set(id, resolve); socket.send(JSON.stringify({ id, method, params }))
        setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)) } }, 15000)
      })
      await send('Page.enable'); await send('Runtime.enable')
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
      return { chrome, profile, socket, send }
    } catch { await pause(250) }
  }
  chrome.kill(); throw new Error('Chrome did not start on port 9371.')
}

async function evaluate(expression) {
  const result = await browser.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (result.result?.exceptionDetails) throw new Error(result.result.exceptionDetails.text)
  return result.result?.result?.value
}

async function waitFor(expression, label, timeout = 25000) {
  const end = Date.now() + timeout
  while (Date.now() < end) { if (await evaluate(expression)) return; await pause(250) }
  throw new Error(`Timed out waiting for ${label}. Page: ${(await evaluate('document.body.innerText')).slice(0, 700)}`)
}

async function main() {
  if (!process.env.MONGO_URI || !process.env.JWT_SECRET) throw new Error('MONGO_URI and JWT_SECRET are required.')
  await mongoose.connect(process.env.MONGO_URI)
  const rider = await User.findOne({ phone: '9000000001', role: 'rider' })
  if (!rider) throw new Error('Seeded rider 9000000001 was not found.')
  const priorTestBookings = await Booking.find({ 'patient.name': 'Rider completion modal test' }).select('_id').lean()
  if (priorTestBookings.length) {
    const priorDuties = await Duty.find({ booking: { $in: priorTestBookings.map((booking) => booking._id) } }).select('aircraft').lean()
    const priorAircraft = priorDuties.map((duty) => duty.aircraft).filter(Boolean)
    if (priorAircraft.length) {
      await Fleet.updateMany({ _id: { $in: priorAircraft } }, { $set: { status: 'available' } })
      await Fleet.updateMany({ _id: { $in: priorAircraft }, pilots: { $exists: true } }, { $set: { 'pilots.$[].status': 'available' } })
    }
  }
  const [departure, arrival, hospital] = await Promise.all([Airport.findOne({ code: 'DEL' }).lean(), Airport.findOne({ code: 'BOM' }).lean(), Hospital.findOne({ city: 'Mumbai' }).lean()])
  const aircraft = departure && await Fleet.findOne({ baseAirport: departure._id, status: 'available' }).lean()
  if (!departure || !arrival || !hospital || !aircraft) throw new Error('Available DEL aircraft, BOM airport and Mumbai hospital are required.')
  const auth = await request('/auth/verify-otp', null, 'POST', { phone: rider.phone, otp: '123456', role: 'rider' })
  const created = await request('/bookings', auth.token, 'POST', {
    mode: 'air', aircraftId: String(aircraft._id), fleetId: String(aircraft._id), departureAirportId: String(departure._id), arrivalAirportId: String(arrival._id), hospitalId: String(hospital._id),
    patient: { name: 'Rider completion modal test', age: 38, gender: 'Other', phone: rider.phone, condition: 'Completion summary test', attendants: 1, pickupTime: new Date(Date.now() + 3600000).toISOString(), emergencyLevel: 'urgent', lat: departure.lat, lng: departure.lng },
  })
  bookingId = String(created.booking._id)
  const now = new Date()
  const testDuties = await Duty.find({ booking: bookingId }).select('aircraft').lean()
  await Duty.updateMany({ booking: bookingId }, { $set: { status: 'completed' }, $push: { timeline: { status: 'completed', at: now } } })
  const aircraftIds = testDuties.map((duty) => duty.aircraft).filter(Boolean)
  if (aircraftIds.length) {
    await Fleet.updateMany({ _id: { $in: aircraftIds } }, { $set: { status: 'available' } })
    await Fleet.updateMany({ _id: { $in: aircraftIds }, pilots: { $exists: true } }, { $set: { 'pilots.$[].status': 'available' } })
  }
  await Booking.updateOne({ _id: bookingId }, { $set: { overallStatus: 'completed', status: 'completed', updatedAt: now } })
  browser = await launchChrome()
  await browser.send('Page.navigate', { url: `${web}/` })
  await waitFor("document.readyState === 'complete' && location.origin === new URL(" + JSON.stringify(web) + ").origin", 'rider app origin')
  await evaluate(`localStorage.setItem('dispatch_token',${JSON.stringify(auth.token)});localStorage.setItem('dispatch_user',${JSON.stringify(JSON.stringify(auth.user))})`)
  await browser.send('Page.navigate', { url: `${web}/track/${bookingId}` })
  await waitFor("document.querySelector('[role=\"dialog\"]')?.innerText.includes('Journey completed')", 'rider completion modal')
  console.log(`Demo map DOM: ${JSON.stringify(await evaluate("({controls:document.querySelectorAll('.demo-map-controls').length,eta:document.querySelectorAll('.demo-map-eta').length,badges:document.querySelectorAll('.demo-tracking-badge').length,markers:document.querySelectorAll('.demo-vehicle').length,map:document.querySelectorAll('.maplibregl-map').length,body:document.body.innerText.slice(-300)})"))}`)
  await waitFor("Boolean(document.querySelector('.demo-map-controls button')) && Boolean(document.querySelector('.demo-map-eta .demo-tracking-badge'))", 'demo map controls and ETA')
  const mapRender = await evaluate("({marker:document.querySelectorAll('.demo-vehicle').length, mapError:Boolean(document.querySelector('.app-map-error'))})")
  console.log(`MapLibre demo pin count: ${mapRender.marker}; style error overlay: ${mapRender.mapError}.`)
  const modalText = await evaluate(`document.querySelector('[role="dialog"]')?.innerText || ''`)
  if (!modalText.toLowerCase().includes('total distance') || !modalText.includes(hospital.name) || !modalText.includes('Booking ID')) throw new Error(`Completion modal summary is incomplete: ${modalText}`)
  if (!(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'))) throw new Error('Rider completion page overflows horizontally at 390x844.')
  console.log('Completed booking opened with the Journey completed modal and 3-leg summary.')
  await evaluate(`document.querySelector('[role="dialog"] button[aria-label="5 stars"]')?.click()`)
  await waitFor(`document.querySelector('[role="dialog"] button[aria-label="5 stars"]')?.getAttribute('aria-pressed') === 'true' && !Array.from(document.querySelectorAll('[role="dialog"] button')).find((button) => button.innerText.includes('Save rating'))?.disabled`, 'rating selection')
  await evaluate(`Array.from(document.querySelectorAll('[role="dialog"] button')).find((button) => button.innerText.includes('Save rating'))?.click()`)
  await waitFor("document.querySelector('[role=\"dialog\"]')?.innerText.includes('Your feedback is saved')", 'rating saved')
  console.log('Optional 5-star journey rating saved through the new API.')
  await evaluate(`Array.from(document.querySelectorAll('[role="dialog"] button')).find((button) => button.innerText.trim() === 'Done')?.click()`)
  await waitFor("!document.querySelector('[role=\"dialog\"]') && document.body.innerText.includes('Journey completed')", 'completed banner after close')
  await browser.send('Page.reload'); await waitFor("document.body.innerText.includes('Journey completed') && !document.querySelector('[role=\"dialog\"]')", 'popup suppressed after reload')
  console.log('Done closed the popup; reload kept the green banner without repeating it.')
  await browser.send('Page.navigate', { url: `${web}/my-bookings` })
  await waitFor(`Array.from(document.querySelectorAll('.my-booking-row')).some((row) => row.innerText.includes(${JSON.stringify(hospital.name)}) && row.querySelector('.chip-completed'))`, 'completed My Bookings row')
  await evaluate(`document.querySelector('.my-booking-row')?.click()`)
  await waitFor("location.pathname.includes('/track/') && document.body.innerText.includes('Journey summary') && !document.querySelector('[role=\"dialog\"]')", 'inline summary from My Bookings')
  console.log('My Bookings showed the Completed chip and opened the inline journey summary without repeating the popup.')
}

main().catch((error) => { console.error(`Rider completion modal test failed: ${error.stack || error.message}`); process.exitCode = 1 }).finally(async () => {
  if (browser) { browser.socket.close(); browser.chrome.kill(); try { fs.rmSync(browser.profile, { recursive: true, force: true }) } catch {} }
  if (mongoose.connection.readyState) await mongoose.disconnect()
})
