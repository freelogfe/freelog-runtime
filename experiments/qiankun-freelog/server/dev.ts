import type { Asset, Catalog, CatalogNode, GrantDecision } from '../shared/contracts.ts'
import { load } from 'cheerio'
import { packagePath, validateCatalog } from '../shared/catalog.ts'

type Identity = Pick<Catalog, 'nodeId' | 'exhibitId'>
type Dependency = Omit<CatalogNode, 'type'> & { resourceType: string[] }
interface Detail extends Identity {
  version: string
  versionInfo: { dependencyTree: Dependency[]; exhibitProperty: { mime: string; fileSize: number } }
}
interface Grant { exhibitId: string; isAuth: boolean; authCode: number }
interface NodeInfo { nodeId: number; themeInfo: { exhibitId: string; version: string } }

const api = 'https://api.devfreelog.com/v2/runtimes/'
const files = 'https://file.devfreelog.com'
const control = '687e09be763b440030dacf25' // Observed on the public music node. Never request its files.

export function check(condition: unknown, message: string, status = 409): asserts condition {
  if (!condition) throw Object.assign(new Error(message), { status })
}

async function request(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    redirect: 'error', credentials: 'omit', cache: 'no-store',
  })
  check(response.ok, 'dev 请求失败 HTTP ' + response.status, 502)
  return response
}

async function query<T>(path: string, signal: AbortSignal): Promise<T> {
  const result: { errCode: number; data?: T } = await (await request(api + path, signal)).json()
  check(result.errCode === 0 && result.data != null, 'dev 业务错误 ' + result.errCode, 502)
  return result.data
}

export function decision(rows: Grant[], exhibitId: string): GrantDecision {
  const matches = rows.filter(row => row.exhibitId === exhibitId)
  check(matches.length === 1 && typeof matches[0].isAuth === 'boolean', '授权记录缺失或冲突', 403)
  return { allowed: matches[0].isAuth, code: matches[0].authCode }
}

async function auth(nodeId: number, exhibitId: string, type: number, signal: AbortSignal) {
  const rows = await query<Grant[]>(nodeId + '/exhibit/auth?authType=' + type + '&exhibitIds=' + exhibitId, signal)
  return decision(rows, exhibitId)
}

export async function requireGrant(catalog: Identity, signal: AbortSignal) {
  const result = await auth(catalog.nodeId, catalog.exhibitId, 4, signal)
  check(result.allowed, '全链路授权拒绝 ' + result.code, 403)
  return result.code
}

function project(row: Dependency): CatalogNode {
  const { nid, parentNid, articleId, articleName, version, versionId, resourceType } = row
  return { nid, parentNid, articleId, articleName, version, versionId, type: resourceType[0] }
}

export function matchDeps(nodes: CatalogNode[], rows: Dependency[]) {
  check(nodes.length === rows.length && nodes.every(node => rows.some(row =>
    row.nid === node.nid && row.articleId === node.articleId &&
    row.version === node.version && row.resourceType?.[0] === node.type
  )), 'dep 与展品依赖树不一致')
}

export function detail(catalog: Identity, signal: AbortSignal) {
  return query<Detail>(catalog.nodeId + '/exhibit/' + catalog.exhibitId + '/detail?isLoadVersionProperty=1', signal)
}

