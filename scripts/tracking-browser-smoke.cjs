const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const api = process.env.TEST_API || 'http://localhost:5001/api'
const base = process.env.TEST_WEB || 'http://localhost:5180'
const bookingId = process.env.TRACKING_BOOKING_ID
const chromePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function login(phone, role) {
  const response = await fetch(`${api}/auth/verify-otp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, otp: '123456', role }) })
  const data = await response.json()
  if (!response.ok) throw new Error(data.message || `Could not sign in as ${role}`)
  return data
}
async function openWindow(port) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aircare-rider-smoke-'))
  const process = spawn(chromePath, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-allow-origins=*', 'about:blank'], { stdio: 'ignore', windowsHide: true })
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      const socket = new WebSocket(targets[0].webSocketDebuggerUrl)
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
      let serial = 0
      const messages = new Map()
      socket.onmessage = (event) => { const message = JSON.parse(event.data); if (messages.has(message.id)) { messages.get(message.id)(message); messages.delete(message.id) } }
      const send = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++serial; messages.set(id, resolve); socket.send(JSON.stringify({ id, method, params }))
        setTimeout(() => { if (messages.has(id)) { messages.delete(id); reject(new Error(`CDP timeout: ${method}`)) } }, 12000)
      })
      await send('Page.enable'); await send('Runtime.enable')
      return { process, profile, send, close: () => socket.close() }
    } catch { await sleep(250) }
  }
  process.kill()
  throw new Error(`Chrome debug port ${port} did not start`)
}
async function putAuth(window, auth) {
  await window.send('Page.navigate', { url: `${base}/` }); await sleep(500)
  await window.send('Runtime.evaluate', { expression: `localStorage.setItem('dispatch_token',${JSON.stringify(auth.token)});localStorage.setItem('dispatch_user',${JSON.stringify(JSON.stringify(auth.user))})` })
}
async function text(window) { return (await window.send('Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true })).result.result.value }

async function main() {
  if (!bookingId) throw new Error('Set TRACKING_BOOKING_ID to the booking printed by rider-dispatch-flow-test.cjs')
  const [rider, driver] = await Promise.all([login('9000000001', 'rider'), login('9000000002', 'driver')])
  const riderWindow = await openWindow(9341)
  const driverWindow = await openWindow(9342)
  try {
    await Promise.all([putAuth(riderWindow, rider), putAuth(driverWindow, driver)])
    await Promise.all([riderWindow.send('Page.navigate', { url: `${base}/track/${bookingId}` }), driverWindow.send('Page.navigate', { url: `${base}/driver` })])
    await sleep(1800)
    const riderText = await text(riderWindow); const driverText = await text(driverWindow)
    if (!riderText.includes('Live transfer status')) throw new Error(`Rider tracking route failed: ${riderText.slice(0, 300)}`)
    if (!driverText.includes('Driver center')) throw new Error(`Driver route failed: ${driverText.slice(0, 300)}`)
    console.log('Two concurrent browser windows: rider tracking and driver dashboard rendered.')
    for (const [width, height] of [[1366, 768], [390, 844]]) {
      await riderWindow.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 1024 })
      await sleep(350)
      const content = await riderWindow.send('Runtime.evaluate', { expression: `({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,text:document.body.innerText.slice(0,260)})`, returnByValue: true })
      const view = content.result.result.value
      if (view.width !== width || view.scrollWidth > width + 2) throw new Error(`Tracking layout overflow at ${width}x${height}: ${JSON.stringify(view)}`)
      console.log(`${width}x${height}: tracking route rendered without horizontal overflow.`)
    }
  } finally {
    for (const window of [riderWindow, driverWindow]) { window.close(); window.process.kill(); try { fs.rmSync(window.profile, { recursive: true, force: true }) } catch {} }
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1 })
