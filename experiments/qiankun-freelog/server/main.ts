import type { Session, AppName } from './native.ts'
import type { RunCatalog } from '../shared/contracts.ts'
import type { ServerResponse, IncomingMessage } from 'node:http'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { availablePlugins, localBuild, packageBase, validateCatalog } from '../shared/catalog.ts'
import { check, openDev, inspectDev, assetNames, revalidate, stylesheet } from './dev.ts'
import { fixture } from './fixture.ts'
import { distribution, notify, serveAsset, subscribe } from './native.ts'

const mime: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css' }
async function file(app: AppName | 'host', name: string) {
  check((app === 'host' && name === 'api.html') || /^(?:index\.html|assets\/[\w.-]+\.(js|css))$/.test(name),
    '包内资源不存在', 404)
  return readFile(new URL('../' + app + '/dist/' + name, import.meta.url))
}

async function inspectLocal(app: AppName) {
  const html = await file(app, 'index.html')
  return Promise.all(['index.html', ...assetNames(html.toString())].map(async name => ({
    name, bytes: (await file(app, name)).length,
  })))
}

function revoke(run: Session) {
  run.closed.abort()
  clearTimeout(run.expiry)
  for (const observer of run.observers) observer.end()
  run.probes.clear()
}

// One check per concurrent batch only. No positive authorization TTL.
async function guard(run: Session) {
  check(!run.closed.signal.aborted, '本轮授权已失效', 410)
  if (run.catalog.mode === 'live') {
    run.pending ??= revalidate(run.catalog, run.closed.signal).finally(() => { run.pending = undefined })
    try {
      await run.pending
    } catch (error) {
      revoke(run)
      throw error
    }
  }
  check(!run.closed.signal.aborted, '本轮授权已失效', 410)
}

function send(res: ServerResponse, data: unknown, contentType = 'application/json') {
  res.setHeader('Content-Type', contentType === 'application/octet-stream' ? contentType : contentType + '; charset=utf-8')
  res.end(Buffer.isBuffer(data) ? data : JSON.stringify(data))
}

export function labServer() {
  const runs = new Map<string, Session>()
  const distributions = new Map<AppName, ReturnType<typeof distribution>>()
  function drop(id: string) {
    const run = runs.get(id)
    if (run) revoke(run)
    runs.delete(id)
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    check(req.url && req.method, '请求缺少地址或方法', 400)
    const origin = 'http://127.0.0.1:' + req.socket.localPort
    check(req.headers.host === origin.slice(7) && (!req.headers.origin || req.headers.origin === origin),
      '仅允许本地同源访问', 403)
    const { pathname, searchParams } = new URL(req.url, origin)
    check(req.url.split('?')[0] === pathname && !pathname.includes('%'), '资源地址必须规范化', 400)
    if (req.method === 'POST' && pathname === '/api/open') {
      check(req.headers.origin === origin, '需要本地页面发起', 403)
      const mode = searchParams.get('mode')
      check(mode === 'live' || mode === 'fixture', '未知数据源', 400)
      const account = mode === 'live' ? '匿名' : searchParams.get('account') ?? ''
      const closed = new AbortController()
      const metadata = mode === 'live' ? await openDev(closed.signal) : fixture(account, searchParams.get('revision'))
      const root = validateCatalog(metadata)
      const id = randomUUID()
      const catalog: RunCatalog = { ...metadata, mode, account, id }
      const packages: Session['packages'] = [root, ...availablePlugins(catalog, root)]
        .map(node => ({ node, app: localBuild(catalog, node), base: packageBase(catalog, node) }))
      // URL identity is not a credential. Bind it to a separate, path-scoped browser session.
      const cookie = 'fl_lab=' + randomUUID()
      const expiry = setTimeout(() => drop(id), 900_000)
      expiry.unref()
      res.setHeader('Set-Cookie', cookie + '; HttpOnly; SameSite=Strict; Max-Age=900; Path=/r/' + id + '/')
      runs.set(id, { catalog, closed, packages, probes: new Map(), cookie, expiry,
        media: new AbortController(), observers: new Set(), delivered: 0 })
      const oldest = runs.keys().next()
      if (runs.size > 32 && !oldest.done) drop(oldest.value)
      return send(res, catalog)
    }
    const match = /^\/r\/([a-f0-9-]+)(\/.*)$/.exec(pathname)
    if (!match) {
      check(req.method === 'GET', '不支持的操作', 405)
      // 主应用只回退页面导航。业务路径由 Vue 主题解释，保留资源及接口的错误响应。
      const themePage = req.headers.accept?.includes('text/html') && !pathname.includes('.')
        && !/^\/(?:api|r|apps|assets)(?:\/|$)/.test(pathname)
      const name = pathname === '/' || themePage ? 'index.html' : pathname.slice(1)
      return send(res, await file('host', name), mime[name.slice(name.lastIndexOf('.') + 1)])
    }
    const [, id, action] = match
    const run = runs.get(id)
    check(run, '旧地址已失效', 410)
    check(req.headers.cookie?.split(/;\s*/).includes(run.cookie), '缺少本轮浏览器凭据', 403)
    check(!req.url.includes('?'), '资源版本必须在路径中', 400)
    if (req.method === 'DELETE' && action === '/close') {
      check(req.headers.origin === origin, '需要本地页面发起', 403)
      drop(id)
      res.setHeader('Set-Cookie', 'fl_lab=; HttpOnly; SameSite=Strict; Max-Age=0; Path=/r/' + id + '/')
      return send(res, { closed: true })
    }
    check(!run.closed.signal.aborted, '旧地址已失效', 410)
    if (req.method === 'POST' && action === '/media-off') {
      check(req.headers.origin === origin, '需要本地页面发起', 403)
      run.media.abort()
      notify(run, { type: 'media-off' })
      return send(res, { media: false })
    }
    if (req.method === 'GET' && action === '/events') return subscribe(run, res)
    check(['GET', 'HEAD'].includes(req.method), '不支持的操作', 405)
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
      const css = manifest.find(item => item.name.endsWith('.css'))
      check(css, '入口没有站内样式文件', 404)
      const body = run.catalog.mode === 'live'
        ? await stylesheet(run.catalog, node, manifest, run.closed.signal)
        : await file(app, css.name)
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
    // Overlay only trusted local Vite outputs. Unknown paths never fall back to the host.
    const resources = distributions.get(app) ?? distribution(app)
    distributions.set(app, resources)
    const asset = (await resources).get(name)
    check(asset, '资源不在构建清单内', 404)
    return serveAsset(req, res, run, node, asset, guard)
  }

  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    route(req, res).catch(error => {
      if (res.headersSent || res.destroyed) return res.destroy()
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