export async function openDev(signal: AbortSignal): Promise<Catalog> {
  const { nodeId, themeInfo } = await query<NodeInfo>('base/nodes/detail?nodeDomain=music&isLoadThemeAuthAndDependency=1', signal)
  const catalog: Catalog = { nodeId, exhibitId: themeInfo.exhibitId, nodes: [], code: 0 }
  check(Number.isSafeInteger(nodeId) && /^[0-9a-f]{24}$/.test(catalog.exhibitId), '音乐节点信息不完整')
  catalog.code = await requireGrant(catalog, signal)
  const result = await detail(catalog, signal)
  check(result.nodeId === nodeId && result.exhibitId === catalog.exhibitId && result.version === themeInfo.version,
    '主题已变更，请重试')
  catalog.nodes = result.versionInfo.dependencyTree.map(project)
  const root = validateCatalog(catalog)
  check(root.type === '主题' && root.version === result.version, '当前主题版本不匹配')
  const children = catalog.nodes.filter(node => node.parentNid === root.nid && node.type === '插件')
  check(children.length > 0, '当前主题没有直接插件依赖')
  const ids = encodeURIComponent(children.map(node => node.nid).join(','))
  const rows = await query<Dependency[]>(nodeId + '/exhibit/' + catalog.exhibitId + '/dep?articleNids=' + ids, signal)
  matchDeps(children, rows)
  const [partial, full] = await Promise.all([3, 4].map(type => auth(nodeId, control, type, signal)))
  return { ...catalog, comparison: { exhibitId: control, partial, full } }
}

// The live file endpoint has no pinned version. Check both sides of each read batch.
export async function revalidate(catalog: Catalog, signal: AbortSignal) {
  await requireGrant(catalog, signal)
  const result = await detail(catalog, signal)
  check(result.exhibitId === catalog.exhibitId && result.nodeId === catalog.nodeId, '展品身份不匹配')
  const current = result.versionInfo.dependencyTree.map(project)
  validateCatalog({ exhibitId: catalog.exhibitId, nodes: current })
  check(current.length === catalog.nodes.length && current.every(row => catalog.nodes.some(node =>
    node.nid === row.nid && node.parentNid === row.parentNid && node.articleId === row.articleId &&
    node.versionId === row.versionId && node.type === row.type
  )), '展品版本或依赖已变化，请重新加载')
}

// Parse inertly. Never serve remote HTML or scripts as executable code.
export function assetNames(html: string) {
  const names = new Set<string>()
  const $ = load(html)
  for (const tag of $('script[src],link[rel~="stylesheet"][href]')) {
    const script = tag.name === 'script'
    const path = tag.attribs[script ? 'src' : 'href']
    const name = path.replace(/^\.?\//, '')
    if (name.endsWith(script ? '.js' : '.css') &&
        name.split('/').every(s => /^[\w.-]+$/.test(s) && s !== '.' && s !== '..')) {
      names.add(name)
    }
  }
  check(names.size <= 20 && [...names].some(name => name.endsWith('.js')), '未识别的应用入口')
  return [...names]
}

export async function inspectDev(catalog: Catalog, node: CatalogNode, signal: AbortSignal): Promise<Asset[]> {
  const base = files + packagePath(catalog.exhibitId, node)
  const entry = await request(base, signal)
  check(entry.headers.get('content-type')?.startsWith('text/html'), '入口未返回 HTML', 502)
  const bytes = await entry.arrayBuffer()
  const names = assetNames(new TextDecoder().decode(bytes))
  const assets = await Promise.all(names.map(async name => {
    const resource = await request(base + name, signal)
    const mime = resource.headers.get('content-type') || ''
    check(name.endsWith('.js') ? /javascript/.test(mime) : mime.startsWith('text/css'), '文件类型不匹配 ' + name, 502)
    return { name, bytes: (await resource.arrayBuffer()).byteLength }
  }))
  return [{ name: 'index.html', bytes: bytes.byteLength }, ...assets]
}

// Optional byte-for-byte transport check. Only the first public stylesheet from
// our previously parsed manifest is eligible. The client never applies the CSS.
export async function stylesheet(catalog: Catalog, node: CatalogNode, manifest: Asset[], signal: AbortSignal) {
  const asset = manifest.find(asset => asset.name.endsWith('.css'))
  check(asset, '入口没有站内样式文件', 404)
  const res = await request(files + packagePath(catalog.exhibitId, node) + asset.name, signal)
  check(res.headers.get('content-type')?.startsWith('text/css'), '样式文件类型不匹配')
  const bytes = Buffer.from(await res.arrayBuffer())
  check(bytes.length === asset.bytes, '样式长度发生变化')
  return bytes
}
