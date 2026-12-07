const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const base = process.env.TEST_WEB || 'http://localhost:5173'
const api = process.env.TEST_API || 'http://localhost:5000/api'
const chromePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function launch(port) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aircare-auth-test-'))
  const process = spawn(chromePath, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-allow-origins=*', 'about:blank'], { stdio: 'ignore', windowsHide: true })
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      const socket = new WebSocket(targets[0].webSocketDebuggerUrl)
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
      let id = 0
      const waiting = new Map()
      socket.onmessage = (event) => { const message = JSON.parse(event.data); if (waiting.has(message.id)) { waiting.get(message.id)(message); waiting.delete(message.id) } }
      const send = (method, params = {}) => new Promise((resolve, reject) => {
        const next = ++id; waiting.set(next, resolve); socket.send(JSON.stringify({ id: next, method, params }))
        setTimeout(() => { if (waiting.has(next)) { waiting.delete(next); reject(new Error(`Timed out: ${method}`)) } }, 12000)
      })
      await send('Page.enable'); await send('Runtime.enable')
      return { process, profile, socket, send }
    } catch { await wait(250) }
  }
  process.kill()
  throw new Error('Chrome did not start')
}
async function evalPage(browser, expression) { const response = await browser.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (response.result?.exceptionDetails) throw new Error(response.result.exceptionDetails.text); return response.result?.result?.value }
async function setValue(browser, selector, value) {
  const expression = `(() => { const node=document.querySelector(${JSON.stringify(selector)}); if(!node) throw new Error('Missing ${selector}'); const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node),'value').set; setter.call(node,${JSON.stringify(value)}); node.dispatchEvent(new Event('input',{bubbles:true})); node.dispatchEvent(new Event('change',{bubbles:true})); })()`
  await evalPage(browser, expression)
}
async function waitFor(browser, predicate, description) {
  for (let attempt = 0; attempt < 50; attempt += 1) { const result = await evalPage(browser, predicate); if (result) return result; await wait(200) }
  console.log(`Browser state while waiting for ${description}:`, await evalPage(browser, 'document.body.innerText'))
  throw new Error(`Timed out waiting for ${description}`)
}
async function testRole(role, phone, port) {
  const browser = await launch(port)
  try {
    await browser.send('Page.navigate', { url: base })
    await waitFor(browser, `document.querySelector('.role-options button') !== null`, 'role selector')
    await evalPage(browser, `document.querySelector('.role-options button:nth-child(${role === 'rider' ? 1 : 2})').click()`)
    await waitFor(browser, `location.pathname === '/login' && document.querySelector('input[autocomplete="tel"]') !== null`, 'login screen')
    await setValue(browser, 'input[autocomplete="tel"]', phone)
    await evalPage(browser, `document.querySelector('.auth-form button.auth-submit').click()`)
    await waitFor(browser, `document.querySelector('input[autocomplete="one-time-code"]') !== null`, 'OTP entry screen')
    await setValue(browser, 'input[autocomplete="one-time-code"]', '123456')
    await evalPage(browser, `document.querySelector('.auth-form button.auth-submit').click()`)
    const target = role === 'rider' ? '/' : '/driver'
    await waitFor(browser, `location.pathname === ${JSON.stringify(target)} && JSON.parse(localStorage.getItem('dispatch_user') || 'null')?.role === ${JSON.stringify(role)}`, 'role redirect and synchronous auth store')
    const before = await evalPage(browser, `({path:location.pathname,role:JSON.parse(localStorage.getItem('dispatch_user')).role,token:Boolean(localStorage.getItem('dispatch_token')),title:document.body.innerText.slice(0,220)})`)
    await browser.send('Page.reload')
    await waitFor(browser, `location.pathname === ${JSON.stringify(target)} && JSON.parse(localStorage.getItem('dispatch_user') || 'null')?.role === ${JSON.stringify(role)}`, 'session after page reload')
    await wait(1200)
    const after = await evalPage(browser, `({path:location.pathname,role:JSON.parse(localStorage.getItem('dispatch_user')).role,token:Boolean(localStorage.getItem('dispatch_token')),title:document.body.innerText.slice(0,220)})`)
    const serverUser = await evalPage(browser, `fetch(${JSON.stringify(`${api}/auth/me`)},{headers:{Authorization:'Bearer '+localStorage.getItem('dispatch_token')}}).then(response=>response.json())`)
    console.log(`${role} login: ${JSON.stringify(before)}`)
    console.log(`${role} refresh + /auth/me: ${JSON.stringify({ ...after, serverRole: serverUser.user?.role })}`)
    if (before.path !== target || after.path !== target || !after.token || after.role !== role || serverUser.user?.role !== role) throw new Error(`${role} session did not survive refresh`)
  } finally {
    browser.socket.close(); browser.process.kill()
    try { fs.rmSync(browser.profile, { recursive: true, force: true }) } catch {}
  }
}

async function main() {
  await testRole('rider', '9000000001', 9351)
  await testRole('driver', '9000000002', 9352)
}
main().catch((error) => { console.error(error); process.exitCode = 1 })
