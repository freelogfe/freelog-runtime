// Run from the repo root after npm ci in experiments/qiankun-freelog.
// No real accounts, nodes or files are accessed. Only loopback HTTP is allowed.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'

const lab = new URL('../../experiments/qiankun-freelog/', import.meta.url)
const requireLab = createRequire(new URL('package.json', lab))
const { build } = await import(pathToFileURL(requireLab.resolve('vite')))
const { chromium } = requireLab('playwright')
const micro = readFileSync(new URL('../../packages/micro-app2/lib/index.umd.js', import.meta.url))
const source = fileURLToPath(new URL('probe.js', lab)).replaceAll('\\', '/')
const bundle = await build({
  root: fileURLToPath(lab),
  configFile: false,
  logLevel: 'silent',
  plugins: [{
    name: 'in-memory-probe',
    resolveId(id) { if (id === 'probe') return source },
    load(id) {
      if (id === source) return 'import {loadMicroApp} from "qiankun"; window.loadMicroApp=loadMicroApp'
    },
  }],
  build: { write: false, rolldownOptions: { input: 'probe' } },
})
const qiankun = bundle.output[0].code
const root = '/exhibits/E/articles/N/packages'

function fixture(mode) {
  const qk = mode.startsWith('qk')
  const esm = !['with', 'qk-classic'].includes(mode)
  const absolute = ['qk-root', 'qk-fixed'].includes(mode)
  const prefix = absolute ? '/' : './'
  const entry = root + (qk && mode !== 'qk-bare' ? '/index.html' : '')
  const html = `<html><head><link rel="stylesheet" href="./app.css"></head>
    <body><div class="tile">text</div>
    <script ${esm ? 'type="module"' : ''} ${qk ? 'entry' : ''} src="${prefix}main.js"></script>
    </body></html>`

  function main(origin) {
    const actions = `
      const base = "${origin + root}/"
      fetch("./business.json")
      const xhr = new XMLHttpRequest()
      xhr.open("GET", "./data.json")
      xhr.send()
      const link = document.createElement("link")
      link.rel = "stylesheet"
      link.href = base + "late.css"
      document.head.appendChild(link)
      const script = document.createElement("script")
      script.src = base + "late.js"
      document.head.appendChild(script)
      const img = document.createElement("img")
      img.src = base + "photo.svg"
      document.body.appendChild(img)
      const worker = new Worker(base + "worker.js")
      worker.onmessage = () => worker.terminate()
      ${esm ? 'import("' + prefix + 'lazy.js")' : ''}
    `
    const imports = esm ? 'import "' + prefix + 'static.js";' : ''
    if (!qk) return imports + actions
    if (!esm) return `window.sample = {async bootstrap(){},async unmount(){},async mount(){${actions}}}`
    return imports + `export async function bootstrap(){}
      export async function unmount(){}
      export async function mount(){${actions}}`
  }
  return { mode, qk, esm, prefix, entry, html, main }
}

function mount({ qk, mode, entry }) {
  window.hits = []
  const container = document.getElementById('slot')
  const hostFetch = async (input, init) => {
    window.hits.push(new URL(input.url || input, location.href).pathname)
    const res = await fetch(input, init)
    return qk ? res : res.text()
  }
  if (!qk) {
    window.fileHost = location.origin
    window.HOST_END = location.port
    window.microApp.default.start({ fetch: hostFetch })
    window.microApp.renderApp({ name: 'sample', url: location.origin + entry, container, iframe: mode === 'iframe' })
    return
  }

  const config = { fetch: hostFetch, sandbox: { styleIsolation: mode !== 'qk-no-scope' } }
  if (mode === 'qk-fixed') {
    // Just one known literal in the test HTML. Not a general-purpose HTML rewriter.
    config.streamTransformer = () => {
      let html = ''
      return new TransformStream({
        transform(text) { html += text },
        flush(controller) { controller.enqueue(html.replace('src="/main.js"', 'src="./main.js"')) },
      })
    }
    config.sandbox.resolveHook = (spec, ref) => {
      if (['/static.js', '/lazy.js'].includes(spec)) return new URL('.' + spec, location.origin + entry).href
      return new URL(spec, ref).href
    }
  }
  const app = window.loadMicroApp({ name: 'sample', entry: location.origin + entry, container }, config)
  return app.mountPromise.then(() => undefined)
}

