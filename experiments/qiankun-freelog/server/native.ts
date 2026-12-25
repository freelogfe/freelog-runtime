import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Manifest } from 'vite'
import type { CatalogNode, RunCatalog, Asset } from '../shared/contracts.ts'
import { createReadStream } from 'node:fs'
import { stat, readFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { check } from './dev.ts'


export type AppName = 'theme' | 'plugin'

type Resource = {
  file: URL
  name: string
  type: string
  worker: boolean
  media: boolean
  native: boolean
}

export interface Session {
  catalog: RunCatalog
  closed: AbortController
  media: AbortController
  packages: { node: CatalogNode; app: AppName; base: string }[]
  probes: Map<string, Promise<Asset[]>>
  pending?: Promise<void>
  cookie: string
  expiry: NodeJS.Timeout
  observers: Set<ServerResponse>
  delivered: number
}

const types: Record<string, string> = {
  js: 'text/javascript', css: 'text/css', html: 'text/html',
  svg: 'image/svg+xml', ttf: 'font/ttf', csv: 'text/csv',
  wav: 'audio/wav', webm: 'video/webm',
}

// The trusted build manifest is the allowlist. No request path becomes a filesystem path.
export async function distribution(app: AppName) {
  const base = new URL('../' + app + '/dist/', import.meta.url)
  const graph: Manifest = JSON.parse(await readFile(new URL('.vite/manifest.json', base), 'utf8'))
  const workers = new Set(Object.values(graph).filter(item => item.isWorker || item.isWorkerEntry)
    .map(item => item.file))
  const entries = new Map<string, Resource>()
  function register(name: string) {
    if (!/^(index\.html|assets\/[\w.-]+)$/.test(name)) return
    const type = types[name.slice(name.lastIndexOf('.') + 1)]
    if (!type) return
    const media = /^(video|audio)\//.test(type)
    const worker = workers.has(name)
    const native = worker || !['text/css', 'text/javascript', 'text/html'].includes(type)
    entries.set(name, { file: new URL(name, base), name, type, worker, media, native })
  }
  register('index.html')
  for (const item of Object.values(graph)) {
    register(item.file)
    item.assets?.forEach(register)
    item.css?.forEach(register)
  }
  return entries
}

// Single bytes range. Ignore multipart and unknown units. null means a full response.
export function byteRange(header: string | undefined, size: number): { start: number; end: number } | { unsatisfied: true } | null {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim())
  if (!match || !(match[1] || match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start >= size || end < start ? { unsatisfied: true } : { start, end }
}

export function notify(run: Session, event: { type: 'media-off' } | { type: 'delivery'; nid: string; status: number; name: string; bytes: number }) {
  const message = 'data: ' + JSON.stringify(event) + '\n\n'
  for (const res of run.observers) res.write(message)
}

export function subscribe(run: Session, res: ServerResponse) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' })
  run.observers.add(res)
  res.on('close', () => run.observers.delete(res))
  res.write(': ready\n\n')
  // Replay even if events arrived before EventSource finished connecting.
  res.write('data: ' + JSON.stringify({ type: 'snapshot', count: run.delivered }) + '\n\n')
  if (run.media.signal.aborted) res.write('data: {"type":"media-off"}\n\n')
}

export async function serveAsset(
  req: IncomingMessage, res: ServerResponse, run: Session, node: CatalogNode,
  asset: Resource, guard: (session: Session) => Promise<void>,
) {
  const { name, type, file, native, worker, media } = asset
  if (!native) {
    let body = await readFile(file)
    check(!run.closed.signal.aborted, '会话已结束', 410)
    // @font-face is global even with @scope. This exact token belongs to our two builds.
    if (type === 'text/css') {
      body = Buffer.from(body.toString().replaceAll('fl-native-pulse', 'fl-' + run.catalog.id + '-' + node.nid))
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length })
    return res.end(req.method === 'HEAD' ? undefined : body)
  }

  // Even a HEAD or an unsatisfiable range must pass the gate before revealing size.
  check(!media || !run.media.signal.aborted, '音视频授权已结束', 403)
  await guard(run)
  const { size } = await stat(file)
  check(!run.closed.signal.aborted, '旧地址已失效', 410)
  check(!media || !run.media.signal.aborted, '音视频授权已结束', 403)
  const range = media && req.method === 'GET' && !req.headers['if-range']
    ? byteRange(req.headers.range, size) : null
  if (media) res.setHeader('Accept-Ranges', 'bytes')
  if (range && 'unsatisfied' in range) {
    res.writeHead(416, { 'Content-Range': 'bytes */' + size, 'Content-Length': 0 })
    return res.end()
  }

  const bytes = range ? range.end - range.start + 1 : size
  if (range) res.setHeader('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + size)
  if (worker) res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'")
  const status = range ? 206 : 200
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': bytes })
  if (req.method === 'HEAD') return res.end()
  const signal = media ? AbortSignal.any([run.closed.signal, run.media.signal]) : run.closed.signal
  await pipeline(createReadStream(file, range || {}), res, { signal })
  run.delivered++
  notify(run, { type: 'delivery', nid: node.nid, status, name, bytes })
}
