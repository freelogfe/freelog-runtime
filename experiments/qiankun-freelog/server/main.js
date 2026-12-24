import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { packageBase, validateCatalog } from '../shared/catalog.js'
import { check, openDev, inspectDev, assetNames, revalidate, stylesheet } from './dev.js'
import { fixture } from './fixture.js'

const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css' }
async function file(app, name) {
  check(/^(?:index\.html|assets\/[\w.-]+\.(js|css))$/.test(name), '包内资源不存在', 404)
  return readFile(new URL('../' + app + '/dist/' + name, import.meta.url))
}

async function inspectLocal(app) {
  const html = await file(app, 'index.html')
  return Promise.all(['index.html', ...assetNames(html.toString())].map(async name => ({
    name, bytes: (await file(app, name)).length,
  })))
}

function revoke(run) {
  run.closed.abort()
  run.probes.clear()
}

// One check per concurrent batch only. No positive authorization TTL.
async function guard(run) {
  check(!run.closed.signal.aborted, '本轮授权已失效', 410)
  if (run.catalog.mode === 'live') {
    run.pending ??= revalidate(run.catalog, run.closed.signal).finally(() => { run.pending = null })
    try {
      await run.pending
    } catch (error) {
      revoke(run)
      throw error
    }
  }
  check(!run.closed.signal.aborted, '本轮授权已失效', 410)
}

function send(res, data, contentType = 'application/json') {
  res.setHeader('Content-Type', contentType === 'application/octet-stream' ? contentType : contentType + '; charset=utf-8')
  res.end(Buffer.isBuffer(data) ? data : JSON.stringify(data))
}

export function labServer() {
  const runs = new Map()
  function drop(id) {
    const run = runs.get(id)
    if (run) revoke(run)
    runs.delete(id)
  }

  async function route(req, res) {
    const origin = 'http://127.0.0.1:' + req.socket.localPort
    check(req.headers.host === origin.slice(7) && (!req.headers.origin || req.headers.origin === origin),
      '仅允许本地同源访问', 403)
    const { pathname, searchParams } = new URL(req.url, origin)
    if (req.method === 'POST' && pathname === '/api/open') {
      check(req.headers.origin === origin, '需要本地页面发起', 403)
      const mode = searchParams.get('mode')
      check(mode === 'live' || mode === 'fixture', '未知数据源', 400)
      const account = mode === 'live' ? '匿名' : searchParams.get('account')
      const closed = new AbortController()
      const metadata = mode === 'live' ? await openDev(closed.signal) : fixture(account, searchParams.get('revision'))
      const root = validateCatalog(metadata)
      const id = randomUUID()
      const catalog = { ...metadata, mode, account, id }
      const packages = catalog.nodes.filter(n => n === root || (n.parentNid === root.nid && n.type === '插件'))
        .map(node => ({ node, app: node === root ? 'theme' : 'plugin', base: packageBase(catalog, node) }))
      runs.set(id, { catalog, closed, packages, probes: new Map() })
      if (runs.size > 32) drop(runs.keys().next().value)
      return send(res, catalog)
    }
    const match = /^\/r\/([a-f0-9-]+)(\/.*)$/.exec(pathname)
    if (!match) {
      check(req.method === 'GET', '不支持的操作', 405)
      const name = pathname === '/' ? 'index.html' : pathname.slice(1)
      return send(res, await file('host', name), mime[name.split('.').pop()])
    }
    const [, id, action] = match
    if (req.method === 'DELETE' && action === '/close') {
      check(req.headers.origin === origin, '需要本地页面发起', 403)
      drop(id)
      return send(res, { closed: true })
    }
    check(req.method === 'GET', '不支持的操作', 405)
    const run = runs.get(id)
    check(run && !run.closed.signal.aborted, '旧地址已失效', 410)
    if (action === '/check') {
      await guard(run)
      return send(res, { allowed: true })
    }
    const target = run.packages.find(p => pathname.startsWith(p.base))
    check(target, '展品或依赖版本不匹配', 404)
    const { app, node, base } = target
    const name = pathname.slice(base.length)
    if (name === 'stylesheet.bin') {
      await guard(run)
      const manifest = await run.probes.get(node.nid)
      check(manifest, '尚未读取入口', 409)
      const body = run.catalog.mode === 'live'
        ? await stylesheet(run.catalog, node, manifest, run.closed.signal)
        : await file(app, manifest.find(item => item.name.endsWith('.css')).name)
      await guard(run)
      return send(res, body, 'application/octet-stream')
    }
    if (name === 'report.json') {
      await guard(run)
      // Cache only inspection summaries within this run. Reauthorize even on a hit.
      const cached = run.probes.has(node.nid)
      if (!cached) {
        const pending = run.catalog.mode === 'live'
          ? inspectDev(run.catalog, node, run.closed.signal)
          : inspectLocal(app)
        run.probes.set(node.nid, pending.catch(error => { run.probes.delete(node.nid); throw error }))
      }
      const assets = await run.probes.get(node.nid)
      await guard(run)
      return send(res, { assets, cached, nid: node.nid, versionId: node.versionId })
    }
    // Overlay only our new Vite builds. Remote bytes never enter an HTML/JS response.
    const body = await file(app, name)
    check(!run.closed.signal.aborted, '授权已结束', 410)
    return send(res, body, mime[name.split('.').pop()])
  }

  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    route(req, res).catch(error => {
      res.statusCode = error.status || (error.code === 'ENOENT' ? 404 : 502)
      send(res, { error: error.status ? error.message : '读取失败 ' + (error.code || error.name) })
    })
  })
  server.on('close', () => { for (const id of runs.keys()) drop(id) })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 17419)
  labServer().listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port))
}
