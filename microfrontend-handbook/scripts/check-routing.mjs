import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { createLabServer } from '../labs/serve.mjs'

// Same local DevTools setup as check-lab-browser.mjs. Each case navigates to a new document.
const folder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const candidates = [
  process.env.HANDBOOK_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean)
const browserPath = candidates.find(existsSync)
if (typeof WebSocket === 'undefined') throw new Error('请使用提供 WebSocket 的 Node.js 22 或更高版本')
if (!browserPath) throw new Error('未找到本地 Chromium 浏览器；可用 HANDBOOK_BROWSER 指向浏览器可执行文件。')

const checkOnly = process.argv[2] === '--check'
if (process.argv.length > (checkOnly ? 3 : 2)) throw new Error('Usage: node check-routing.mjs [--check]')

const A = 'reader-a'
const B = 'reader-b'
function checkSearch({ steps }) {
  const expected = [
    ['mount', 1, 8], ['push reader-b 9', 1, 9], ['push reader-a 2', 2, 9],
    ['back', 1, 9], ['forward', 2, 9], ['push reader-b 10', 2, 10],
    ['back', 2, 9], ['forward', 2, 10],
  ]
  assert.equal(steps.length, expected.length)
  assert.equal(steps[0].state, null)
  for (const [index, [action, a, b]] of expected.entries()) {
    const step = steps[index]
    assert.equal(step.action, action)
    assert.deepEqual(step.paths, { [A]: '/chapter/' + a, [B]: '/chapter/' + b })
    assert.deepEqual(step.enginePaths, step.paths)
    assert.equal(step.url, '/v0.5?theme=%2Fhome&reader-a=%2Fchapter%2F' + a + '&reader-b=%2Fchapter%2F' + b)
    const pushed = action.startsWith('push')
    const traversed = action === 'back' || action === 'forward'
    assert.deepEqual(step.hostEvents, index ? [{ path: step.url, trusted: traversed, onlyForBrowser: pushed }] : [])
    assert.deepEqual(step.childEvents.map(event => event.name).sort(), traversed ? [A, B] : [])
    const saved = step.state?.__MICRO_APP_STATE__ || {}
    for (const [name, chapter] of [[A, a], [B, b]]) {
      // Initial paths are URL inputs. Each state's own record first appears on its push.
      const record = chapter === (name === A ? 1 : 8) ? undefined
        : { mode: 'search', fullPath: step.paths[name], state: { chapter } }
      assert.deepEqual(saved[name], record)
    }
    for (const event of step.childEvents) {
      assert.equal(event.path, step.paths[event.name])
      assert.deepEqual(event.state, saved[event.name]?.state ?? null)
      assert.equal(event.trusted, false)
    }
  }
  for (const [from, to] of [[1, 3], [2, 4], [2, 6], [5, 7]]) {
    assert.deepEqual(steps[to].state, steps[from].state)
  }
}

function checkNative({ mode, fixture, steps }) {
  const [start, end] = steps
  assert.deepEqual(steps.map(step => step.action), ['mount', 'back'])
  assert.equal(start.url, '/current')
  assert.equal(start.state, null)
  assert.deepEqual(start.hostEvents, [])
  assert.deepEqual(start.paths, { [A]: '/current' })
  assert.deepEqual(start.enginePaths, start.paths)
  assert.deepEqual(start.childEvents, [])
  const incoming = '/from-browser?step=1'
  const fromState = fixture === 'own'
  const ignored = fixture === 'other'
  const url = fromState ? '/from-state' : incoming
  assert.deepEqual(end.hostEvents, [{ path: incoming, trusted: true, onlyForBrowser: false }])
  assert.equal(end.url, url)
  assert.deepEqual(end.state, fixture === 'empty' ? null : {
    __MICRO_APP_STATE__: { [fromState ? A : B]: { mode, fullPath: '/from-state', state: { page: 7 } } },
  })
  assert.deepEqual(end.paths, { [A]: ignored ? '/current' : url })
  assert.deepEqual(end.enginePaths, end.paths)
  assert.deepEqual(end.childEvents, ignored ? [] : [
    { name: A, path: url, state: fromState ? { page: 7 } : null, trusted: false },
  ])
}

const server = createLabServer()
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
const baseUrl = `http://127.0.0.1:${server.address().port}/`
const tempRoot = path.resolve(os.tmpdir())
const profile = mkdtempSync(path.join(tempRoot, 'freelog-handbook-routing-'))
const browser = spawn(browserPath, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-background-mode',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', 'about:blank',
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
let launchError
browser.on('error', error => { launchError = error })
let stderr = ''
browser.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000) })
let socket
let sessionId
let nextId = 0
const requests = new Map()
const errors = []
let evaluate