async function probe(browser, mode) {
  const { qk, esm, entry, html, main, prefix } = fixture(mode)
  const network = []
  const errors = []
  const server = createServer((req, res) => {
    const url = req.url
    function send(type, body) {
      res.setHeader('Content-Type', type)
      res.setHeader('Cache-Control', 'no-store')
      res.end(body)
    }
    if (url === '/') return send('text/html', '<div id="slot"></div><script src="/engine.js"></script>')
    if (url === '/engine.js') return send('text/javascript', qk ? qiankun : micro)
    if (url === '/favicon.ico') return res.end()
    // Answer even deliberately misplaced requests, so their descendants are observable.
    network.push(url)
    if (url === entry) return send('text/html', html)
    if (url.endsWith('main.js')) return send('text/javascript', main(origin))
    if (url.endsWith('worker.js')) return send('text/javascript', 'postMessage(1)')
    if (url.endsWith('.js')) return send('text/javascript', 'void 0;')
    if (url.endsWith('app.css')) return send('text/css', `.tile{background-image:url("${prefix}bg.svg")}`)
    if (url.endsWith('.css')) return send('text/css', '.tile{color:green}')
    if (url.endsWith('.svg')) return send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>')
    return send('application/json', '{}')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const page = await browser.newPage()
  try {
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(origin)
    await page.evaluate(mount, { qk, mode, entry })
    const files = ['app.css', 'late.css', 'main.js', 'late.js', 'bg.svg', 'photo.svg',
      'worker.js', 'business.json', 'data.json']
    if (esm) files.push('static.js', 'lazy.js')
    const deadline = Date.now() + 5000
    const missing = () => files.filter(name => !network.some(url => url.endsWith('/' + name)))
    while (missing().length && Date.now() < deadline) await pause(25)
    assert.deepEqual(errors, [], mode)
    assert.deepEqual(missing(), [], mode)
    const via = await page.evaluate(() => window.hits)
    const other = network.filter(url => !via.includes(url))
    const show = list => list.map(path => path.replace(root, '$')).sort().join(' ')
    console.log(mode, '\n  hook ', show(via), '\n  other', show(other))

    const has = name => via.some(path => path.endsWith('/' + name))
    assert.ok(via.includes(entry) && has('late.js'))
    assert.equal(has('main.js'), mode !== 'iframe')
    assert.equal(has('app.css'), mode !== 'qk-no-scope')
    assert.equal(has('late.css'), mode !== 'qk-no-scope')
    for (const name of ['static.js', 'lazy.js']) assert.equal(has(name), qk && esm)
    for (const name of ['business.json', 'data.json', 'worker.js', 'photo.svg', 'bg.svg']) {
      assert.ok(!has(name))
    }
    if (mode === 'qk-bare') assert.ok(via.includes('/exhibits/E/articles/N/main.js'))
    if (mode === 'qk-root') assert.ok(via.includes('/main.js') && via.includes('/lazy.js'))
    if (mode === 'qk-fixed') {
      for (const name of ['main.js', 'static.js', 'lazy.js']) assert.ok(via.includes(root + '/' + name))
      assert.ok(other.includes('/bg.svg'))
    }
  } finally {
    await page.close()
    server.close()
  }
}

const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH
const browser = await chromium.launch({ executablePath }).catch(error => {
  if (executablePath || !error.message.includes("Executable doesn't exist")) throw error
  return chromium.launch({ channel: 'chrome' })
})
try {
  console.log(browser.version())
  for (const mode of ['with', 'iframe', 'qk-classic', 'qk', 'qk-no-scope', 'qk-bare', 'qk-root', 'qk-fixed']) {
    await probe(browser, mode)
  }
} finally {
  await browser.close()
}
