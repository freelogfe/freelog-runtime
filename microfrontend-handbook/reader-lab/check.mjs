import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createReaderServer } from './serve.mjs'

const executable = [
  process.env.HANDBOOK_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean).find(existsSync)
if (!executable) throw new Error('请用 HANDBOOK_BROWSER 指定本机 Chromium 浏览器的可执行文件')

const { server, versions } = await createReaderServer()
const requests = []
const chapterResponses = []
server.prependListener('request', (request, response) => {
  const path = request.url
  requests.push(path)
  if (/^\/(missing-css|reader)\/(chunks|assets)\/chapter-.*\.(js|css)$/.test(path)) {
    response.once('finish', () => chapterResponses.push({ path, status: response.statusCode }))
  }
})
await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done))
const origin = 'http://127.0.0.1:' + server.address().port
const temporary = resolve(tmpdir())
const profile = mkdtempSync(join(temporary, 'freelog-reader-'))
const browser = spawn(executable, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore', windowsHide: true })
let socket
let sequence = 0
const calls = new Map()
const errors = []
browser.on('error', error => errors.push(error.message))

async function until(probe, step) {
  const deadline = Date.now() + 12000
  do {
    if (errors.length) throw new Error(errors.join('\n'))
    const value = await probe()
    if (value) return value
    await delay(60)
  } while (Date.now() < deadline)
  throw new Error('等待超时 · ' + step)
}

function call(method, params = {}) {
  return new Promise((fulfill, reject) => {
    const id = ++sequence
    const timer = setTimeout(() => reject(new Error('CDP 超时 · ' + method)), 12000)
    calls.set(id, msg => {
      clearTimeout(timer)
      if (msg.error) reject(new Error(msg.error.message))
      else fulfill(msg.result)
    })
    socket.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const response = await call('Runtime.evaluate', { expression, returnByValue: true })
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text)
  return response.result.value
}

async function checkMode(mode) {
  const standalone = mode === 'standalone'
  const path = standalone ? '/reader/' : '/?mode=' + mode
  requests.length = 0
  await call('Page.navigate', { url: origin + path })
  const ready = standalone ? '[data-instance]' : 'main[data-status=ready]'
  await until(() => evaluate("location.href === '" + origin + path + "' && !!document.querySelector('" + ready + "')"), mode + ' 首屏')
  const click = selector => evaluate("document.querySelector('" + selector + "').click()")
  const waitFor = (expression, step) => until(() => evaluate(expression), mode + ' ' + step)
  const lazy = () => requests.filter(url => /^\/reader\/(chunks|assets)\/chapter-.*\.(js|css)$/.test(url))
  assert.deepEqual(lazy(), [], '首屏不应预取懒加载章节')
  assert.equal(requests.includes('/engine.js'), mode === 'micro')
  const entry = mode === 'react' ? '/reader/react.js' : '/reader/vue.js'
  const entryRequests = requests.filter(url => url === entry).length
  assert.ok(entryRequests > 0)
  if (mode === 'micro') assert.ok(requests.includes('/empty.html') && requests.includes('/reader/bootstrap.js'))
  await click((standalone ? '' : '#B ') + '[data-action=turn]')
  await waitFor("document.querySelector('.reader-page[data-lazy=true]')?.textContent.includes('第 2 章')", '第二章')
  const resources = [...new Set(lazy())]
  assert.ok(resources.some(url => url.endsWith('.js')) && resources.some(url => url.endsWith('.css')), resources.join(', '))
  assert.equal(await evaluate("getComputedStyle(document.querySelector('[data-lazy=true]')).borderLeftWidth"), '4px')
  if (standalone) return { mode, entryRequests, resources, chapter: 2 }

  const listeners = []
  const read = async () => listeners.push(await evaluate("Number(document.querySelector('#listeners').textContent)"))
  await read()
  await click('#A [data-action=note]')
  await click('#B [data-action=note]')
  await waitFor("document.querySelectorAll('#notes aside').length === 2", '两个独立批注')
  await click('#A [data-action=slow]')
  await waitFor("!document.querySelector('#release').disabled", '挂起 A 的请求')
  await click('#close')
  await waitFor("!!document.querySelector('main[data-status=closed]')", '卸载 A')
  await read()
  assert.equal(await evaluate("document.querySelector('#A [data-instance]') === null"), true)
  assert.equal(await evaluate("document.querySelector('#notes').textContent"), 'B · 1 的批注 · 第 2 章')
  await click('#broadcast')
  await waitFor("document.querySelector('#B p').textContent.includes('1 次')", 'B 在 A 退出时仍然工作')
  await click('#reopen')
  await waitFor("document.querySelector('#A article')?.dataset.instance === 'A · 2' && !!document.querySelector('main[data-status=ready]')", '同名重挂')
  await read()
  assert.deepEqual(listeners, [2, 1, 2])
  await click('#release')
  await waitFor("document.querySelector('#discarded').textContent === '1'", '丢弃旧结果')
  await click('#broadcast')
  await waitFor("document.querySelector('#A p').textContent.includes('1 次') && document.querySelector('#B p').textContent.includes('2 次')", '新旧订阅归属')
  assert.equal(await evaluate("document.querySelector('#A h2').textContent"), '第 1 章 · 海上的灯')
  assert.equal(await evaluate("document.querySelector('#B h2').textContent"), '第 2 章 · 夜航')
  assert.equal(await evaluate("document.querySelector('#cleaned').textContent"), '1')
  // A newer navigation can also invalidate work while the same instance stays mounted.
  await click('#A [data-action=slow]')
  await waitFor("!document.querySelector('#release').disabled", '同实例旧请求')
  await click('#A [data-action=turn]')
  await waitFor("document.querySelector('#A h2').textContent.includes('第 2 章')", '新导航')
  await click('#release')
  await waitFor("document.querySelector('.trace li').textContent.includes('收到第 99 章')", '同实例结果抵达')
  assert.equal(await evaluate("document.querySelector('#A h2').textContent"), '第 2 章 · 夜航')
  assert.equal(await evaluate("document.querySelector('#discarded').textContent"), '1')
  // Positive control: an active instance must actually receive chapter 99.
  await click('#A [data-action=slow]')
  await waitFor("!document.querySelector('#release').disabled", '新请求')
  await click('#release')
  await waitFor("document.querySelector('#A h2').textContent.includes('第 99 章')", '放行有效结果')
  assert.equal(await evaluate("document.querySelector('#B h2').textContent"), '第 2 章 · 夜航')
  return { mode, entryRequests, resources, listeners, cleaned: 1, discarded: 1,
    afterLate: { A: 1, B: 2 }, afterNewerNavigation: 2, afterLive: { A: 99, B: 2 } }
}

async function checkMissingCss() {
  const ready = path => evaluate("location.pathname === '" + path + "' && !!document.querySelector('[data-instance]')")
  const next = () => evaluate("document.querySelector('[data-action=turn]').click()")
  const view = () => evaluate(`({
    title: document.querySelector('h2').textContent,
    border: getComputedStyle(document.querySelector('h2')).borderLeftWidth,
    error: document.querySelector('[role=alert]')?.textContent || null,
  })`)
  const states = () => chapterResponses.map(({ path, status }) => [path.split('.').at(-1), status]).sort()
  chapterResponses.length = 0
  await call('Page.navigate', { url: origin + '/missing-css/' })
  await until(() => ready('/missing-css/'), '缺失样式练习首屏')
  assert.deepEqual(chapterResponses, [])
  await next()
  await until(async () => chapterResponses.length >= 2 && (await view()).error, 'CSS 失败反馈')
  assert.deepEqual(states(), [['css', 404], ['js', 200]])
  const first = await view()
  assert.equal(first.title, '第 1 章 · 海上的灯')
  assert.equal(first.border, '0px')
  assert.match(first.error, /Unable to preload CSS for \/missing-css\/assets\/chapter-.*\.css/)
  const failedDeployment = chapterResponses.slice()

  await next()
  await until(async () => (await view()).title.includes('第 2 章'), '同页再次翻页')
  const retry = await view()
  assert.equal(retry.border, '0px')
  assert.equal(retry.error, null)
  assert.equal(chapterResponses.filter(item => item.path.endsWith('.css')).length, 1)
  const retryResponses = chapterResponses.slice(failedDeployment.length)

  chapterResponses.length = 0
  await evaluate("document.querySelector('#recover').click()")
  await until(() => ready('/reader/'), '打开完整版本')
  assert.deepEqual(chapterResponses, [])
  await next()
  await until(async () => chapterResponses.length >= 2 && (await view()).title.includes('第 2 章'), '完整版本翻页')
  assert.deepEqual(states(), [['css', 200], ['js', 200]])
  const recovered = await view()
  assert.equal(recovered.border, '4px')
  assert.equal(recovered.error, null)
  return { mode: 'missing-css', failedDeployment, first, retryResponses, retry,
    completeDeployment: chapterResponses.slice(), recovered }
}

try {
  const file = join(profile, 'DevToolsActivePort')
  await until(() => existsSync(file), 'Chromium 启动')
  const port = readFileSync(file, 'utf8').split(/\r?\n/)[0]
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  const page = tabs.find(tab => tab.type === 'page' && tab.url === 'about:blank')
  socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail })
  socket.onmessage = event => {
    const msg = JSON.parse(event.data)
    if (msg.method === 'Runtime.exceptionThrown') {
      const detail = msg.params.exceptionDetails
      errors.push(detail.exception?.description || detail.text)
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map(arg => arg.description ?? arg.value).join(' '))
    }
    calls.get(msg.id)?.(msg)
    calls.delete(msg.id)
  }
  await call('Runtime.enable')
  const { product } = await call('Browser.getVersion')
  const report = { checkedAt: new Date().toISOString(), browser: product, ...versions, modes: [] }
  for (const mode of ['standalone', 'vue', 'react', 'micro']) {
    const result = await checkMode(mode)
    assert.deepEqual(errors, [])
    report.modes.push(result)
    console.log('PASS', JSON.stringify(result))
  }
  const fault = await checkMissingCss()
  assert.deepEqual(errors, [])
  report.modes.push(fault)
  console.log('PASS', JSON.stringify(fault))
  writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(report, null, 2) + '\n')
} catch (error) {
  if (socket?.readyState === WebSocket.OPEN) {
    console.error(await evaluate('document.body.innerText'), requests, chapterResponses, errors)
  }
  throw error
} finally {
  if (socket?.readyState === WebSocket.OPEN) {
    await call('Browser.close').catch(() => {})
    socket.close()
  }
  if (browser.exitCode === null) {
    await Promise.race([new Promise(done => browser.once('exit', done)), delay(1200)])
    if (browser.exitCode === null) browser.kill()
  }
  server.closeAllConnections()
  server.close()
  if (dirname(resolve(profile)) === temporary && basename(profile).startsWith('freelog-reader-')) {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