async function until(predicate, label, timeout = 10000) {
  const limit = Date.now() + timeout
  while (Date.now() < limit) {
    const result = await predicate()
    if (result) return result
    if (launchError) throw launchError
    await delay(60)
  }
  throw new Error(`${label} 超时`)
}
function cdp(method, params = {}, scoped = true) {
  return new Promise((resolve, reject) => {
    const id = ++nextId
    const timer = setTimeout(() => { requests.delete(id); reject(new Error(`${method} 超时`)) }, 12000)
    requests.set(id, { resolve, reject, timer })
    socket.send(JSON.stringify({ id, method, params, ...(scoped && sessionId ? { sessionId } : {}) }))
  })
}

try {
  const activeFile = path.join(profile, 'DevToolsActivePort')
  await until(() => existsSync(activeFile), '浏览器调试端点', 15000)
  const [port, endpoint] = readFileSync(activeFile, 'utf8').trim().split(/\r?\n/)
  socket = new WebSocket(`ws://127.0.0.1:${port}${endpoint}`)
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }) })
  socket.addEventListener('message', event => {
    const message = JSON.parse(String(event.data))
    if (message.method === 'Runtime.exceptionThrown') {
      const detail = message.params.exceptionDetails
      errors.push(detail.exception?.description || detail.text)
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map(argument => argument.description || argument.value || argument.type).join(' '))
    }
    if (!message.id) return
    const request = requests.get(message.id)
    if (!request) return
    clearTimeout(request.timer)
    requests.delete(message.id)
    if (message.error) request.reject(new Error(message.error.message))
    else request.resolve(message.result)
  })
  const version = await cdp('Browser.getVersion', {}, false)
  const target = await cdp('Target.createTarget', { url: 'about:blank' }, false)
  sessionId = (await cdp('Target.attachToTarget', { targetId: target.targetId, flatten: true }, false)).sessionId
  await cdp('Runtime.enable')
  await cdp('Page.enable')
  evaluate = async expression => {
    const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    return result.result.value
  }
  async function run(mode, fixture) {
    const url = baseUrl + '?run=' + mode + '-' + (fixture || 'pair')
    await cdp('Page.navigate', { url })
    await until(() => evaluate('location.href === ' + JSON.stringify(url) + ' && !!window.__HANDBOOK_LAB__?.ready'), '实验初始化')
    const args = JSON.stringify(fixture ? [mode, fixture] : [mode])
    const result = await evaluate('import("/routing.js").then(module => module.runRouting(...' + args + '))')
    try {
      if (mode === 'search') checkSearch(result)
      else checkNative(result)
    } catch (error) {
      console.error(JSON.stringify(result))
      throw error
    }
    console.log('PASS', mode, fixture || 'pair')
    return result
  }

  const search = await run('search')
  const engine = await evaluate('window.__HANDBOOK_LAB__.snapshot().engine')
  const native = []
  for (const mode of ['native', 'native-scope']) {
    for (const fixture of ['empty', 'other', 'own']) native.push(await run(mode, fixture))
  }
  assert.deepEqual(errors, [], '页面未处理的异常或错误日志')
  if (!checkOnly) {
    const output = path.join(folder, 'evidence')
    mkdirSync(output, { recursive: true })
    writeFileSync(path.join(output, 'routing.json'), JSON.stringify({
      checkedAt: new Date().toISOString(), browser: version.product, userAgent: version.userAgent,
      node: process.version, engine,
      scope: 'Local same-origin with sandbox and classic scripts. Initial history entries are fixtures. No deployed node or deep-link reload tested.',
      search, native,
    }, null, 2) + '\n')
    console.log('已写入 evidence/routing.json')
  }
} catch (error) {
  console.error(error.stack)
  if (errors.length) console.error('页面异常／错误日志：', JSON.stringify(errors, null, 2))
  if (launchError) console.error(launchError.message)
  if (!socket) console.error(stderr)
  process.exitCode = 1
} finally {
  if (socket?.readyState === WebSocket.OPEN) {
    try { await cdp('Browser.close', {}, false) } catch {}
    socket.close()
  }
  if (browser.exitCode === null) {
    await Promise.race([new Promise(resolve => browser.once('exit', resolve)), delay(2000)])
    if (browser.exitCode === null) browser.kill()
  }
  for (const request of requests.values()) clearTimeout(request.timer)
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
  // Delete only the fresh profile allocated above, after checking its resolved temp boundary.
  const resolved = path.resolve(profile)
  if (path.dirname(resolved) === tempRoot && path.basename(resolved).startsWith('freelog-handbook-routing-')) {
    try { rmSync(resolved, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }) }
    catch (error) { console.error('临时浏览器配置未删除', resolved, error.message) }
  }
}
