const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const api = process.env.TEST_API || 'http://localhost:5000/api'
const base = process.env.TEST_WEB || 'http://localhost:5173'
const chromePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function request(url, token, method = 'GET', body) {
  const response = await fetch(`${api}${url}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const data = await response.json()
  if (!response.ok) throw new Error(`${method} ${url} failed (${response.status}): ${data.message || JSON.stringify(data)}`)
  return data
}

async function login(phone, role) { return request('/auth/verify-otp', null, 'POST', { phone, otp: '123456', role }) }

async function openBrowser(port) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aircare-driver-smoke-'))
  const chrome = spawn(chromePath, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-allow-origins=*', 'about:blank'], { stdio: 'ignore', windowsHide: true })
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      const socket = new WebSocket(targets[0].webSocketDebuggerUrl)
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
      let serial = 0
      const messages = new Map()
      socket.onmessage = (event) => { const message = JSON.parse(event.data); if (messages.has(message.id)) { messages.get(message.id)(message); messages.delete(message.id) } }
      const send = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++serial
        messages.set(id, resolve)
        socket.send(JSON.stringify({ id, method, params }))
        setTimeout(() => { if (messages.has(id)) { messages.delete(id); reject(new Error(`CDP timeout: ${method}`)) } }, 12000)
      })
      await send('Page.enable'); await send('Runtime.enable')
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
      return { profile, chrome, send, close: () => socket.close() }
    } catch { await sleep(250) }
  }
  chrome.kill()
  throw new Error(`Chrome debug port ${port} did not start`)
}

async function evaluate(browser, expression) {
  const result = await browser.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (result.error) throw new Error(`CDP evaluate error: ${JSON.stringify(result.error)}`)
  if (!result.result) throw new Error(`Browser evaluation failed: ${JSON.stringify(result)}`)
  if (result.result.exceptionDetails) throw new Error(result.result.exceptionDetails.text || 'Browser evaluation failed')
  return result.result.result.value
}

async function waitFor(browser, expression, label, timeout = 20000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const result = await evaluate(browser, expression)
    if (result) return result
    await sleep(250)
  }
  const pageText = await evaluate(browser, 'document.body.innerText.slice(0,900)')
  throw new Error(`Timed out waiting for ${label}. Current page: ${pageText}`)
}

async function main() {
  const [rider, driver] = await Promise.all([login('9000000001', 'rider'), login('9000000002', 'driver')])
  const driverToken = driver.token
  let profile = await request('/driver/profile', driverToken)

  // Clear a prior unfinished demo duty so the seeded demo driver can receive this fresh test booking.
  if (profile.activeDuty) {
    const id = profile.activeDuty._id
    for (const status of ['en_route_to_pickup', 'arrived_pickup', 'patient_onboard', 'in_transit', 'completed']) {
      profile = await request(`/duties/${id}/status`, driverToken, 'POST', { status })
    }
    profile = await request('/driver/profile', driverToken)
  }
  const lat = profile.driver.location.lat
  const lng = profile.driver.location.lng
  await request('/driver/online', driverToken, 'POST', {})
  const browser = await openBrowser(9351)
  try {
    await browser.send('Page.navigate', { url: `${base}/` })
    await sleep(400)
    await evaluate(browser, `localStorage.setItem('dispatch_token',${JSON.stringify(driverToken)});localStorage.setItem('dispatch_user',${JSON.stringify(JSON.stringify(driver.user))})`)
    await browser.send('Page.navigate', { url: `${base}/driver` })
    await waitFor(browser, `document.body.innerText.includes('Driver center')`, 'driver dashboard')
    const booking = await request('/bookings', rider.token, 'POST', {
      mode: 'ground',
      patient: { name: 'Driver acceptance smoke test', age: 41, gender: 'Other', phone: '9000000001', condition: 'Routine transport test', attendants: 1, pickupTime: new Date(Date.now() + 600000).toISOString(), emergencyLevel: 'urgent', lat, lng },
      hospitalSnapshot: { name: 'Smoke Test Hospital', type: 'general', lat: lat + 0.04, lng: lng + 0.04, phone: '9000000001' },
      distanceKm: 8,
      durationMinutes: 24,
    })
    const bookingId = booking.booking?._id || booking._id
    const dutyId = booking.booking?.duties?.[0]?._id || booking.booking?.duties?.[0]
    if (!bookingId || !dutyId) throw new Error(`Booking response missing duty details: ${JSON.stringify(booking).slice(0, 700)}`)
    console.log(`Rider created ground booking ${bookingId}; expected duty ${dutyId}.`)
    await waitFor(browser, `document.body.innerText.includes('Driver center') && !!document.querySelector('[role="dialog"]')`, 'incoming duty offer')
    await evaluate(browser, `Array.from(document.querySelectorAll('button')).find((button)=>button.innerText.includes('Accept duty'))?.click()`)
    await waitFor(browser, `document.body.innerText.includes('Duty in progress')`, 'accepted active duty card')
    await waitFor(browser, `Array.from(document.querySelectorAll('.active-duty-actions button')).some((button) => button.innerText.includes('Start to pickup') && !button.disabled)`, 'driver first status action')
    await waitFor(browser, `!!document.querySelector('.demo-eta-card .demo-tracking-badge') && !!document.querySelector('.demo-map-controls button')`, 'demo ETA and map controls on driver page')
    if (!(await evaluate(browser, 'document.documentElement.scrollWidth <= window.innerWidth'))) throw new Error('Driver page overflows horizontally at 390x844.')
    const active = await evaluate(browser, `({map:!!document.querySelector('.dispatch-map-panel .maplibregl-map, .dispatch-map-panel canvas, .dispatch-map-panel [class*="map"]'), navigate:document.querySelector('.active-duty-actions a')?.href, button:document.querySelector('.active-duty-actions button')?.innerText})`)
    if (!active.navigate?.startsWith('https://www.google.com/maps/dir/?api=1&destination=')) throw new Error(`Navigate link is missing or invalid: ${JSON.stringify(active)}`)
    if (!active.map) throw new Error('Active duty map did not render.')
    if (!active.button?.includes('Start to pickup')) throw new Error(`Expected Start to pickup, got ${active.button}`)
    console.log(`Driver accepted booking; active map rendered and Navigate points to ${active.navigate}.`)
    for (const [buttonText, expected] of [['Start to pickup', 'Arrived at pickup'], ['Arrived at pickup', 'Patient onboard'], ['Patient onboard', 'Start transport'], ['Start transport', 'Completed']]) {
      await evaluate(browser, `Array.from(document.querySelectorAll('.active-duty-actions button')).find((button)=>button.innerText.includes(${JSON.stringify(buttonText)}))?.click()`)
      await waitFor(browser, `Array.from(document.querySelectorAll('.active-duty-actions button')).some((button)=>button.innerText.includes(${JSON.stringify(expected)}))`, `${buttonText} status transition`)
      console.log(`Driver status action verified: ${buttonText}.`)
    }
    await evaluate(browser, `Array.from(document.querySelectorAll('.active-duty-actions button')).find((button)=>button.innerText.includes('Completed'))?.click()`)
    await waitFor(browser, `document.body.innerText.includes('TRANSFER COMPLETE') && !!document.querySelector('[role="dialog"]') && document.querySelector('[role="dialog"]').innerText.includes('Duty completed')`, 'duty completion modal')
    console.log('Driver completed the duty; Duty completed modal rendered.')
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
    if (!(await evaluate(browser, 'document.documentElement.scrollWidth <= window.innerWidth'))) throw new Error('Driver page overflows horizontally at 1366x768.')
  } finally {
    browser.close(); browser.chrome.kill()
    try { fs.rmSync(browser.profile, { recursive: true, force: true }) } catch {}
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1 })


